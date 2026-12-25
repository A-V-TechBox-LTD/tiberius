import crypto from "crypto";
import net from "net";
import { PassThrough, type Readable } from "stream";
import tls from "tls";
import { describeError } from "@/lib/errors";
import { shared } from "@/lib/shared";
import { ffmpeg, started, TO_H264, type Run } from "./ffmpeg";
import { splitter, typeOf } from "./fmp4";
import { logProblem } from "./log";
import type { Integration, RtspCamera, RtspConfig } from "./store";
import type { Device } from "./types";

// Any camera with an RTSP address, without a camera server in between. As little work as possible:
// - The camera sends its video once, however many screens show it, and only while one does.
// - The video goes on as it came (H.264, and H.265 where the browser plays it): it is packed for the browser, not converted.
// - Whether the camera is there is asked with a few hundred bytes, no video; not at all while its video plays.

const LINGER = 5_000;                  // another page, or the next picture, finds the stream still open
const BEHIND = 16 * 1024 * 1024;       // more unsent than this: the page isn't keeping up
const PICTURE_AGE = 30_000, PICTURE_AGE_PLAYING = 4_000;   // a picture needs the camera's stream: taken seldom unless it plays anyway

// ---- Is it there, and what does it send ----

class Unreachable extends Error {}   // no answer at all; a refusal is one

type Answer = { status: number; headers: Map<string, string>; body: string };
const md5or = (algorithm: string) => (text: string) => crypto.createHash(/sha-?256/i.test(algorithm) ? "sha256" : "md5").update(text).digest("hex");

function authorization(challenge: string, c: RtspCamera): string {
  if (!/^digest/i.test(challenge)) return `Basic ${Buffer.from(`${c.username}:${c.password}`).toString("base64")}`;
  const of = (name: string) => challenge.match(new RegExp(`[\\s,]${name}="?([^",]*)"?`, "i"))?.[1] ?? "";
  const hash = md5or(of("algorithm")), qop = /auth/.test(of("qop")), cnonce = crypto.randomBytes(8).toString("hex");
  const a = hash(`${c.username}:${of("realm")}:${c.password}`), b = hash(`DESCRIBE:${c.url}`);
  const response = hash(qop ? `${a}:${of("nonce")}:00000001:${cnonce}:auth:${b}` : `${a}:${of("nonce")}:${b}`);
  return `Digest username="${c.username}", realm="${of("realm")}", nonce="${of("nonce")}", uri="${c.url}", response="${response}"`
    + (of("algorithm") ? `, algorithm=${of("algorithm")}` : "") + (of("opaque") ? `, opaque="${of("opaque")}"` : "") + (qop ? `, qop=auth, nc=00000001, cnonce="${cnonce}"` : "");
}

