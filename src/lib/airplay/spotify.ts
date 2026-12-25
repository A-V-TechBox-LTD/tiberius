import { execFile, spawn, type ChildProcess } from "child_process";
import { createHash } from "crypto";
import { EventEmitter } from "events";
import { constants, openSync } from "fs";
import fs from "fs/promises";
import net from "net";
import os from "os";
import path from "path";
import WebSocket from "ws";
import { describeError } from "@/lib/errors";
import { cleanKey, SOLOIST_KEY } from "@/lib/integrations/types";
import type { Live, Player } from "./player";
import { LEAD, RATE, type Song } from "./output";
import { LOADER, run, SOUND, soloist, soloistAge } from "./soloist";

// A HomePod as a Spotify Connect speaker, with Spotify's own player (Soloist, soloist.ts): it shows up in the Spotify
// app on the same network under the HomePod's name, and choosing it there signs it in. Its sound goes to a small
// PulseAudio server of its own, which writes it into a pipe; from there it goes to the HomePod like any other sound.
// Its local WebSocket says what plays and takes play, pause, skip and seek

// key: the Soloist key is missing or refused; pair: waiting to be chosen in the Spotify app
export interface SpotifyStatus { state: "key" | "starting" | "pair" | "ready" | "error"; error?: string; elsewhere?: boolean }
// What a sign-in consists of: Soloist's own files, by name (base64)
export type SpotifySession = Record<string, string>;

// What is needed to go on with the music later: the song, what it was played from (a playlist, an album), what came next
// and where it was heard last, in seconds
export interface Playing { uri: string; context?: string; next: string[]; position: number; shuffle: boolean; repeat: "off" | "one" | "all"; at: number }

interface Entity { uri?: string; decorations?: { identity?: { name?: string }; visual_identity?: { cover?: { url: string; size: string }[] }; parent?: { entity?: Entity }; creators?: { entity?: Entity }[]; playback?: { duration_ms?: number } } }
interface Position { position_ms: number; timestamp_ms: number; speed: number }
interface Message {
  type: string; message?: string; logged_in?: boolean; is_active?: boolean; status?: string; item?: Entity; position?: Position; volume?: number;
  context?: Entity; upcoming?: { item?: Entity }[]; options?: { shuffle?: boolean; repeat?: string };
}

const NOTE_EVERY = 15_000;
const NO_SOUND = "Spotify says it is playing but sends no sound";
const BAD_KEY = "Spotify didn't accept the Soloist key. Enter it again, from the Spotify account with Premium";
const NO_KEY = "The saved Soloist key isn't a key. Copy it again from Spotify's page";
const PLAYABLE = /^spotify:(track|episode):\w+$/;
const MS = RATE * 4 / 1000;                               // bytes of sound per millisecond
const FIRST = 300 * MS;                                   // gathered before the first is taken: it comes in pieces
const KEPT = 400 * MS, MOST = 20_000 * MS;                // before it is known to play; while the HomePod is being reached
const SILENCE = Buffer.alloc(65_536);
const silent = (b: Buffer) => { for (let at = 0; at < b.length; at += SILENCE.length) { const part = b.subarray(at, at + SILENCE.length); if (!part.equals(SILENCE.subarray(0, part.length))) return false; } return true; };
// Not part of the sign-in: caches, counters, and what belongs to one run
const PASSING = /^(cache\/Storage|crashpad)\/|(^|\/)(\.lock|LOCK|LOG(\.old)?|soloist\.pid|ws\.(addr|port)|\w+_counters\.dat|api_key)$/;

// Why a program failed: its own words, never the command
const reason = (err: { signal?: string | null; code?: unknown }, said: string) =>
  /Error: ([^\n]+)/.exec(said)?.[1] || said.trim().split("\n").at(-1)?.split(": ").slice(-2).join(": ") || (err.signal ? `stopped (${err.signal})` : `code ${err.code}`);

