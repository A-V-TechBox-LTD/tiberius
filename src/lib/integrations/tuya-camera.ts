import { shared } from "@/lib/shared";
import type { Readable } from "node:stream";
import { ffmpeg, started, TO_H264 } from "./ffmpeg";
import type { Integration } from "./store";
import { tuyaStream } from "./tuya";

// Tuya cameras: no picture on the local network. The cloud gives a stream address for each viewing (RTSP over TLS as
// Home Assistant uses, or HLS), good for seconds; ffmpeg turns it into what every other camera here gives: HTTP-FLV
// for the live view (H.264 as it is, H.265 converted because browsers don't play it) and a JPEG for a picture.

const PICTURE_AGE = 60_000;       // each picture opens a stream in the cloud, which counts them
const hevc = shared("tuya camera hevc", () => new Set<string>());   // cameras sending H.265
const pictures = shared("tuya camera pictures", () => new Map<string, { at: number; value: Promise<Buffer> }>());

// Not "-fflags nobuffer": it throws away the first whole picture, and the next one can be 10 seconds away
const from = (url: string) => [...(url.startsWith("rtsp") ? ["-rtsp_transport", "tcp"] : []), "-i", url];

// RTSP first, HLS when that gives nothing
async function eachSource<T>(i: Integration, device: string, job: (url: string) => Promise<T>, signal?: AbortSignal): Promise<T> {
  const failures: string[] = [];
  for (const type of ["rtsp", "hls"] as const) {
    signal?.throwIfAborted();   // nobody is waiting any more
    try { return await job(await tuyaStream(i, device, type)); }
    catch (err) {
      if (signal?.aborted) throw err;
      const why = err instanceof Error ? err.message : String(err);
      if ((err as { final?: boolean }).final) throw err;   // the project can't give streams: the other kind won't either
      failures.push(`${type.toUpperCase()}: ${why}`);
    }
  }
  throw new Error(`Tuya: no video (${failures.join("; ")})`);
}

const COPY = ["-c:v", "copy", "-f", "flv"];
const CONVERT = [...TO_H264, "-f", "flv"];

export function tuyaLive(i: Integration, device: string, signal: AbortSignal): Promise<Readable> {
  return eachSource(i, device, async url => {
    const open = async (address: string) => {
      signal.throwIfAborted();
      const run = ffmpeg(from(address), hevc.has(device) ? CONVERT : COPY);
      signal.addEventListener("abort", () => run.child.kill("SIGKILL"), { once: true });
      await started(run, signal);
      return run;
    };
    const run = await open(url);
    if (!hevc.has(device) && /Video: hevc/i.test(run.log())) {
      hevc.add(device);
      run.child.kill("SIGKILL");
      return (await open(await tuyaStream(i, device, url.startsWith("rtsp") ? "rtsp" : "hls"))).out;
    }
    return run.out;
  }, signal);
}

export async function tuyaSnapshot(i: Integration, device: string): Promise<{ type: string; data: Buffer }> {
  const key = `${i.id}:${device}`;
  let kept = pictures.get(key);
  if (!kept || Date.now() - kept.at > PICTURE_AGE) {
    // Tried again only after the same time when it fails: a camera card asks every 10 seconds
    kept = { at: Date.now(), value: eachSource(i, device, async url => {
      const run = ffmpeg(from(url), ["-frames:v", "1", "-vf", "scale='min(1280,iw)':-2", "-q:v", "4", "-f", "mjpeg"]);
      await started(run);
      const chunks: Buffer[] = [];
      const stop = setTimeout(() => run.child.kill("SIGKILL"), 5_000);
      for await (const chunk of run.out) chunks.push(chunk as Buffer);
      clearTimeout(stop);
      return Buffer.concat(chunks);
    }) };
    kept.value.catch(() => {});
    pictures.set(key, kept);
  }
  return { type: "image/jpeg", data: await kept.value };
}
