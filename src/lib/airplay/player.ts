import { EventEmitter } from "events";
import { describeError } from "@/lib/errors";
import { LEAD, Output, PACKET, RATE, type Song, type SpeakerCommand } from "./output";

// What Tiberius itself plays on one HomePod: a live source (Spotify), and short sounds on top of it. Nothing playing: no
// session, so the speaker stays free for phones and Siri

// A live source runs itself: its commands go to it, and it says what plays and where. read: PCM (44.1 kHz, 16-bit,
// stereo) a packet at a time; null: not there yet. release: nobody reads it any more, so it must pause by itself
export interface Live { read(bytes: number): Buffer | null; command(c: SpeakerCommand): void; release(): void }

interface Chunk { n: number; pcm: Buffer }
const PACKET_MS = PACKET / 4 / RATE * 1000;
const IDLE_CLOSE = 15_000, PAUSE_CLOSE = 5 * 60_000;

export class Player extends EventEmitter {
  state: "idle" | "playing" | "paused" = "idle";
  error: string | null = null;
  inStep: boolean | null = null;                          // the speaker followed our clock the last time something played
  live: Live | null = null;
  liveSong: { song: Song; position: number; at: number } | null = null;
  private session: { from: number; to: number } | null = null;   // the last one; null: another player took the speaker
  private replay: Chunk[] = [];                           // sent but not heard when it was cut
  private flight: Chunk[] = [];                           // sent, about to be heard
  private overlay: { pcm: Buffer; at: number }[] = [];
  private out: Output | null = null;
  private opening: Promise<Output> | null = null;
  private pump?: ReturnType<typeof setInterval>;
  private closer?: ReturnType<typeof setTimeout>;
  private startedAt = 0;                                  // performance.now() of the timeline's first packet
  private sent = 0;                                       // packets since then

  constructor(readonly host: string, private o: { volume: () => number | null; ready: () => Promise<void> }) { super(); }

  // ---- The session ----

  private async output(): Promise<Output> {
    clearTimeout(this.closer);
    if (this.out) return this.out;
    // A session starts at the volume it is given: never one that may be old
    return this.opening ??= this.o.ready().then(() => { this.session = { from: Date.now(), to: Infinity }; return Output.open(this.host, {
      volume: this.o.volume,
      onCommand: c => { try { this.command(c); } catch (err) { console.error(`[homepod] ${this.host}: ${describeError(err)}`); } },
      onClose: () => { this.out = this.session = null; this.halt(); this.hold(); this.live?.release(); this.state = "idle"; this.changed(); },   // another player took the speaker, or it went away
    }); }).then(out => {
      this.out = out;
      this.closeLater(IDLE_CLOSE);                          // unless something plays on it: it may have been stopped meanwhile
      return out;
    }).finally(() => { this.opening = null; });
  }

  private halt() {
    clearInterval(this.pump);
    this.pump = undefined;
    this.flight = [];
  }

  private run() {
    if (this.pump || !this.out) return;
    clearTimeout(this.closer);
    this.out.start();
    this.startedAt = performance.now();
    this.sent = 0;
    this.flight = [];
    const wall = Date.now(), out = this.out;
    this.pump = setInterval(() => {
      try { this.tick(); }
      catch (err) { this.error = describeError(err); this.halt(); this.hold(); this.live?.release(); this.state = "idle"; this.closeLater(IDLE_CLOSE); this.changed(); }
    }, 10);
    setTimeout(() => { if (this.out === out && (this.pump || out.follows(wall))) { this.inStep = out.follows(wall); this.changed(); } }, 5000);
  }

  private closeLater(ms: number) {
    clearTimeout(this.closer);
    this.closer = setTimeout(() => { const out = this.out; this.out = null; this.halt(); this.over(); out?.close(); }, ms);
  }

  private over() { if (this.session) this.session.to = Date.now() + 3000; }
  // What the speaker calls playing since then is Tiberius' own session: a short sound, or what is left of a song
  owns(since: number) { return !!this.session && since >= this.session.from && since <= this.session.to; }

  // ---- Feeding it ----

  private tick() {
    const due = Math.floor((performance.now() - this.startedAt) / PACKET_MS);
    // Held up for longer than the speaker's buffer: the timeline starts again rather than catch up in one burst
    if (due - this.sent > LEAD / PACKET_MS) { this.startedAt = performance.now(); this.sent = 0; this.flight = []; this.out?.start(); return; }
    while (this.sent <= due && this.pump) {
      const c = this.next();
      if (!c) { this.halt(); this.closeLater(this.state === "paused" ? PAUSE_CLOSE : IDLE_CLOSE); return; }
      this.out!.send(c.pcm);
      this.flight.push(c);
      this.sent++;
    }
    const heard = this.heard();
    while (this.flight.length > 1 && this.flight[0].n < heard) this.flight.shift();
  }
  private heard() { return Math.floor((performance.now() - this.startedAt - LEAD) / PACKET_MS); }