export class SpotifyReceiver extends EventEmitter {
  status: SpotifyStatus = { state: "starting" };
  shuffle = false;
  repeat: "off" | "one" | "all" = "off";
  private dir = "";
  private child: ChildProcess | null = null;
  private server: ChildProcess | null = null;
  private pipe: net.Socket | null = null;
  private ws: WebSocket | null = null;
  stopped = false;
  private live: Live;
  private volume: number | null = null;                   // the slider in the Spotify app
  private told = new Map<number, number>();               // volumes that aren't somebody's hand, until when: what it was given, had before or remembered
  private settled = 0;                                    // until then a volume is Spotify remembering, not somebody's hand
  private retry?: ReturnType<typeof setTimeout>;
  private timers: ReturnType<typeof setInterval>[] = [];
  private tries = 0;
  private savedHash = "";
  private startedAt = 0;
  // The sound that has come and wasn't taken yet
  private sound: Buffer[] = [];
  private size = 0;
  private taking = false;
  private flowing = false;                                // FIRST was gathered
  private left = false;                                   // the player let go of it: another device took the speaker
  private renewing = false;                               // it ends to start again with a newer build
  private soundAt = 0;                                    // when music (not silence) last came
  // What Soloist said last, and what of it the player was told
  private now = { active: false, status: "idle", moving: false, item: null as Entity | null, position: null as Position | null };
  private done = { uri: "", status: "idle", anchor: null as Position & { moving: boolean } | null };
  private context = "";
  private next: string[] = [];
  private noted: { uri: string; context: string; at: number } | null = null;   // what is kept of what plays (note)
  private idle?: ReturnType<typeof setTimeout>;
  private queue = Promise.resolve();

  // saved: the sign-in from before; onSession hands over a new one to keep, onPlaying what plays (null: nothing any
  // more). onReady: signed in, each time it starts
  constructor(private name: string, private key: string, private saved: SpotifySession | null, private player: Player, private o: { onSession: (s: SpotifySession) => Promise<void>; volume: () => number | null; setVolume: (v: number) => void; onPlaying: (p: Playing | null) => Promise<void>; onReady: () => void }) {
    super();
    this.key = cleanKey(key);
    this.live = {
      read: n => this.read(n),
      release: () => { this.left = true; this.taking = false; this.flush(); this.send("pause"); },
      command: c => this.command(c === "next" ? "skip_next" : c === "previous" ? "skip_prev" : c === "play" || (c === "toggle" && this.now.status !== "playing") ? "play" : "pause"),
    };
    if (SOLOIST_KEY.test(this.key)) this.start(); else this.status = { state: "key", error: NO_KEY };
  }

  private set(s: SpotifyStatus) {
    const was = JSON.stringify(this.status);
    this.status = s;
    if (JSON.stringify(s) !== was) this.emit("change");
  }
  // Shown on the HomePod's page, and in the log
  private problem(text: string | null) {
    this.player.error = text;
    if (text) console.error(`[homepod] ${this.name}: ${text}`);
    this.emit("change");
  }

  // ---- The programs ----

