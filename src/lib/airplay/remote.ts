import { randomBytes, randomUUID } from "crypto";
import { EventEmitter } from "events";
import { HapSession, buildBinaryPlist } from "@sonn-audio/node-airplay";
import { describeError } from "@/lib/errors";
import { dict, hkdf, openChannel, openSession, plistOf, type AirPlaySession } from "./session";

// What a HomePod plays and its controls, whoever started the music (a phone, Siri, Tiberius): Apple's MediaRemote
// protocol, the one the Home app and Control Center use. It runs inside an AirPlay 2 session set up for remote control
// only, on a data channel of its own; the messages are protobufs. Message layout and field numbers as pyatv documents
// them. The speaker pushes every change, so nothing is polled.

// ---- Just enough protobuf ----

type Field = [number, string | number | boolean | Buffer | { float: number } | { double: number } | undefined];
const varint = (n: number | bigint) => { const out: number[] = []; let v = BigInt(n); do { out.push(Number(v & 127n) | (v > 127n ? 128 : 0)); v >>= 7n; } while (v); return Buffer.from(out); };
export function encode(fields: Field[]): Buffer {
  return Buffer.concat(fields.flatMap(([n, v]) => {
    if (v === undefined) return [];
    if (typeof v === "number" || typeof v === "boolean") return [varint(n << 3), varint(Number(v))];
    if (typeof v === "string" || Buffer.isBuffer(v)) { const b = Buffer.from(v as string); return [varint(n << 3 | 2), varint(b.length), b]; }
    if ("float" in v) { const b = Buffer.alloc(4); b.writeFloatLE(v.float); return [varint(n << 3 | 5), b]; }
    const b = Buffer.alloc(8); b.writeDoubleLE(v.double); return [varint(n << 3 | 1), b];
  }));
}

function readVarint(b: Buffer, at: number): [number, number] {
  let v = 0n, shift = 0n;
  for (;;) {
    if (at >= b.length) throw new Error("message cut short");
    const x = b[at++];
    v |= BigInt(x & 127) << shift;
    if (!(x & 128)) return [Number(v), at];
    shift += 7n;
  }
}

export class Message {
  private fields = new Map<number, (number | Buffer)[]>();
  private types = new Map<number, number>();
  constructor(b: Buffer) {
    for (let at = 0; at < b.length;) {
      let tag: number, value: number | Buffer;
      [tag, at] = readVarint(b, at);
      const type = tag & 7, n = Math.floor(tag / 8);
      if (type === 0) [value, at] = readVarint(b, at);
      else {
        let size = type === 1 ? 8 : 4;
        if (type === 2) [size, at] = readVarint(b, at);
        else if (type !== 1 && type !== 5) throw new Error(`unknown field type ${type}`);
        value = b.subarray(at, at + size);
        at += size;
      }
      this.fields.set(n, [...this.fields.get(n) ?? [], value]);
      this.types.set(n, type);
    }
  }
  has(n: number) { return this.fields.has(n); }
  int(n: number) { const v = this.fields.get(n)?.at(-1); return typeof v === "number" ? v : undefined; }
  bytes(n: number) { const v = this.fields.get(n)?.at(-1); return Buffer.isBuffer(v) ? v : undefined; }
  str(n: number) { return this.bytes(n)?.toString("utf8"); }
  real(n: number) { const v = this.bytes(n); return v?.length === 8 ? v.readDoubleLE() : v?.length === 4 ? v.readFloatLE() : undefined; }
  sub(n: number) { const v = this.bytes(n); return v && new Message(v); }
  subs(n: number) { return (this.fields.get(n) ?? []).filter(Buffer.isBuffer).map(v => new Message(v)); }
  // A later message with only some fields: those replace ours
  merge(o: Message) { for (const [n, v] of o.fields) { this.fields.set(n, v); this.types.set(n, o.types.get(n)!); } }
  raw(): Buffer {
    return Buffer.concat([...this.fields].flatMap(([n, list]) => list.flatMap(v => {
      const type = this.types.get(n)!, tag = varint(n << 3 | type);
      return typeof v === "number" ? [tag, varint(v)] : type === 2 ? [tag, varint(v.length), v] : [tag, v];
    })));
  }
}

// ---- Messages: ProtocolMessage type (field 1) and the field its content is in ----