// RTSP's DESCRIBE: what the camera would send, in words. Nothing is played
function describe(c: RtspCamera): Promise<Answer> {
  const u = new URL(c.url.replace(/^rtsp/, "http")), secure = c.url.startsWith("rtsps:"), port = Number(c.url.match(/^rtsps?:\/\/[^/]*:(\d+)/)?.[1]) || (secure ? 322 : 554);
  return new Promise((resolve, reject) => {
    const socket = secure ? tls.connect({ host: u.hostname, port, rejectUnauthorized: false }) : net.connect(port, u.hostname);
    let got = "", asked = 0;
    const end = (err: Error | null, a?: Answer) => { clearTimeout(slow); socket.destroy(); if (err) reject(err); else resolve(a!); };
    const slow = setTimeout(() => end(new Unreachable("The camera doesn't answer at this address")), 6_000);
    const ask = (auth?: string) => socket.write(`DESCRIBE ${c.url} RTSP/1.0\r\nCSeq: ${++asked}\r\nUser-Agent: Tiberius\r\nAccept: application/sdp\r\n${auth ? `Authorization: ${auth}\r\n` : ""}\r\n`);
    socket.once(secure ? "secureConnect" : "connect", () => ask());
    socket.on("error", (err: NodeJS.ErrnoException) => end(new Unreachable(err.code === "ECONNREFUSED" ? `The camera takes no RTSP connection on port ${port} (is RTSP turned on in the camera?)` : `The camera can't be reached (${err.code ?? err.message})`)));
    socket.on("close", () => end(new Unreachable("The camera closed the connection")));
    socket.on("data", (d: Buffer) => {
      got += d.toString("latin1");
      const split = got.indexOf("\r\n\r\n");
      if (got.length > 200_000) return end(new Error("This isn't an RTSP camera"));
      if (split < 0) return;
      const [first, ...lines] = got.slice(0, split).split("\r\n");
      const status = Number(first.match(/^RTSP\/\d\.\d (\d{3})/)?.[1]);
      if (!status) return end(new Error("This isn't an RTSP camera"));
      const headers = new Map<string, string>();
      for (const l of lines) {
        const [, name, value] = l.match(/^([^:]+):\s*(.*)$/) ?? [];
        // A camera may offer several logins: Digest is the one that doesn't send the password
        if (name && !(headers.has(name.toLowerCase()) && !/^digest/i.test(value))) headers.set(name.toLowerCase(), value);
      }
      const length = Number(headers.get("content-length")) || 0, body = got.slice(split + 4);
      if (body.length < length) return;
      got = body.slice(length);
      if (status === 401 && asked === 1 && (c.username || c.password)) return void ask(authorization(headers.get("www-authenticate") ?? "", c));
      end(null, { status, headers, body: body.slice(0, length) });
    });
  });
}

async function codecOf(c: RtspCamera): Promise<string> {
  const { status, body } = await describe(c);
  if (status === 401 || status === 403) throw new Error(c.username || c.password ? "The camera refused the username or password" : "The camera wants a username and password");
  if (status === 404) throw new Error("The camera has no stream at this address: check the part after the IP address");
  if (status !== 200) throw new Error(`The camera refused the stream (RTSP ${status})`);
  const video = body.split(/\r?\n(?=m=)/).find(m => m.startsWith("m=video"));
  if (!video) throw new Error("This stream has no video");
  return video.match(/a=rtpmap:\d+\s+([^/\s]+)/i)?.[1].toUpperCase() ?? (/^m=video \d+ \S+ 26\b/.test(video) ? "JPEG" : "?");
}

const codecs = shared("rtsp codecs", () => new Map<string, string>());   // by stream key: what the camera sent last
const keyOf = (id: number, c: RtspCamera) => `${id}:${crypto.createHash("sha256").update(`${c.url}\n${c.username}\n${c.password}`).digest("base64url")}`;
const WORDS: Record<string, string> = { H264: "H.264", H265: "H.265", JPEG: "MJPEG" };

// Why a camera isn't there now, by integration and camera
const problems = shared("rtsp problems", () => new Map<string, string>());
export const cameraProblem = (integrationId: number, cameraId: string) => problems.get(`${integrationId}:${cameraId}`);

export async function listRtsp(i: Integration, c: RtspConfig): Promise<Device[]> {
  // A camera removed, or its address or login changed: what plays from the old one ends
  const keys = c.cameras.map(x => keyOf(i.id, x));
  for (const [k, s] of streams) if (k.startsWith(`${i.id}:`) && !keys.some(key => k.startsWith(key))) s.stop();
  return Promise.all(c.cameras.map(async (x, n): Promise<Device> => {
    const key = keys[n], at = `${i.id}:${x.id}`;
    // One that isn't there is offline, and its page says why: the others go on
    if (streams.get(key)?.playing) problems.delete(at);
    else {
      try {
        // One lost answer isn't a camera gone offline: asked once more before it is said
        codecs.set(key, await codecOf(x).catch(async err => {
          if (!(err instanceof Unreachable) || problems.has(at)) throw err;
          await new Promise(r => setTimeout(r, 2_000));
          return codecOf(x);
        }));
        problems.delete(at);
      }
      catch (err) { problems.set(at, describeError(err)); }
    }
    const codec = codecs.get(key), problem = problems.get(at);
    logProblem(`${at}:there`, `[integration:rtsp] ${x.name}`, problem ?? null);
    return {
      id: x.id, name: x.name, kind: "camera", online: !problem, via: "local", ip: new URL(x.url.replace(/^rtsp/, "http")).hostname, live: "mp4", controls: [], readings: [],
      details: [{ label: "Stream", value: shownAddress(x.url) }, ...(codec ? [{ label: "Video", value: WORDS[codec] ?? codec }] : []), ...(problem ? [{ label: "Connection", value: problem }] : [])],
    };
  }));
}

