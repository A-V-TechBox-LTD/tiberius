import crypto from "node:crypto";
import dgram from "node:dgram";
import net from "node:net";
import tls from "node:tls";
import zlib from "node:zlib";

// Roborock vacuums speak the same framed, encrypted messages on the local network (TCP 58867) and through the
// Roborock cloud's MQTT broker; protocol details follow python-roborock, the library Home Assistant uses.

export type RoborockVersion = "1.0" | "L01";
export const ROBOROCK_VERSIONS: RoborockVersion[] = ["1.0", "L01"];
const KNOWN = ["1.0", "A01", "B01", "L01"];
const SALT = Buffer.from("TXdfu$jyZ#TZHsg4");
const BROADCAST_KEY = Buffer.from("qWKYcdQWrbm9hPqe");
export const ROBOROCK_PORT = 58867;
const BROADCAST_PORT = 58866;

const HELLO = 0, HELLO_RESPONSE = 1, GENERAL_REQUEST = 4, RPC_REQUEST = 101, MAP_RESPONSE_PART = 300, MAP_RESPONSE = 301;

export interface Message { version: string; seq: number; random: number; timestamp: number; protocol: number; payload?: Buffer }
// The nonces the local hello agreed on: L01 binds every message to them
interface Keys { localKey: string; connectNonce?: number; ackNonce?: number }

const randomInt = (min: number, max: number) => crypto.randomInt(min, max + 1);
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
const now = () => Math.floor(Date.now() / 1000);

// The timestamp's hex digits in a fixed shuffled order: part of every message key
function encodeTimestamp(ts: number) {
  const hex = ts.toString(16).padStart(8, "0");
  return Buffer.from([5, 6, 3, 7, 1, 2, 0, 4].map(n => hex[n]).join(""));
}

function l01Params(m: Message, k: Keys) {
  const key = crypto.createHash("sha256").update(Buffer.concat([encodeTimestamp(m.timestamp), Buffer.from(k.localKey), SALT])).digest();
  const iv = crypto.createHash("sha256").update(Buffer.concat([u32(m.seq), u32(m.random), u32(m.timestamp)])).digest().subarray(0, 12);
  const aad = Buffer.concat([u32(m.seq), u32(k.connectNonce ?? 0), k.ackNonce === undefined ? Buffer.alloc(0) : u32(k.ackNonce), u32(m.random), u32(m.timestamp)]);
  return { key, iv, aad };
}

const ecbKey = (m: Message, k: Keys) => crypto.createHash("md5").update(Buffer.concat([encodeTimestamp(m.timestamp), Buffer.from(k.localKey), SALT])).digest();

function encrypt(m: Message, k: Keys, plain: Buffer) {
  if (m.version === "L01") {
    const { key, iv, aad } = l01Params(m, k);
    const c = crypto.createCipheriv("aes-256-gcm", key, iv).setAAD(aad);
    const body = Buffer.concat([c.update(plain), c.final()]);
    return Buffer.concat([body, c.getAuthTag()]);
  }
  const c = crypto.createCipheriv("aes-128-ecb", ecbKey(m, k), null);
  return Buffer.concat([c.update(plain), c.final()]);
}

function decrypt(m: Message, k: Keys, data: Buffer) {
  if (m.version === "L01") {
    const { key, iv, aad } = l01Params(m, k);
    const d = crypto.createDecipheriv("aes-256-gcm", key, iv).setAAD(aad);
    d.setAuthTag(data.subarray(-16));
    return Buffer.concat([d.update(data.subarray(0, -16)), d.final()]);
  }
  const d = crypto.createDecipheriv("aes-128-ecb", ecbKey(m, k), null);
  return Buffer.concat([d.update(data), d.final()]);
}

// version(3) seq(4) random(4) timestamp(4) protocol(2) [length(2) payload] crc32(4); over TCP each message is
// preceded by its own length (4)
export function buildMessage(m: Message, k: Keys, prefixed: boolean) {
  const head = Buffer.alloc(17);
  head.write(m.version, 0, "latin1");
  head.writeUInt32BE(m.seq >>> 0, 3);
  head.writeUInt32BE(m.random >>> 0, 7);
  head.writeUInt32BE(m.timestamp >>> 0, 11);
  head.writeUInt16BE(m.protocol, 15);
  let body = head;
  if (m.payload) {
    const sealed = encrypt(m, k, m.payload);
    const len = Buffer.alloc(2);
    len.writeUInt16BE(sealed.length);
    body = Buffer.concat([head, len, sealed]);
  }
  const framed = Buffer.concat([body, u32(zlib.crc32(body))]);
  return prefixed ? Buffer.concat([u32(framed.length), framed]) : framed;
}