  // The next packet; null when there is nothing left to play and all of it has been heard
  private next(): Chunk | null {
    let c = this.state === "playing" ? this.replay.shift() : undefined;
    if (!c && this.state === "playing") {
      const pcm = this.live?.read(PACKET);
      if (pcm) c = { n: 0, pcm };
    }
    const busy = this.state === "playing" || this.overlay.length > 0;
    if (!c && !busy && this.heard() > (this.flight.at(-1)?.n ?? -1)) return null;
    c = { pcm: c?.pcm ?? Buffer.alloc(PACKET), n: this.sent };
    if (this.overlay.length) {
      const pcm = Buffer.from(c.pcm);
      for (const s of this.overlay) {
        const part = s.pcm.subarray(s.at, s.at += PACKET);
        for (let i = 0; i + 1 < part.length; i += 2) pcm.writeInt16LE(Math.max(-32_768, Math.min(32_767, Math.round(pcm.readInt16LE(i) * 0.5) + part.readInt16LE(i))), i);
      }
      this.overlay = this.overlay.filter(s => s.at < s.pcm.length);
      c.pcm = pcm;
    }
    return c;
  }

  // Stops the sound at once; what wasn't heard is kept for the resume unless something else is coming
  private async cut(keep: boolean) {
    const heard = this.heard();
    if (this.pump) this.replay = keep ? [...this.flight.filter(c => c.n > heard), ...this.replay] : [];
    else if (!keep) this.replay = [];
    const was = !!this.pump;
    this.halt();
    if (was) await this.out?.cut();
  }

  get active() { return this.state !== "idle"; }

  // From Tiberius, a tap on the speaker, or an iPhone
  command(c: SpeakerCommand) { this.live?.command(c); }

  // Heard with what plays, which is turned down for it; alone when nothing plays. Resolves once it is on its way
  async sound(pcm: Buffer) {
    await this.output();
    this.overlay.push({ pcm, at: 0 });
    const since = Date.now(), out = this.out;
    this.run();
    for (let n = 0; n < 24 && out; n++) {
      if (out.follows(since)) { this.inStep = true; this.changed(); return; }
      await new Promise(r => setTimeout(r, 250));
    }
    this.inStep = false;
    this.changed();
    throw new Error("The HomePod took the sound but isn't following Tiberius' clock, so it stays silent. It must reach this server on UDP ports 319 and 320");
  }

  async stop() {
    const l = this.live;
    this.live = null;
    this.liveSong = null;
    l?.release();
    this.state = "idle";
    this.overlay = [];
    await this.cut(false);
    clearTimeout(this.closer);
    const out = this.out;
    this.out = null;
    this.over();
    await out?.close();
    this.changed();
  }

  // ---- A live source (Spotify): it says when it plays, pauses and jumps ----

  // Stopping: the position stays where it was heard last
  private hold() { if (this.liveSong) this.liveSong = { ...this.liveSong, position: this.position, at: Date.now() }; }
  async livePlay(l: Live) {
    if (this.live !== l) {
      await this.cut(false);
      this.live = l;
    }
    this.state = "playing";
    this.error = null;
    if (this.liveSong) this.liveSong = { ...this.liveSong, at: Date.now() + LEAD };   // goes on from where it was
    try { await this.output(); }
    catch (err) { this.error = describeError(err); this.state = "idle"; l.release(); this.changed(); throw err; }
    if (this.live === l && this.state === "playing") { this.run(); this.describe(); }
    this.changed();
  }
  async livePause(l: Live) {
    if (this.live !== l || this.state !== "playing") return;
    this.hold();
    this.state = "paused";
    await this.cut(true);
    this.closeLater(PAUSE_CLOSE);
    this.describe();
    this.changed();
  }
  // position: what it plays now, heard after the `ahead` ms of sound still to be sent and LEAD. jumped: it plays from
  // somewhere else now, so what was on its way is wrong
  async liveIs(l: Live, song: Song, position: number, jumped: boolean, ahead = 0) {
    if (this.live !== l) return;
    const behind = LEAD + ahead, heard = position - behind / 1000;
    this.liveSong = jumped ? { song, position, at: Date.now() + behind } : { song, position: Math.max(0, heard), at: Date.now() + Math.max(0, -heard * 1000) };
    if (jumped) { await this.cut(false); if (this.state === "playing") this.run(); }
    this.describe();
    this.changed();
  }
  async liveEnd(l: Live) {
    if (this.live !== l) return;
    this.live = null;
    this.liveSong = null;
    this.state = "idle";
    this.changed();
  }

  // ---- What it says ----

  get position(): number {
    return this.liveSong ? this.liveSong.position + (this.state === "playing" ? Math.max(0, Date.now() - this.liveSong.at) / 1000 : 0) : 0;
  }
  get playing(): Song | null { return this.liveSong?.song ?? null; }

  private describe() { this.out?.describe(this.playing, this.state === "playing", this.position); }
  private changed() { this.emit("change"); }
}