const T = {
  command: [1, 6], setState: [4, 9], deviceInfo: [15, 20], updatesConfig: [16, 21], volumeAvailable: [17, 22], keyboard: [24, 0], queueRequest: [32, 37],
  deviceInfoUpdate: [37, 20], connectionState: [38, 42], generic: [42, 0], getVolume: [49, 53], volumeIs: [50, 54], nowPlayingClient: [46, 50], nowPlayingPlayer: [47, 51], setVolume: [51, 55],
  volumeChanged: [52, 56], removeClient: [53, 57], removePlayer: [54, 58], updateItem: [56, 60], volumeCapabilities: [64, 68], defaultCommands: [72, 75],
} as const;
export const CMD = { play: 1, pause: 2, toggle: 3, next: 5, previous: 6, seek: 45, repeat: 46, shuffle: 47 } as const;
const STATE = { playing: 1, paused: 2 };
const AIRPLAY = "com.apple.tvairplayd";                    // the app that plays what comes over AirPlay
const APPLE_EPOCH = 978_307_200;   // 2001-01-01, where Apple's timestamps start

interface Player { state?: number; since: number; items: Message[]; location: number; commands: Message[] }
interface Client { name?: string; players: Map<string, Player>; active?: string; commands: Message[] }

export interface NowPlaying {
  state: "playing" | "paused" | "idle";
  title?: string; artist?: string; album?: string; app?: string;
  airplay?: boolean; since?: number;                      // sent by another device; when it began to play or paused
  duration?: number; position?: number; at?: number;
  artwork?: string;                                       // data URL: the speaker hands over the picture itself
  shuffle?: boolean; repeat?: "off" | "one" | "all";
  can: Set<number>;                                       // commands the app playing takes now
}

const RETRY = [5, 10, 20, 40, 60];

const SETTLED = 3000;                                      // ms a lower volume must last before it is the one to hold
const LOOK = 10_000;                                       // how often the speaker is asked for its volume: a report can get lost
const AGAIN = [300, 300, 300, 500, 500, 1000];              // ms until a volume the speaker didn't confirm is sent again
const RAISES = 4;                                          // times a volume turned up is sent: by then somebody may have turned it down
const GIVE_UP = 8;                                         // times, then the connection is made anew
const RENEW = 20 * 60_000, LOW = 10;                       // a volume below LOW % is sent again this often

// One HomePod's remote control, kept connected. "change" fires on every change of what plays, volume or connection.
// It also holds the volume: a HomePod raises itself (to 10 % exactly an hour after it was last set lower, or when a session
// starts). Only setVolume() may raise it. A low volume is renewed before the hour is over; any other rise, reported or found
// by asking, is put back until the speaker confirms it, and not shown. "held" fires when what is held changes
export class HomePodRemote extends EventEmitter {
  connected = false;
  error: string | null = null;
  volume: number | null = null;                           // 0-100
  held: number | null = null;                             // the most it may be
  private settling?: ReturnType<typeof setTimeout>;
  private putting?: ReturnType<typeof setTimeout>;        // what is held was sent and isn't confirmed yet
  private asked: number | null = null;                    // what setVolume() was given, until the speaker has it
  private known = false;                                  // the volume was read on this connection
  private channel: { destroy(): void } | null = null;
  private sent = 0;                                       // times in a row
  private renewed = 0;                                    // when the volume was last sent
  private looking?: ReturnType<typeof setInterval>;
  private session: AirPlaySession | null = null;
  private write: ((m: Buffer) => void) | null = null;
  private waiting = new Map<string, (m: Message) => void>();
  private clients = new Map<string, Client>();
  private activeClient: string | null = null;
  private output = "";                                    // the id its volume goes by
  private art: { key: string; url: string } | null = null;
  private askedArt = "";
  private tries = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private opening: Promise<void> | null = null;

  constructor(readonly host: string) { super(); }

  // Connects once (and again after it drops); resolves when the first try is over, connected or not
  start(): Promise<void> {
    if (this.connected || this.stopped) return Promise.resolve();
    clearTimeout(this.timer);
    return this.opening ??= this.open().then(() => { this.error = null; this.tries = 0; }, err => { this.fail(describeError(err)); }).finally(() => { this.opening = null; });
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    clearTimeout(this.settling);
    clearTimeout(this.putting);
    clearInterval(this.looking);
    this.channel?.destroy();
    this.session?.close();
    this.session = this.channel = this.write = null;
    this.connected = this.known = false;
  }