  private async start(expired = false) {
    try {
      this.set({ state: "starting" });
      // The speaker's own volume is the only one: Soloist starts with it, once it is known
      const program = await soloist(expired);
      for (let n = 0; n < 40 && this.o.volume() === null && !this.stopped; n++) await new Promise(r => setTimeout(r, 500));
      if (this.stopped) return;
      this.volume = this.o.volume() ?? 0;                   // not known: quiet, until the speaker says
      this.startedAt = Date.now();
      const dir = this.dir = await fs.mkdtemp(path.join(os.tmpdir(), "tiberius-spotify-"));
      const data = path.join(dir, "data");
      await fs.mkdir(data, { mode: 0o700 });
      for (const [name, content] of Object.entries(this.saved ?? {})) {
        const file = path.resolve(data, name);
        if (!file.startsWith(data + path.sep)) continue;
        await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
        await fs.writeFile(file, Buffer.from(content, "base64"), { mode: 0o600 });
      }
      const env = { PATH: process.env.PATH ?? "", HOME: dir, XDG_RUNTIME_DIR: dir, TMPDIR: dir, PULSE_SERVER: `unix:${dir}/sound.sock` } as unknown as NodeJS.ProcessEnv;
      // Encrypted by Soloist with the device id among those files; given on stdin, so no list of processes shows it
      await new Promise<void>((done, fail) => execFile(LOADER, run(program, ["setup-api-key", "--data-dir", data]), { env, timeout: 15_000 }, (err, out, said) => err ? fail(new Error(`Spotify's player couldn't save its key: ${reason(err, out + said)}`)) : done()).stdin!.on("error", () => {}).end(`${this.key}\n`));
      if (this.stopped) return this.clean();

      // Paced by the clock, not by who reads: paced by the pipe it takes a pipeful at once, more than Soloist has ready,
      // and fills the rest with silence. Nothing playing: it rests after a second
      const server = this.server = spawn(LOADER, run(path.join(SOUND, "pulseaudio"), ["-n", "--daemonize=no", "--exit-idle-time=-1", "--disable-shm=yes", "--use-pid-file=no", "--realtime=no", "--high-priority=no", "-p", SOUND,
        "-L", `module-pipe-sink file=${dir}/sound format=s16le rate=${RATE} channels=2 use_system_clock_for_timing=yes`,
        "-L", `module-native-protocol-unix socket=${dir}/sound.sock auth-anonymous=1`,   // after the pipe: its socket is what is waited for
        "-L", "module-suspend-on-idle timeout=1"]), { stdio: "ignore", env });
      server.once("error", err => this.ended(server, err.message));
      server.once("exit", () => this.ended(server, "The sound server stopped"));
      await this.appears(path.join(dir, "sound.sock"), () => this.server === server);
      if (this.stopped || this.server !== server) return void (this.dir === dir && this.clean());
      // Opened for both ways, so it neither waits for a writer nor ends when one leaves
      const pipe = this.pipe = new net.Socket({ fd: openSync(path.join(dir, "sound"), constants.O_RDWR | constants.O_NONBLOCK), readable: true, writable: false });   // closes it too
      pipe.on("error", () => {});
      pipe.on("data", d => this.take(d));

      const child = this.child = spawn(LOADER, run(program, ["-n", this.name, "--data-dir", data, "--cache-dir", path.join(dir, "cache"), "--cache-size", "200", "--ws", "127.0.0.1:0", "--volume-passthrough", "--initial-volume", String(this.volume)]),
        { stdio: ["ignore", "pipe", "pipe"], env });
      let last = "";
      for (const s of [child.stdout!, child.stderr!]) s.on("data", (d: Buffer) => {
        const text = d.toString();
        // One that worked before isn't thrown away for one refusal: it is tried again
        if (/make sure the API key is valid/i.test(text) && this.status.state !== "ready") {
          if (this.saved) last = BAD_KEY; else { this.set({ state: "key", error: BAD_KEY }); this.clean(); }
        }
        const error = /(?:^|\n)Error: ([^\n]+)/.exec(text)?.[1];
        if (error) last = error;
      });
      child.once("error", err => this.ended(child, err.message));
      child.once("exit", code => this.ended(child, last || "Spotify's player stopped", code === 10));
      const file = path.join(data, "ws.port");
      await this.appears(file, () => this.child === child);
      if (this.child !== child) return;
      this.listen(child, Number(await fs.readFile(file, "utf8")));
      // The sign-in is renewed now and then: a changed one is kept. A newer build is taken while nothing plays
      this.timers = [
        setInterval(() => { this.keep().catch(() => {}); }, 20_000),
        setInterval(() => this.note(), NOTE_EVERY),
        setInterval(async () => {
          await soloist().catch(() => {});
          if (this.player.live === this.live || await soloistAge() > Date.now() - this.startedAt) return;
          this.renewing = true;
          this.child?.kill("SIGTERM");
        }, 3_600_000),
      ];
    } catch (err) { this.ended(this.child ?? this.server, describeError(err)); }
  }