// One message without its length prefix; null when it isn't one (or doesn't decrypt with this key)
export function parseMessage(frame: Buffer, k: Keys): Message | null {
  if (frame.length < 17) return null;
  const version = frame.subarray(0, 3).toString("latin1");
  if (!KNOWN.includes(version)) return null;
  const m: Message = { version, seq: frame.readUInt32BE(3), random: frame.readUInt32BE(7), timestamp: frame.readUInt32BE(11), protocol: frame.readUInt16BE(15) };
  // A message without a payload (hello, ping) is the header alone, with or without a checksum
  if (frame.length < 19 + 4) return m;
  const len = frame.readUInt16BE(17);
  if (19 + len + 4 !== frame.length) return m;
  if (frame.readUInt32BE(19 + len) !== zlib.crc32(frame.subarray(0, 19 + len))) return null;
  if (!len) return m;
  try { m.payload = decrypt(m, k, frame.subarray(19, 19 + len)); } catch { return null; }
  return m;
}

// Complete messages in what arrived over TCP so far, and the bytes of the one still arriving
export function parseStream(buf: Buffer, k: Keys): { messages: Message[]; rest: Buffer } {
  const messages: Message[] = [];
  let at = 0;
  while (buf.length - at >= 4) {
    const len = buf.readUInt32BE(at);
    if (len > 0x100000 || (len >= 3 && !KNOWN.includes(buf.subarray(at + 4, at + 7).toString("latin1")))) {
      // Out of step: carry on from the next message start
      const next = KNOWN.map(v => buf.indexOf(v, at + 5, "latin1")).filter(n => n >= 4).sort((a, b) => a - b)[0];
      if (next === undefined) return { messages, rest: Buffer.alloc(0) };
      at = next - 4;
      continue;
    }
    if (buf.length - at - 4 < len) break;
    const m = parseMessage(buf.subarray(at + 4, at + 4 + len), k);
    if (m) messages.push(m);
    at += 4 + len;
  }
  return { messages, rest: buf.subarray(at) };
}

// The JSON a v1 request carries: the call under datapoint 101 (with the cloud's security block over MQTT)
function requestPayload(id: number, method: string, params: unknown, security?: object) {
  const inner = JSON.stringify({ id, method, params: params ?? [], ...(security ? { security } : {}) });
  return Buffer.from(JSON.stringify({ dps: { "101": inner }, t: now() }));
}

// The answer to call `id` in a message, if it is one: { result } or { error }
function responseFor(m: Message, id: number): { result?: unknown; error?: unknown } | null {
  if (!m.payload) return null;
  try {
    const dps = (JSON.parse(m.payload.toString()) as { dps?: Record<string, unknown> }).dps;
    const raw = dps?.["102"];
    if (typeof raw !== "string") return null;
    const r = JSON.parse(raw) as { id?: number; result?: unknown; error?: unknown };
    return r.id === id ? r : null;
  } catch { return null; }
}

function settle(r: { result?: unknown; error?: unknown }, method: string) {
  if (r.error) {
    const e = r.error as { message?: string };
    throw new Error(`${method}: ${typeof e === "object" && e?.message ? e.message : JSON.stringify(r.error)}`);
  }
  if (r.result === "unknown_method") throw new Error(`${method}: not supported by this model`);
  return r.result;
}

export interface Channel { rpc(method: string, params?: unknown): Promise<unknown>; close(): void }

// A local connection to one vacuum: hello (agrees the protocol version and nonces), then calls one at a time
export class RoborockLocal implements Channel {
  private socket: net.Socket | null = null;
  private buf: Buffer = Buffer.alloc(0);
  private keys: Keys;
  private waiting: ((m: Message) => boolean)[] = [];
  version: RoborockVersion | null = null;

  constructor(private ip: string, localKey: string, private preferred?: RoborockVersion) {
    this.keys = { localKey, connectNonce: randomInt(10000, 32767) };
  }