// ---- One stream, many viewers ----

interface Stream { playing: boolean; stop: () => void; ready: Promise<void>; join: (signal: AbortSignal) => Promise<{ type: string; stream: Readable }> }
const streams = shared("rtsp streams", () => new Map<string, Stream>());

function open(key: string, run: Run): Stream {
  const viewers = new Set<PassThrough>(), split = splitter();
  let init: Buffer | null = null, type = "", since: Buffer[] = [], size = 0, coming = 0, over = false;
  let idle: ReturnType<typeof setTimeout> | undefined;
  const stop = () => { run.child.kill("SIGKILL"); };
  const rest = () => { clearTimeout(idle); if (!over && !viewers.size && !coming) idle = setTimeout(stop, LINGER); };
  const s: Stream = {
    playing: false, stop,
    ready: started(run).then(() => new Promise<void>((ok, no) => {
      const ended = () => no(new Error("the stream ended"));
      if (over) return ended();
      run.child.once("close", ended);
      const slow = setTimeout(() => { no(new Error("The camera sent no picture")); stop(); }, 15_000);
      run.out.on("data", (chunk: Buffer) => {
        try {
          for (const p of split(chunk)) {
            if (p.kind === "init") { init = p.data; type = typeOf(p.data); continue; }
            // Kept from the last whole picture on: who comes now sees something at once
            if (p.key) { since = []; size = 0; }
            if (p.key || since.length) { since.push(p.data); size += p.data.length; }
            if (size > BEHIND) { since = []; size = 0; }
            for (const v of viewers) { v.write(p.data); if (v.writableLength > BEHIND) v.destroy(); }
            if (p.key && init && !s.playing) { s.playing = true; clearTimeout(slow); ok(); }
          }
        } catch (err) { no(err as Error); stop(); }
      });
    })),
    join: async signal => {
      coming++;
      clearTimeout(idle);
      try { await s.ready; signal.throwIfAborted(); }
      finally { coming--; rest(); }
      const v = new PassThrough();
      if (over) throw new Error("the stream ended");
      v.write(init!);
      for (const part of since) v.write(part);
      viewers.add(v);
      clearTimeout(idle);
      const leave = () => { signal.removeEventListener("abort", left); if (viewers.delete(v)) rest(); };
      const left = () => { v.destroy(); };
      signal.addEventListener("abort", left);
      v.on("close", leave);
      v.on("error", leave);
      return { type, stream: v };
    },
  };
  s.ready.catch(() => {});
  run.child.once("close", () => {
    over = true;
    s.playing = false;
    clearTimeout(idle);
    if (streams.get(key) === s) streams.delete(key);
    for (const v of viewers) v.end();
  });
  streams.set(key, s);
  return s;
}

const MP4 = ["-f", "mp4", "-movflags", "empty_moov+default_base_moof+frag_every_frame", "-flush_packets", "1"];
// Many cameras' clocks jump (they set their time): each picture follows the one before by the camera's clock while that
// makes sense, else by a 15th of a second. Otherwise the video would stand still until the clock comes round
const STEP = "if(between(DTS-PREV_INDTS,0.005/TB,2/TB),DTS-PREV_INDTS,1/15/TB)", NEXT = `if(isnan(PREV_OUTDTS),0,PREV_OUTDTS+${STEP})`;
const STEADY = ["-bsf:v", `setts=dts='${NEXT}':pts='${NEXT}+max(PTS-DTS,0)'`];