  private async appears(file: string, going: () => boolean) {
    for (let n = 0; n < 100 && going() && !this.stopped; n++) {
      if ((await fs.stat(file).catch(() => null)) && (!file.endsWith("port") || (await fs.readFile(file, "utf8")).trim())) return;
      await new Promise(r => setTimeout(r, 100));
    }
    if (going() && !this.stopped) throw new Error("Spotify's player didn't start");
  }

  private clean() {
    this.timers.forEach(clearInterval);
    this.timers = [];
    clearTimeout(this.idle);
    this.ws?.close();
    const { child, server, dir } = this;
    this.ws = this.child = this.server = null;
    for (const p of [child, server]) if (p && p.exitCode === null) { p.kill("SIGTERM"); setTimeout(() => p.kill("SIGKILL"), 3000).unref(); }
    this.pipe?.destroy();
    this.pipe = null;
    this.flush();
    this.taking = false;
    this.now = { active: false, status: "idle", moving: false, item: null, position: null };
    this.done = { uri: "", status: "idle", anchor: null };
    this.context = "";
    this.next = [];
    this.noted = null;
    if (dir) setTimeout(() => { fs.rm(dir, { recursive: true, force: true }).catch(() => {}); }, 500).unref();
    this.dir = "";
  }

  private ended(who: ChildProcess | null, error: string, expired = false) {
    if (who !== this.child && who !== this.server) return;   // one that was let go
    const long = this.startedAt > 0 && Date.now() - this.startedAt > 600_000, renewing = this.renewing;
    this.renewing = false;
    this.clean();
    this.player.liveEnd(this.live).catch(() => {});
    if (this.stopped) return;
    if (long) this.tries = 0;
    if (!expired && !renewing) console.error(`[homepod] Spotify on ${this.name}: ${error}`);
    if (!expired && !renewing) this.set({ state: "error", error: error.slice(0, 200) });
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this.start(expired), (expired && !this.tries++) || long ? 1000 : Math.min(300, 10 * 2 ** this.tries++) * 1000);
  }

  // keep: the sign-in is saved once more
  async stop(keep = true) {
    const playing = this.playing();                       // exactly where it is, before anything is let go
    this.stopped = true;
    const noted = keep && playing ? this.o.onPlaying(playing).catch(() => {}) : null;
    clearTimeout(this.retry);
    this.player.liveEnd(this.live).catch(() => {});
    const { child } = this;
    // It writes its last changes as it ends
    if (keep && child && this.status.state === "ready") {
      const over = new Promise<void>(r => { child.once("exit", () => r()); setTimeout(r, 300); });
      child.kill("SIGTERM");
      const dir = this.dir;
      await over;
      this.dir = dir;
      await this.keep().catch(() => {});
    }
    this.clean();
    await noted;
  }

  // ---- What plays, kept outside too, so it goes on after a restart ----

  playing(): Playing | null {
    const { item, active } = this.now, uri = item?.uri, song = this.player.liveSong?.song;
    if (!active || !uri || this.done.status !== "playing" || this.left || this.player.live !== this.live) return null;
    const position = song?.id === uri ? Math.min(this.player.position, song.duration ?? Infinity) : 0;
    return { uri, ...(this.context ? { context: this.context } : {}), next: this.next, position, shuffle: this.shuffle, repeat: this.repeat, at: Date.now() };
  }
  // At once for another song, and now and then for the position. Paused or moved away: nothing to go on with
  private note() {
    if (this.stopped) return;
    const p = this.playing(), was = this.noted;
    if (!p && !was) return;
    if (p && was && was.uri === p.uri && was.context === this.context && p.at - was.at < NOTE_EVERY - 1000) return;
    if (p && p.uri !== was?.uri) this.send("get_queue", { limit: 50 });
    this.noted = p && { uri: p.uri, context: this.context, at: p.at };
    this.o.onPlaying(p).catch(err => console.error(`[homepod] ${this.name}: what plays isn't saved: ${describeError(err)}`));
  }
  // Whether it plays (that song) within so many ms
  async plays(ms: number, uri?: string) {
    for (const end = Date.now() + ms; !this.stopped; await new Promise(r => setTimeout(r, 250))) {
      if (this.now.active && this.now.moving && (!uri || this.now.item?.uri === uri)) return true;
      if (Date.now() >= end) break;
    }
    return false;
  }
  get place() { return this.at(this.now.position) / 1000; }

  // ---- The sign-in, kept outside: a container starts empty ----

  private async keep() {
    if (!this.dir || this.status.state !== "ready") return;
    const data = path.join(this.dir, "data"), files: SpotifySession = {};
    for (const f of await fs.readdir(data, { recursive: true, withFileTypes: true })) {
      if (!f.isFile()) continue;
      const file = path.join(f.parentPath, f.name), name = path.relative(data, file);
      if (PASSING.test(name)) continue;
      const content = await fs.readFile(file).catch(() => null);
      if (content && content.length < 1_000_000) files[name] = content.toString("base64");
    }
    const hash = createHash("sha256").update(JSON.stringify(Object.entries(files).sort())).digest("hex");
    if (hash === this.savedHash || !Object.keys(files).length) return;
    await this.o.onSession(files).then(() => { this.savedHash = hash; this.saved = files; }, err => console.error(`[homepod] Spotify sign-in not saved: ${describeError(err)}`));
  }

  // ---- The sound ----

  private flush() { this.sound = []; this.size = 0; this.flowing = false; }
  private take(d: Buffer) {
    const quiet = silent(d);
    if (!quiet) { this.soundAt = Date.now(); if (this.player.error === NO_SOUND) this.problem(null); }
    else if (this.taking && Date.now() - this.soundAt > 20_000 && !this.player.error) this.problem(NO_SOUND);
    if (quiet && (!this.taking || (!this.size && this.player.position < 0.5))) return;   // nothing plays, or before the first note
    this.sound.push(d);
    this.size += d.length;
    const most = this.taking || this.done.status === "paused" ? MOST : KEPT;   // paused: what is left is heard when it plays on
    while (this.size > most && this.sound.length > 1) this.size -= this.sound.shift()!.length;
  }
  private read(n: number): Buffer | null {
    if (this.size < (this.flowing ? n : FIRST)) { this.flowing = false; return null; }
    this.flowing = true;
    const parts: Buffer[] = [];
    for (let left = n; left > 0;) {
      const b = this.sound[0];
      if (b.length <= left) { parts.push(b); left -= b.length; this.sound.shift(); }
      else { parts.push(b.subarray(0, left)); this.sound[0] = b.subarray(left); left = 0; }
    }
    this.size -= n;
    return parts.length === 1 ? parts[0] : Buffer.concat(parts, n);
  }

  // ---- What it says ----

  private send(command: string, more: object = {}) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: "command", command, ...more })); }
  private command(c: string, more: object = {}) {
    if (this.ws?.readyState !== WebSocket.OPEN) throw new Error("Spotify isn't ready on this HomePod yet");
    this.send(c, more);
  }

  private listen(child: ChildProcess, port: number) {
    const ws = this.ws = new WebSocket(`ws://127.0.0.1:${port}`);
    ws.on("error", () => {});
    // What it remembers from before isn't a choice: it is told the speaker's volume again
    ws.on("open", () => { this.settled = Date.now() + 5000; this.volume = null; const v = this.o.volume(); if (v !== null) this.volumeIs(v); });
    ws.on("close", () => { if (this.child === child && this.ws === ws) setTimeout(() => { if (this.child === child) this.listen(child, port); }, 1000); });
    ws.on("message", raw => { try { this.heard(JSON.parse(String(raw)) as Message); } catch (err) { console.error(`[homepod] Spotify: ${describeError(err)}`); } });
  }

  private heard(m: Message) {
    const n = this.now;
    if (m.type === "auth_state") {
      if (m.logged_in) {
        if (this.status.state !== "ready") {
          this.set({ state: "ready" });
          this.settled = Date.now() + 5000;
          setTimeout(() => { this.keep().catch(() => {}); }, 3000);
          const v = this.o.volume();
          if (v !== null) this.volumeIs(v);                   // turned while it was starting
          this.send("get_state");
          this.o.onReady();
        }
      } else if (this.status.state !== "key") this.set({ state: "pair", elsewhere: !this.reachable() });
    }
    if (m.options) {
      const repeat = { off: "off", context: "all", track: "one" }[m.options.repeat ?? "off"] as typeof this.repeat ?? "off", shuffle = !!m.options.shuffle;
      if (repeat !== this.repeat || shuffle !== this.shuffle) { this.repeat = repeat; this.shuffle = shuffle; this.emit("change"); }
    }
    if (m.is_active !== undefined) {
      if (m.is_active && !n.active) this.settled = Math.max(this.settled, Date.now() + 3000);
      n.active = m.is_active;
    }
    if (m.type === "volume_changed" || m.type === "playback_state") this.volumeSaid(m.volume, m.type === "volume_changed");
    if (m.context) this.context = m.context.uri ?? "";
    if (m.type === "queue_changed") this.next = (m.upcoming ?? []).flatMap(x => PLAYABLE.test(x.item?.uri ?? "") ? [x.item!.uri!] : []).slice(0, 50);
    if (m.item?.uri) {
      if (n.item?.uri !== m.item.uri && !m.position) n.position = { position_ms: 0, timestamp_ms: Date.now(), speed: 1 };   // its own place may come later
      n.item = m.item;
    }
    if (m.status) {
      // Its position stands still while it is paused or waits for data, whether it says so or not
      const moving = m.status === "playing";
      if (moving !== n.moving && n.position) n.position = { ...n.position, position_ms: this.at(n.position), timestamp_ms: Date.now() };
      n.moving = moving;
      if (m.status !== "buffering") n.status = m.status;
    }
    if (m.position) n.position = m.position;
    // Playing, whatever the order the news comes in
    if (n.moving && n.active && !this.taking) { this.taking = true; this.soundAt = Date.now(); }
    // One after the other: a change waits for the speaker to have done the one before
    this.queue = this.queue.then(() => this.apply()).then(() => this.note()).catch(err => console.error(`[homepod] Spotify on ${this.name}: ${describeError(err)}`));
  }

  // Where the song is, by an anchor Soloist gave
  private at(p: Position | null) { return p ? Math.max(0, p.position_ms + (this.now.moving ? (Date.now() - p.timestamp_ms) * p.speed : 0)) : 0; }
  private song(): Song | null {
    const i = this.now.item, d = i?.decorations, album = d?.parent?.entity?.decorations;
    if (!i?.uri || !d?.identity?.name) return null;
    const covers = [...d.visual_identity?.cover ?? [], ...album?.visual_identity?.cover ?? []], size = ["large", "default", "xlarge", "small"];
    const cover = covers.sort((a, b) => size.indexOf(a.size) - size.indexOf(b.size))[0]?.url;
    return {
      id: i.uri, title: d.identity.name, artist: d.creators?.map(c => c.entity?.decorations?.identity?.name).filter(Boolean).join(", ") || undefined, album: album?.identity?.name,
      artwork: cover?.startsWith("https://") ? cover : undefined, duration: d.playback?.duration_ms ? d.playback.duration_ms / 1000 : undefined,
    };
  }

  // Brings the player to what Soloist said last
  private async apply() {
    const { active, status, item, position } = this.now, p = this.player, l = this.live, song = this.song(), was = this.done;
    clearTimeout(this.idle);
    if (!active || status === "idle") {
      this.done = { uri: "", status: "idle", anchor: null };
      this.taking = false;
      // Between two songs it can be idle for a moment
      if (p.live === l) { if (active) this.idle = setTimeout(() => { p.liveEnd(l).catch(() => {}); }, 1500 + this.size / MS); else { this.flush(); await p.liveEnd(l); } }
      return;
    }
    const uri = item?.uri ?? "";
    // The sound gathered here comes before what Soloist plays now
    const place = async (jumped: boolean) => { if (song) await p.liveIs(l, song, this.at(position) / 1000, jumped, jumped ? 0 : this.size / MS); };
    // A jump within the song: its new place isn't where the old one would be by now
    const moved = !!was.anchor && !!position && was.uri === uri && Math.abs(position.position_ms - was.anchor.position_ms - (was.anchor.moving ? (position.timestamp_ms - was.anchor.timestamp_ms) * was.anchor.speed : 0)) > 1500;
    this.done = { uri, status, anchor: position && { ...position, moving: this.now.moving } };
    if (status === "playing") {
      const first = p.live !== l || this.left;
      if (was.uri && was.uri !== uri && !first) {
        // The next song follows on by itself near the end of the last one (crossfade: up to 12 s before it)
        const old = p.liveSong, left = old?.song.duration ? old.song.duration - p.position : 0, jumped = left > (LEAD + this.size / MS) / 1000 + 13;
        if (jumped) this.flush();
        await place(jumped);
      } else if (moved && !first) { this.flush(); await place(true); }
      if (was.status !== "playing" || first) {
        this.left = false;
        await p.livePlay(l);
        if (first) await place(false);
      } else if (was.anchor && was.anchor.moving !== this.now.moving && was.uri === uri) await place(false);   // it had to wait for data
    } else if (status === "paused") {
      this.taking = false;
      if (was.status === "playing") { await p.livePause(l); return; }
      if (p.live === l && (moved || was.uri !== uri)) { this.flush(); await place(true); }
    }
  }

  // ---- The volume ----

  // Only somebody's hand on the slider in Spotify moves the speaker: a change it reports as one, while it has been the
  // active player for a moment. Anything else is what Spotify remembers from before, or an answer that was already on its
  // way: that never touches the speaker, Spotify is told the speaker's volume instead
  private volumeSaid(v: number | undefined, changed: boolean) {
    if (v === undefined || v === this.volume || (this.told.get(v) ?? 0) > Date.now()) return;
    const now = this.o.volume();
    if (now === null || !changed || !this.now.active || Date.now() < this.settled) {
      this.volume = v;
      if (now !== null) this.volumeIs(now);
      this.told.set(v, Date.now() + 10_000);
      return;
    }
    this.volume = v;
    if (Math.abs(v - now) > 1) this.o.setVolume(v);       // 1: it rounds
  }
  // The HomePod's volume changed: the slider in the Spotify app follows. Not connected: it is told once it is
  volumeIs(v: number) {
    if (this.status.state !== "ready" || v === this.volume || this.ws?.readyState !== WebSocket.OPEN) return;
    for (const [k, until] of this.told) if (until < Date.now()) this.told.delete(k);
    if (this.volume !== null) this.told.set(this.volume, Date.now() + 3000);
    this.volume = v;
    this.told.set(v, Date.now() + 5000);
    this.send("set_volume", { volume: v });
  }

  seek(seconds: number) { this.command("seek", { position_ms: Math.round(seconds * 1000) }); }
  setShuffle(on: boolean) { this.command("set_shuffle", { enabled: on }); }
  setRepeat(r: "off" | "one" | "all") {
    this.command(r === "one" ? "set_repeat_context" : "set_repeat_track", { enabled: false });
    this.command(r === "one" ? "set_repeat_track" : "set_repeat_context", { enabled: r !== "off" });
  }

  // The Spotify app finds it only on its own network: a container with a network of its own isn't there
  private reachable() {
    const net24 = (a: string) => a.split(".").slice(0, 3).join(".");
    return !/^\d+(\.\d+){3}$/.test(this.player.host) || Object.values(os.networkInterfaces()).some(i => i?.some(x => x.family === "IPv4" && net24(x.address) === net24(this.player.host)));
  }
}