  private next(match: (m: Message) => boolean, timeout: number): Promise<Message> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waiting = this.waiting.filter(w => w !== check); reject(new Error("no answer")); }, timeout);
      const check = (m: Message) => { if (!match(m)) return false; clearTimeout(timer); resolve(m); return true; };
      this.waiting.push(check);
    });
  }

  async open(timeout = 3000) {
    const s = net.connect({ host: this.ip, port: ROBOROCK_PORT });
    this.socket = s;
    s.on("data", chunk => {
      const { messages, rest } = parseStream(Buffer.concat([this.buf, chunk]), this.keys);
      this.buf = rest;
      for (const m of messages) { const w = this.waiting.find(f => f(m)); if (w) this.waiting = this.waiting.filter(f => f !== w); }
    });
    s.on("error", () => s.destroy());
    await new Promise<void>((resolve, reject) => {
      s.setTimeout(timeout, () => { s.destroy(); reject(new Error(`${this.ip} didn't answer on port ${ROBOROCK_PORT}`)); });
      s.once("connect", () => { s.setTimeout(0); resolve(); });
      s.once("error", err => reject(err));
    });
    const order = this.preferred ? [this.preferred, ...ROBOROCK_VERSIONS.filter(v => v !== this.preferred)] : ROBOROCK_VERSIONS;
    for (const version of order) {
      const hello = { version, seq: 1, random: this.keys.connectNonce!, timestamp: now(), protocol: HELLO };
      s.write(buildMessage(hello, this.keys, true));
      try {
        const answer = await this.next(m => m.protocol === HELLO_RESPONSE && m.seq === 1, timeout);
        this.keys.ackNonce = answer.random;
        this.version = version;
        return;
      } catch { /* the other version */ }
    }
    this.close();
    throw new Error(`${this.ip} didn't answer the hello (protocol 1.0 or L01)`);
  }

  async rpc(method: string, params?: unknown, timeout = 4000) {
    if (!this.socket || !this.version) throw new Error("not connected");
    const id = randomInt(10000, 32767);
    const m: Message = { version: this.version, seq: randomInt(100000, 999999), random: randomInt(10000, 99999), timestamp: now(), protocol: GENERAL_REQUEST, payload: requestPayload(id, method, params) };
    let answer: { result?: unknown; error?: unknown } | null = null;
    const reply = this.next(r => !!(answer = responseFor(r, id)), timeout);
    this.socket.write(buildMessage(m, this.keys, true));
    await reply.catch(() => { throw new Error(`${method}: no answer from ${this.ip}`); });
    return settle(answer!, method);
  }

  close() { this.socket?.destroy(); this.socket = null; }
}

// Opens a local connection, makes the calls in order and closes it: each call's result, or the error it gave
export async function localCalls(ip: string, localKey: string, version: RoborockVersion | undefined, calls: [string, unknown?][], timeout = 3000) {
  const c = new RoborockLocal(ip, localKey, version);
  await c.open(timeout);
  try {
    const results: (unknown | Error)[] = [];
    for (const [method, params] of calls) {
      results.push(await c.rpc(method, params).catch((e: unknown) => e instanceof Error ? e : new Error(String(e))));
      if (results[0] instanceof Error) break;               // it stopped answering, or doesn't take the main one: the rest isn't asked
    }
    return { version: c.version!, results };
  } finally { c.close(); }
}

// What a vacuum announces on UDP 58866 every few seconds: its cloud id, address and protocol
export function decodeBroadcast(data: Buffer): { duid: string; ip: string; version: RoborockVersion } | null {
  try {
    const version = data.subarray(0, 3).toString("latin1");
    let plain: Buffer;
    if (version === "L01") {
      // version(3) unknown(6) length(2) payload crc32(4); AES-GCM keyed by the broadcast token, iv from the header
      const len = data.readUInt16BE(9);
      if (data.readUInt32BE(11 + len) !== zlib.crc32(data.subarray(0, 11 + len))) return null;
      const sealed = data.subarray(11, 11 + len);
      const key = crypto.createHash("sha256").update(BROADCAST_KEY).digest();
      const iv = crypto.createHash("sha256").update(data.subarray(0, 9)).digest().subarray(0, 12);
      const d = crypto.createDecipheriv("aes-256-gcm", key, iv);
      d.setAuthTag(sealed.subarray(-16));
      plain = Buffer.concat([d.update(sealed.subarray(0, -16)), d.final()]);
    } else if (version === "1.0") {
      // version(3) seq(4) protocol(2) length(2) payload crc32(4); AES-ECB with the broadcast token itself
      const len = data.readUInt16BE(9);
      if (data.readUInt32BE(11 + len) !== zlib.crc32(data.subarray(0, 11 + len))) return null;
      const d = crypto.createDecipheriv("aes-128-ecb", BROADCAST_KEY, null);
      plain = Buffer.concat([d.update(data.subarray(11, 11 + len)), d.final()]);
    } else return null;
    const j = JSON.parse(plain.toString()) as { duid?: string; ip?: string };
    return j.duid && j.ip ? { duid: j.duid, ip: j.ip, version } : null;
  } catch { return null; }
}