  // Once its volume was read on this connection: what is known from before may be old
  async ready() {
    for (let n = 0; n < 50 && !this.known && !this.stopped; n++) await new Promise(r => setTimeout(r, 200));
    if (!this.known) throw new Error("The HomePod isn't connected");
  }

  private fail(reason: string) {
    clearTimeout(this.putting);
    clearInterval(this.looking);
    this.putting = undefined;
    this.asked = null;
    this.channel?.destroy();
    this.session?.close();
    this.session = this.channel = this.write = null;
    this.connected = this.known = false;
    this.error = reason;
    this.clients.clear();
    this.activeClient = null;
    this.waiting.clear();
    if (this.stopped) return;
    this.timer = setTimeout(() => { this.start(); }, RETRY[Math.min(this.tries++, RETRY.length - 1)] * 1000);
    this.emit("change");
  }

  private async open() {
    const s = await openSession(this.host);
    if (this.stopped) { s.close(); throw new Error("stopped"); }
    this.session = s;
    s.onClose(reason => { if (this.session === s) this.fail(reason); });
    const id = randomBytes(6);
    const mac = [...id].map(v => v.toString(16).padStart(2, "0")).join(":").toUpperCase();
    const events = Number((await s.setup({
      isRemoteControlOnly: true, timingProtocol: "None", osName: "iPhone OS", osVersion: "18.0", osBuildVersion: "22A3354", sourceVersion: "550.10", model: "iPhone14,3",
      name: "Tiberius", deviceID: mac, macAddress: mac, sessionUUID: randomUUID().toUpperCase(),
    })).eventPort ?? 0);
    if (!events) throw new Error("The speaker opened no event channel");
    await s.openEvents(events);
    await s.rtsp.request("RECORD", { uri: s.url });
    const seed = randomBytes(8).readBigUInt64BE() >> 1n;
    const setup = await s.setup({ streams: [{ type: 130, controlType: 2, channelID: randomUUID().toUpperCase(), seed, clientUUID: randomUUID().toUpperCase(), wantsDedicatedSocket: true, clientTypeUUID: "1910A70F-DBC0-4242-AF95-115DB30604E1" }] });
    const port = Number(dict((setup.streams as unknown[] | undefined)?.[0]).dataPort ?? 0);
    if (!port) throw new Error("The speaker opened no remote control channel");
    const salt = `DataStream-Salt${seed}`;
    const hap = new HapSession(hkdf(s.key, salt, "DataStream-Output-Encryption-Key"), hkdf(s.key, salt, "DataStream-Input-Encryption-Key"), s.key);
    let buffer = Buffer.alloc(0), sequence = 0x1_0000_0000n + BigInt(randomBytes(4).readUInt32BE());
    const frame = (type: string, command: string, seq: bigint, payload: Buffer) => {
      const h = Buffer.alloc(32);
      h.writeUInt32BE(32 + payload.length); h.write(type, 4, "latin1"); h.write(command, 16, "latin1"); h.writeBigUInt64BE(seq, 20);
      return hap.encrypt(Buffer.concat([h, payload]));
    };
    const socket = await openChannel(this.host, port, hap, plain => {
      buffer = Buffer.concat([buffer, plain]);
      while (buffer.length >= 32) {
        const size = buffer.readUInt32BE();
        if (size < 32 || buffer.length < size) return;
        const data = dict(plistOf(Buffer.from(buffer.subarray(32, size))).params).data;
        if (buffer.toString("latin1", 4, 8) === "sync") socket.write(frame("rply", "", buffer.readBigUInt64BE(20), Buffer.alloc(0)));
        buffer = Buffer.from(buffer.subarray(size));
        if (Buffer.isBuffer(data)) this.receive(data);
      }
    }, reason => { if (this.session === s) this.fail(reason); });
    if (this.session !== s) { socket.destroy(); throw new Error("closed by the speaker"); }
    this.channel = socket;
    s.onClose(() => socket.destroy());
    this.write = m => { socket.write(frame("sync", "comm", sequence++, buildBinaryPlist({ params: { data: Buffer.concat([varint(m.length), m]) } }))); };
    s.keepAlive();

    // The introduction comes first, or the speaker says nothing; then what to report
    const info = await this.ask(T.deviceInfo, [
      [1, randomUUID().toUpperCase()], [2, "Tiberius"], [3, "iPhone"], [4, "22A3354"], [5, "com.apple.TVRemote"], [6, "344.28"], [7, 1], [8, 108], [9, true], [10, true],
      [12, "com.apple.TVMusic"], [13, true], [14, true], [15, true], [17, 2], [21, 1], [22, 1],
    ]);
    this.learnOutput(info.sub(T.deviceInfo[1]));
    this.send(T.connectionState, [[1, 2]]);
    await this.ask(T.updatesConfig, [[1, true], [2, false], [3, true], [4, true], [5, true]]).catch(() => null);
    this.send(T.keyboard, []);
    const beat = setInterval(() => { this.ask(T.generic, []).catch(() => { if (this.session === s) this.fail("the speaker stopped answering"); }); }, 30_000);
    s.onClose(() => clearInterval(beat));
    socket.once("close", () => clearInterval(beat));
    if (this.session !== s) throw new Error("closed by the speaker");
    this.connected = true;
    this.look();
    this.looking = setInterval(() => this.look(), LOOK);
    this.emit("change");
  }