function direct(key: string, c: RtspCamera, codec: string): Stream {
  const address = c.username || c.password ? c.url.replace("://", `://${encodeURIComponent(c.username)}:${encodeURIComponent(c.password)}@`) : c.url;
  const copy = codec === "H264" || codec === "H265";
  // The address goes in on standard input, as a list of one: a program's arguments can be read by everyone on the machine
  const run = ffmpeg(["-f", "concat", "-safe", "0", "-protocol_whitelist", "pipe,rtsp,rtsps,rtp,tcp,tls,udp,crypto", "-analyzeduration", "1000000", "-i", "pipe:0"],
    [...(copy ? ["-c:v", "copy", ...(codec === "H265" ? ["-tag:v", "hvc1"] : []), ...STEADY] : TO_H264), ...MP4]);
  run.child.stdin!.end(["ffconcat version 1.0", `file '${address.replace(/[\r\n]/g, "").replace(/'/g, "'\\''")}'`,
    "option rtsp_transport tcp", "option allowed_media_types video", "option timeout 10000000", "option analyzeduration 1000000", ""].join("\n"));
  return open(key, run);
}

// A stream's address as its page shows it: some cameras have their login in it ("?user=alex&password=…", "/user=alex_password=…")
export const shownAddress = (url: string) => url.replace(/((?:user(?:name)?|usr|login|pass(?:word|wd)?|pwd|pw|token|auth|key)=)([^&/?_]+)/gi, "$1•••");

// The video as it comes; hevc: the browser plays H.265. One that doesn't gets it converted, once for all of those, from
// the same connection to the camera
export async function rtspLive(id: number, c: RtspCamera, signal: AbortSignal, hevc: boolean): Promise<{ type: string; stream: Readable }> {
  const key = keyOf(id, c), codec = codecs.get(key) ?? await codecOf(c);
  codecs.set(key, codec);
  signal.throwIfAborted();
  const source = () => streams.get(key) ?? direct(key, c, codec);
  if (codec !== "H265" || hevc) return source().join(signal);
  const converted = `${key}:h264`;
  let s = streams.get(converted);
  if (!s) {
    const run = ffmpeg(["-f", "mp4", "-i", "pipe:0"], [...TO_H264, ...MP4]), gone = new AbortController();
    s = open(converted, run);
    run.child.once("close", () => gone.abort());
    source().join(gone.signal).then(v => { v.stream.on("error", () => {}); v.stream.pipe(run.child.stdin!); }, () => run.child.kill("SIGKILL"));
  }
  return s.join(signal);
}

const pictures = shared("rtsp pictures", () => new Map<string, { at: number; value: Promise<Buffer> }>());

// The last whole picture of the stream (opened for it when nothing plays), as a JPEG
export async function rtspSnapshot(id: number, c: RtspCamera): Promise<{ type: string; data: Buffer }> {
  const key = keyOf(id, c);
  let kept = pictures.get(key);
  if (!kept || Date.now() - kept.at > (streams.get(key)?.playing ? PICTURE_AGE_PLAYING : PICTURE_AGE)) {
    for (const [k, p] of pictures) if (Date.now() - p.at > PICTURE_AGE) pictures.delete(k);
    kept = { at: Date.now(), value: take(id, c) };
    kept.value.catch(() => {});
    pictures.set(key, kept);
  }
  return { type: "image/jpeg", data: await kept.value };
}

async function take(id: number, c: RtspCamera): Promise<Buffer> {
  const done = new AbortController(), { stream } = await rtspLive(id, c, done.signal, true);
  const run = ffmpeg(["-f", "mp4", "-i", "pipe:0"], ["-frames:v", "1", "-vf", "scale='min(1280,iw)':-2", "-q:v", "4", "-f", "mjpeg"]);
  stream.on("error", () => {});
  stream.pipe(run.child.stdin!);
  try {
    await started(run);
    const chunks: Buffer[] = [];
    for await (const chunk of run.out) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks);
  } finally { done.abort(); run.child.kill("SIGKILL"); }
}

export function forgetRtsp(id: number) {
  for (const [k, s] of streams) if (k.startsWith(`${id}:`)) s.stop();
  for (const all of [codecs, pictures, problems]) for (const k of all.keys()) if (k.startsWith(`${id}:`)) all.delete(k);
}