// Listens for the vacuums' broadcasts (heard only when Tiberius is on the same network: host networking in Docker)
export function listenBroadcasts(ms: number): Promise<Map<string, { ip: string; version: RoborockVersion }>> {
  const found = new Map<string, { ip: string; version: RoborockVersion }>();
  const s = dgram.createSocket({ type: "udp4", reuseAddr: true });
  s.on("message", msg => { const b = decodeBroadcast(msg); if (b) found.set(b.duid, { ip: b.ip, version: b.version }); });
  s.on("error", () => { try { s.close(); } catch { /* closed */ } });
  try { s.bind(BROADCAST_PORT); } catch { /* port taken */ }
  return new Promise(resolve => setTimeout(() => { try { s.close(); } catch { /* closed */ } resolve(found); }, ms));
}

function portOpen(ip: string, timeout: number): Promise<boolean> {
  return new Promise(resolve => {
    const s = net.connect({ host: ip, port: ROBOROCK_PORT });
    const done = (open: boolean) => { s.destroy(); resolve(open); };
    s.setTimeout(timeout, () => done(false));
    s.once("connect", () => done(true));
    s.once("error", () => done(false));
  });
}

async function pool<T, R>(items: T[], size: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const n = next++; out[n] = await fn(items[n]); }
  }));
  return out;
}

// The addresses answering on TCP 58867, each matched to a vacuum by the key it answers get_status with
// (a wrong key gets no answer at all)
export async function scanRoborock(hosts: string[], devices: { duid: string; key: string }[]) {
  const found = new Map<string, { ip: string; version: RoborockVersion }>();
  const open = (await pool(hosts, 64, async ip => (await portOpen(ip, 700)) ? ip : null)).filter((ip): ip is string => !!ip);
  const remaining = [...devices];
  await pool(open, 4, async ip => {
    for (const d of [...remaining]) {
      if (!remaining.includes(d)) continue;
      const c = new RoborockLocal(ip, d.key);
      try {
        await c.open(1500);
        await c.rpc("get_status", undefined, 2000);
        found.set(d.duid, { ip, version: c.version! });
        remaining.splice(remaining.indexOf(d), 1);
        return;
      } catch { /* not this one */ } finally { c.close(); }
    }
  });
  return { found, open };
}

// The Roborock cloud's MQTT broker: a request published for a vacuum gets its answer on the matching "o" topic.
// A minimal MQTT 3.1.1 client (connect, subscribe, publish at QoS 0), enough for a few calls per read.
export interface MqttParams { url: string; user: string; password: string; inTopic: string; outTopic: string }

function mqttString(s: string | Buffer) {
  const b = typeof s === "string" ? Buffer.from(s) : s;
  const len = Buffer.alloc(2);
  len.writeUInt16BE(b.length);
  return Buffer.concat([len, b]);
}

function mqttPacket(type: number, body: Buffer) {
  const len: number[] = [];
  let n = body.length;
  do { let byte = n % 128; n = Math.floor(n / 128); if (n > 0) byte |= 0x80; len.push(byte); } while (n > 0);
  return Buffer.concat([Buffer.from([type, ...len]), body]);
}

// Whole packets received so far: type and body
function mqttPackets(buf: Buffer): { packets: { type: number; body: Buffer }[]; rest: Buffer } {
  const packets: { type: number; body: Buffer }[] = [];
  let at = 0;
  for (;;) {
    let mult = 1, len = 0, i = at + 1, complete = false;
    while (i < buf.length && i < at + 5) {
      const b = buf[i++];
      len += (b & 0x7f) * mult;
      mult *= 128;
      if (!(b & 0x80)) { complete = true; break; }
    }
    if (!complete || buf.length < i + len) break;
    packets.push({ type: buf[at], body: buf.subarray(i, i + len) });
    at = i + len;
  }
  return { packets, rest: buf.subarray(at) };
}