  private send(type: readonly [number, number], content: Field[], identifier?: string) {
    if (!this.write) throw new Error("The HomePod isn't connected");
    this.write(encode([[1, type[0]], [2, identifier], [4, 0], [type[1], type[1] ? encode(content) : undefined], [85, randomUUID().toUpperCase()]]));
  }
  private ask(type: readonly [number, number], content: Field[]): Promise<Message> {
    const id = randomUUID().toUpperCase();
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.waiting.delete(id); reject(new Error("The HomePod didn't answer")); }, 5000);
      this.waiting.set(id, m => { clearTimeout(t); this.waiting.delete(id); resolve(m); });
      try { this.send(type, content, id); } catch (err) { clearTimeout(t); this.waiting.delete(id); reject(err); }
    });
  }

  private receive(data: Buffer) {
    try {
      for (let at = 0; at < data.length;) {
        let length = data.length - at;
        if (data[at] !== 8) [length, at] = readVarint(data, at);   // a few messages come without their length
        this.handle(new Message(data.subarray(at, at + length)));
        at += length;
      }
    } catch (err) { console.error(`[homepod] ${this.host}: a message wasn't understood: ${describeError(err)}`); }
  }

  private learnOutput(info?: Message) { this.output = info?.str(35) || info?.str(19) || this.output; }
  private client(m?: Message) {
    const id = m?.str(2) ?? "";
    const c = this.clients.get(id) ?? { players: new Map(), commands: [] } as Client;
    c.name = m?.str(7) ?? c.name;
    this.clients.set(id, c);
    return c;
  }
  private player(path?: Message): Player {
    const c = this.client(path?.sub(2)), id = path?.sub(3)?.str(1) ?? "";
    const p = c.players.get(id) ?? { since: 0, items: [], location: 0, commands: [] };
    c.players.set(id, p);
    return p;
  }

  private handle(m: Message) {
    const type = m.int(1), waiting = this.waiting.get(m.str(2) ?? "");
    if (waiting) waiting(m);
    const at = (t: readonly [number, number]) => type === t[0] ? m.sub(t[1]) ?? new Message(Buffer.alloc(0)) : undefined;
    let x: Message | undefined;
    if ((x = at(T.setState))) {
      const p = this.player(x.sub(9));
      const state = x.int(6) ?? p.state;
      if (state !== p.state) { p.state = state; p.since = Date.now(); }
      if (x.has(2)) p.commands = x.sub(2)!.subs(1);
      const q = x.sub(3);
      if (q) {
        // The answer to our artwork request repeats the song with its picture
        const old = new Map(p.items.map(i => [i.str(1), i]));
        p.items = q.subs(2);
        for (const i of p.items) if (!i.has(3) && old.get(i.str(1))?.has(3) && old.get(i.str(1))!.sub(2)?.str(80) === i.sub(2)?.str(80)) i.merge(new Message(encode([[3, old.get(i.str(1))!.bytes(3)]])));
        p.location = q.int(1) ?? 0;
      }
    } else if ((x = at(T.updateItem))) {
      const p = this.player(x.sub(2));
      for (const u of x.subs(1)) {
        const item = p.items.find(i => i.str(1) === u.str(1)), meta = item?.sub(2), more = u.sub(2);
        if (item && meta && more) { meta.merge(more); item.merge(new Message(encode([[2, meta.raw()]]))); }
      }
    } else if ((x = at(T.nowPlayingClient))) { this.client(x.sub(1)); this.activeClient = x.sub(1)?.str(2) ?? null; }
    else if ((x = at(T.nowPlayingPlayer))) this.client(x.sub(1)?.sub(2)).active = x.sub(1)?.sub(3)?.str(1);
    else if ((x = at(T.defaultCommands))) this.client(x.sub(9)?.sub(2)).commands = x.sub(2)?.subs(1) ?? [];
    else if ((x = at(T.removeClient))) { const id = x.sub(1)?.str(2) ?? ""; this.clients.delete(id); if (this.activeClient === id) this.activeClient = null; }
    else if ((x = at(T.removePlayer))) { const c = this.client(x.sub(1)?.sub(2)), id = x.sub(1)?.sub(3)?.str(1) ?? ""; c.players.delete(id); if (c.active === id) c.active = undefined; }
    else if ((x = at(T.deviceInfoUpdate))) this.learnOutput(x);
    else if ((x = at(T.volumeChanged))) { const v = x.real(1); if (v !== undefined && (!x.str(3) || !this.output || x.str(3) === this.output)) this.volumeSaid(Math.round(v * 100)); }
    else return;
    this.wantArtwork();
    this.emit("change");
  }

  private current() {
    const c = this.activeClient !== null ? this.clients.get(this.activeClient) : undefined;
    const p = c?.players.get(c.active ?? "MediaRemote-DefaultPlayer") ?? (c && c.active === undefined ? c.players.values().next().value : undefined);
    const item = p?.items[p.location];
    return { c, p, item, meta: item?.sub(2) };
  }

  // The picture of the song playing is asked for once: the state only says there is one
  private wantArtwork() {
    const { item, meta } = this.current();
    const key = `${item?.str(1)}|${meta?.str(80) ?? ""}|${meta?.str(1) ?? ""}`;
    const data = item?.bytes(3);
    if (data?.length) {
      const type = data[0] === 0x89 ? "image/png" : "image/jpeg";
      if (this.art?.key !== key) this.art = { key, url: data.length <= 200_000 ? `data:${type};base64,${data.toString("base64")}` : "" };
    } else if (item && meta?.int(19) && this.art?.key !== key && this.askedArt !== key) {
      this.askedArt = key;
      // location, length, size (240 px is enough for a card; the picture travels with every update), return it to us
      try { this.send(T.queueRequest, [[1, this.current().p!.location], [2, 1], [4, { double: 240 }], [5, { double: 240 }], [13, true]]); } catch { /* not connected */ }
    }
  }

  get playing(): NowPlaying {
    const { c, p, item, meta } = this.current();
    const commands = [...p?.commands ?? [], ...c?.commands ?? []];
    const can = new Set(commands.filter(x => x.int(2)).map(x => x.int(1)!));
    const state = !meta?.str(1) && !p?.state ? "idle" : p?.state === STATE.playing ? "playing" : p?.state === STATE.paused && meta ? "paused" : "idle";
    if (state === "idle") return { state, can: new Set() };
    const shuffle = commands.find(x => x.int(1) === CMD.shuffle)?.int(11), repeat = commands.find(x => x.int(1) === CMD.repeat)?.int(10);
    const stamp = meta?.real(74), key = `${item?.str(1)}|${meta?.str(80) ?? ""}|${meta?.str(1) ?? ""}`;
    return {
      state, can, app: c?.name, airplay: this.activeClient === AIRPLAY, since: p?.since,
      title: meta?.str(1), artist: meta?.str(7) || meta?.str(2), album: meta?.str(6),
      duration: meta?.real(14) || undefined, position: meta?.real(35), at: stamp ? Math.round((stamp + APPLE_EPOCH) * 1000) : undefined,
      artwork: this.art?.key === key && this.art.url ? this.art.url : meta?.str(70)?.startsWith("https://") ? meta.str(70) : undefined,
      ...(shuffle ? { shuffle: shuffle !== 1 } : {}), ...(repeat ? { repeat: repeat === 2 ? "one" : repeat === 3 ? "all" : "off" } : {}),
    };
  }

  async command(command: number, options?: { position?: number; shuffle?: boolean; repeat?: "off" | "one" | "all" }) {
    const o: Field[] = [
      [9, options?.position !== undefined ? { double: options.position } : undefined],
      [10, options?.repeat ? { off: 1, one: 2, all: 3 }[options.repeat] : undefined],
      [11, options?.shuffle !== undefined ? options.shuffle ? 3 : 1 : undefined],
      [17, options?.repeat || options?.shuffle !== undefined ? 0 : undefined],
    ];
    const answer = (await this.ask(T.command, [[1, command], [2, encode(o)]])).sub(7);
    const failed = answer?.int(1) || answer?.int(2);
    if (failed) throw new Error(answer?.int(2) === 10 || answer?.int(1) === 8 ? "Nothing is playing on the HomePod" : `The app playing refused it (${failed})`);
  }

  setVolume(level: number) {
    const to = Math.round(level);
    this.sendVolume(to);
    this.hold(to);
    clearTimeout(this.settling);
    clearTimeout(this.putting);
    this.sent = 0;
    this.asked = to;
    this.confirm();
    this.look();
  }
  private sendVolume(level: number) { this.send(T.setVolume, [[1, { float: level / 100 }], [2, this.output]]); this.renewed = Date.now(); }

  // Asks for the volume, and starts the speaker's hour again when it is low
  private look() {
    if (!this.write) return;
    this.ask(T.getVolume, [[1, this.output]]).then(m => {
      const said = m.sub(T.volumeIs[1])?.real(1);
      if (said === undefined) return;
      const v = Math.round(said * 100);
      this.volumeSaid(v);
      if (!this.putting && this.held !== null && this.held < LOW && (v === this.held || v === this.held + 1) && Date.now() - this.renewed >= RENEW) this.sendVolume(this.held);
      this.emit("change");
    }).catch(() => {});
  }

  // What to play at: never above what is held, whatever the speaker says now
  get level(): number | null { return this.volume === null ? this.held : this.held === null ? this.volume : Math.min(this.volume, this.held); }

  private hold(level: number) {
    if (level === this.held) return;
    this.held = level;
    this.emit("held", level);
  }
  // Turned down elsewhere (a phone, Siri, the speaker itself) and left there: that is what is held from now on
  private settle() {
    clearTimeout(this.settling);
    this.settling = setTimeout(() => { if (this.volume !== null && this.held !== null && this.volume < this.held) this.hold(this.volume); }, SETTLED);
  }
  private volumeSaid(v: number) {
    this.known = true;
    if (this.held === null) { this.volume = v; this.hold(v); return; }
    if (this.asked !== null && v < this.asked - 1 && this.sent < RAISES) { this.volume = v; return; }   // turned up here, and not there yet: it is sent again
    this.asked = null;
    if (v <= this.held + 1) {                             // 1: the speaker rounds
      if (this.putting && this.sent > 1) console.log(`[homepod] ${this.host}: back at ${v} %, sent ${this.sent} times`);
      clearTimeout(this.putting);
      this.putting = undefined;
      this.sent = 0;
      this.volume = v;
      this.settle();
      // From 9 % its own rise is 1 % as well: asked back, once a minute at most in case it does round
      if (v === LOW && this.held === LOW - 1 && Date.now() - this.renewed > 60_000) this.sendVolume(this.held);
      return;
    }
    clearTimeout(this.settling);
    if (this.sent >= GIVE_UP) this.volume = v;            // it can't be put back: shown as it is
    if (this.putting) return;
    console.log(`[homepod] ${this.host}: its volume rose to ${v} % by itself; put back to ${this.held} %`);
    this.put();
  }
  private put() {
    this.sent++;
    try { this.sendVolume(this.held!); } catch { return; }   // not connected: it is asked again once it is
    this.confirm();
  }
  // Until the speaker says the volume is what is held: asked, and sent again
  private confirm() {
    this.putting = setTimeout(() => {
      if (this.asked !== null && this.volume !== null && this.asked > this.volume && this.sent >= RAISES) { this.asked = null; this.putting = undefined; this.settle(); this.look(); return; }
      if (this.sent && this.sent % GIVE_UP === 0) { this.fail("the speaker didn't take the volume"); return; }
      this.look();
      this.put();
    }, AGAIN[Math.min(this.sent, AGAIN.length - 1)]);
  }
}