export class RoborockMqtt implements Channel {
  private socket: net.Socket | null = null;
  private buf: Buffer = Buffer.alloc(0);
  private waiting: ((type: number, body: Buffer) => boolean)[] = [];
  private keys: Keys;
  private ping?: ReturnType<typeof setInterval>;
  onPush?: (m: Message) => void;
  onClose?: () => void;

  constructor(private p: MqttParams, localKey: string, private security: object) { this.keys = { localKey }; }

  // Kept open for pushes: a PINGREQ every 30 s (the connection asks for 60 s keep-alive), so the broker keeps it
  keepAlive() {
    clearInterval(this.ping);
    this.ping = setInterval(() => { if (this.socket && !this.socket.destroyed) this.socket.write(Buffer.from([0xc0, 0])); }, 30_000);
  }

  private next(match: (type: number, body: Buffer) => boolean, timeout: number, what: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waiting = this.waiting.filter(w => w !== check); reject(new Error(what)); }, timeout);
      const check = (type: number, body: Buffer) => { if (!match(type, body)) return false; clearTimeout(timer); resolve(); return true; };
      this.waiting.push(check);
    });
  }

  async open(timeout = 8000) {
    const u = new URL(this.p.url.replace(/^ssl:/, "tls:"));
    const port = Number(u.port) || 8883;
    // tcp:// only for a test broker; the cloud's address is ssl://
    const s = u.protocol === "tcp:" ? net.connect({ host: u.hostname, port }) : tls.connect({ host: u.hostname, port, servername: u.hostname });
    this.socket = s;
    s.on("data", chunk => {
      const { packets, rest } = mqttPackets(Buffer.concat([this.buf, chunk]));
      this.buf = rest;
      for (const pk of packets) {
        const w = this.waiting.find(f => f(pk.type, pk.body));
        if (w) this.waiting = this.waiting.filter(f => f !== w);
        else if (pk.type >> 4 === 3 && this.onPush) {
          // A message nobody waits for: the vacuum telling about a change (kept connections, see watch below)
          const topicLen = pk.body.readUInt16BE(0);
          const msg = parseMessage(pk.body.subarray(2 + topicLen + ((pk.type >> 1) & 3 ? 2 : 0)), this.keys);
          if (msg) this.onPush(msg);
        }
      }
    });
    s.on("error", () => s.destroy());
    s.on("close", () => { clearInterval(this.ping); this.onClose?.(); });
    const connected = new Promise<void>((resolve, reject) => {
      s.setTimeout(timeout, () => { s.destroy(); reject(new Error("the Roborock cloud didn't answer")); });
      s.once(u.protocol === "tcp:" ? "connect" : "secureConnect", () => { s.setTimeout(0); resolve(); });
      s.once("error", err => reject(err));
    });
    await connected;
    let code = -1;
    const ack = this.next((type, body) => { if (type >> 4 !== 2) return false; code = body[1]; return true; }, timeout, "the Roborock cloud didn't accept the connection");
    const flags = 0xc2;   // user name, password, clean session
    s.write(mqttPacket(0x10, Buffer.concat([mqttString("MQTT"), Buffer.from([4, flags, 0, 60]),
      mqttString(crypto.randomBytes(8).toString("hex")), mqttString(this.p.user), mqttString(this.p.password)])));
    await ack.catch(err => { this.close(); throw err; });
    if (code !== 0) { this.close(); throw new Error(code === 4 || code === 5 ? "the Roborock cloud refused the sign-in (sign in again)" : `the Roborock cloud refused the connection (${code})`); }
    const subscribed = this.next(type => type >> 4 === 9, timeout, "the Roborock cloud didn't confirm the subscription");
    s.write(mqttPacket(0x82, Buffer.concat([Buffer.from([0, 1]), mqttString(this.p.outTopic), Buffer.from([0])])));
    await subscribed.catch(err => { this.close(); throw err; });
  }

  async rpc(method: string, params?: unknown, timeout = 8000) {
    if (!this.socket) throw new Error("not connected");
    const id = randomInt(10000, 32767);
    const m: Message = { version: "1.0", seq: randomInt(100000, 999999), random: randomInt(10000, 99999), timestamp: now(), protocol: RPC_REQUEST, payload: requestPayload(id, method, params, this.security) };
    let answer: { result?: unknown; error?: unknown } | null = null;
    const reply = this.next((type, body) => {
      if (type >> 4 !== 3) return false;
      const topicLen = body.readUInt16BE(0);
      if (body.subarray(2, 2 + topicLen).toString() !== this.p.outTopic) return false;
      // QoS above 0 carries a packet id after the topic
      const start = 2 + topicLen + ((type >> 1) & 3 ? 2 : 0);
      const msg = parseMessage(body.subarray(start), this.keys);
      return !!(msg && (answer = responseFor(msg, id)));
    }, timeout, `${method}: no answer through the Roborock cloud`);
    this.socket.write(mqttPacket(0x30, Buffer.concat([mqttString(this.p.inTopic), buildMessage(m, this.keys, false)])));
    await reply;
    return settle(answer!, method);
  }

  // get_map_v1 (cloud only): the answer is the map file itself, in a protocol 301 message (a large map: 300 parts first,
  // with the same random and timestamp, numbered by seq). Its payload: endpoint(8) unused(8) request id(2, little
  // endian) unused(6), then the gzip'd map, AES-128-CBC encrypted with the request's nonce and a zero IV.
  async map(timeout = 20_000): Promise<Buffer> {
    if (!this.socket) throw new Error("not connected");
    const { endpoint, nonce } = this.security as { endpoint: string; nonce: string };
    const ours = Buffer.from(endpoint);
    const id = randomInt(10000, 32767);
    const pending = new Map<string, Map<number, { last: boolean; payload: Buffer }>>();
    let result: Buffer | null = null;
    let failure: Error | null = null;
    const decode = (payload: Buffer) => {
      if (payload.length < 24 || !payload.subarray(0, 8).subarray(0, ours.length).equals(ours) || payload.readUInt16LE(16) !== id) return false;
      try {
        const d = crypto.createDecipheriv("aes-128-cbc", Buffer.from(nonce, "hex"), Buffer.alloc(16));
        result = zlib.gunzipSync(Buffer.concat([d.update(payload.subarray(24)), d.final()]));
      } catch { failure = new Error("get_map_v1: the map couldn't be read"); }
      return true;
    };
    const reply = this.next((type, body) => {
      if (type >> 4 !== 3) return false;
      const topicLen = body.readUInt16BE(0);
      if (body.subarray(2, 2 + topicLen).toString() !== this.p.outTopic) return false;
      const msg = parseMessage(body.subarray(2 + topicLen + ((type >> 1) & 3 ? 2 : 0)), this.keys);
      if (!msg?.payload || (msg.protocol !== MAP_RESPONSE && msg.protocol !== MAP_RESPONSE_PART)) return false;
      const key = `${msg.random}:${msg.timestamp}`;
      const last = msg.protocol === MAP_RESPONSE;
      if (last && !pending.has(key) && msg.payload.subarray(0, ours.length).equals(ours)) return decode(msg.payload);
      const parts = pending.get(key) ?? new Map();
      pending.set(key, parts.set(msg.seq, { last, payload: msg.payload }));
      const seqs = [...parts.keys()].sort((a, b) => a - b);
      const whole = parts.get(seqs[seqs.length - 1])!.last && seqs.every((n, k) => n === seqs[0] + k);
      if (!whole) return false;
      pending.delete(key);
      return decode(Buffer.concat(seqs.map(n => parts.get(n)!.payload)));
    }, timeout, "get_map_v1: no map through the Roborock cloud");
    const m: Message = { version: "1.0", seq: randomInt(100000, 999999), random: randomInt(10000, 99999), timestamp: now(), protocol: RPC_REQUEST, payload: requestPayload(id, "get_map_v1", [], this.security) };
    this.socket.write(mqttPacket(0x30, Buffer.concat([mqttString(this.p.inTopic), buildMessage(m, this.keys, false)])));
    await reply;
    if (failure) throw failure;
    return result!;
  }

  close() {
    clearInterval(this.ping);
    this.onClose = undefined;
    if (this.socket && !this.socket.destroyed) { try { this.socket.end(Buffer.from([0xe0, 0])); } catch { /* closed */ } }
    this.socket?.destroy();
    this.socket = null;
  }
}
