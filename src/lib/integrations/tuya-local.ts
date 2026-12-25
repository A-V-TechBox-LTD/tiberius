import crypto from "crypto";
import dgram from "dgram";
import net from "net";
import os from "os";

// Tuya's local protocol (TCP 6668), as tinytuya implements it (github.com/jasonacox/tinytuya, core/*.py):
// - 3.3: 55AA frames with a CRC32; JSON encrypted AES-128-ECB with the device's local key; control frames carry a
//   "3.3" + 12 zero bytes header before the encrypted data.
// - 3.4: 55AA frames with an HMAC-SHA256; a session key is negotiated first (nonces exchanged, HMAC-checked);
//   the header goes inside the encrypted data.
// - 3.5: 6699 frames, AES-128-GCM (12-byte IV, the frame header as associated data), same negotiation.
// The local key comes from the cloud; the device's address from its UDP broadcasts or a scan of the local network.

export type TuyaVersion = "3.3" | "3.4" | "3.5";
export const TUYA_VERSIONS: TuyaVersion[] = ["3.3", "3.4", "3.5"];

const CMD = { NEG_START: 3, NEG_RESP: 4, NEG_FINISH: 5, CONTROL: 7, STATUS: 8, HEART_BEAT: 9, DP_QUERY: 10, CONTROL_NEW: 13, DP_QUERY_NEW: 16 } as const;
const NO_HEADER = new Set<number>([CMD.DP_QUERY, CMD.DP_QUERY_NEW, CMD.NEG_START, CMD.NEG_RESP, CMD.NEG_FINISH, 9, 18, 64]);
const P55 = 0x000055aa, S55 = 0x0000aa55, P66 = 0x00006699, S66 = 0x00009966;

function ecb(key: Buffer, data: Buffer, encrypt: boolean, pad = true) {
  const c = encrypt ? crypto.createCipheriv("aes-128-ecb", key, null) : crypto.createDecipheriv("aes-128-ecb", key, null);
  c.setAutoPadding(pad);
  return Buffer.concat([c.update(data), c.final()]);
}

function crc32(data: Buffer) {
  let c = ~0;
  for (const b of data) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
  return ~c >>> 0;
}

const hmac = (key: Buffer, data: Buffer) => crypto.createHmac("sha256", key).update(data).digest();

interface Frame { cmd: number; seq: number; payload: Buffer }

// One frame for the wire. hmacKey: 3.4 (55AA with HMAC) or the 3.5 GCM key; none: 3.3 (CRC32)
export function packFrame(prefix: number, seq: number, cmd: number, payload: Buffer, key?: Buffer, retcode?: number): Buffer {
  if (prefix === P66) {
    const body = retcode === undefined ? payload : Buffer.concat([u32(retcode), payload]);
    const header = Buffer.alloc(18);
    header.writeUInt32BE(P66, 0); header.writeUInt16BE(0, 4); header.writeUInt32BE(seq, 6); header.writeUInt32BE(cmd, 10);
    header.writeUInt32BE(12 + body.length + 16, 14);
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv("aes-128-gcm", key!, iv);
    c.setAAD(header.subarray(4));
    const ct = Buffer.concat([c.update(body), c.final()]);
    return Buffer.concat([header, iv, ct, c.getAuthTag(), u32(S66)]);
  }
  const body = retcode === undefined ? payload : Buffer.concat([u32(retcode), payload]);
  const header = Buffer.alloc(16);
  header.writeUInt32BE(P55, 0); header.writeUInt32BE(seq, 4); header.writeUInt32BE(cmd, 8);
  header.writeUInt32BE(body.length + (key ? 36 : 8), 12);
  const data = Buffer.concat([header, body]);
  const check = key ? hmac(key, data) : u32(crc32(data));
  return Buffer.concat([data, check, u32(S55)]);
}

const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };

// Splits complete frames off the front of a buffer; checks the CRC / HMAC / GCM tag and strips the return code.
// Returns the frames and what is left over.
export function unpackFrames(buf: Buffer, key: Buffer | undefined, withRetcode = true): { frames: Frame[]; rest: Buffer } {
  const frames: Frame[] = [];
  for (;;) {
    // Skip anything before a frame start
    let start = -1;
    for (let n = 0; n + 4 <= buf.length; n++) {
      const p = buf.readUInt32BE(n);
      if (p === P55 || p === P66) { start = n; break; }
    }
    if (start < 0) return { frames, rest: Buffer.alloc(0) };
    buf = buf.subarray(start);
    const prefix = buf.readUInt32BE(0);
    if (prefix === P55) {
      if (buf.length < 16) break;
      const len = buf.readUInt32BE(12);
      if (len > 0x10000) { buf = buf.subarray(4); continue; }
      if (buf.length < 16 + len) break;
      const frame = buf.subarray(0, 16 + len);
      buf = buf.subarray(16 + len);
      const endLen = key ? 36 : 8;
      if (len < endLen) continue;
      const signed = frame.subarray(0, 16 + len - endLen);
      const check = frame.subarray(16 + len - endLen, 16 + len - 4);
      const ok = key ? hmac(key, signed).equals(check) : u32(crc32(signed)).equals(check);
      if (!ok) throw new Error("bad checksum");
      const body = frame.subarray(16, 16 + len - endLen);
      frames.push({ seq: frame.readUInt32BE(4), cmd: frame.readUInt32BE(8), payload: withRetcode && body.length >= 4 ? body.subarray(4) : body });
    } else {
      if (buf.length < 18) break;
      const len = buf.readUInt32BE(14);
      if (len > 0x10000 || len < 28) { buf = buf.subarray(4); continue; }
      if (buf.length < 18 + len + 4) break;
      const frame = buf.subarray(0, 18 + len + 4);
      buf = buf.subarray(18 + len + 4);
      if (!key) throw new Error("6699 frame without a key");
      const iv = frame.subarray(18, 30);
      const d = crypto.createDecipheriv("aes-128-gcm", key, iv);
      d.setAAD(frame.subarray(4, 18));
      d.setAuthTag(frame.subarray(18 + len - 16, 18 + len));
      let body = Buffer.concat([d.update(frame.subarray(30, 18 + len - 16)), d.final()]);
      if (withRetcode && body.length >= 4) body = body.subarray(4);
      frames.push({ seq: frame.readUInt32BE(6), cmd: frame.readUInt32BE(10), payload: body });
    }
  }
  return { frames, rest: buf };
}

const header = (v: TuyaVersion) => Buffer.concat([Buffer.from(v), Buffer.alloc(12)]);

// One connection to one device, opened, used for one exchange and closed (devices accept very few connections)
class Session {
  private buf: Buffer = Buffer.alloc(0);
  private seq = 1;
  private key: Buffer;
  private waiting: ((err?: Error) => void) | null = null;
  private frames: Frame[] = [];
  private closed: Error | null = null;

  private constructor(private socket: net.Socket, private realKey: Buffer, private version: TuyaVersion) {
    this.key = realKey;
    socket.on("data", d => {
      this.buf = Buffer.concat([this.buf, d]);
      try {
        const { frames, rest } = unpackFrames(this.buf, this.version === "3.3" ? undefined : this.key);
        this.buf = rest;
        this.frames.push(...frames);
      } catch (err) { this.closed = err as Error; socket.destroy(); }
      this.wake();
    });
    socket.on("close", () => { this.closed ??= new Error("closed"); this.wake(); });
    socket.on("error", err => { this.closed ??= err; this.wake(); });
  }

  private wake(err?: Error) { const w = this.waiting; this.waiting = null; w?.(err); }

  static open(ip: string, localKey: string, version: TuyaVersion, timeout = 2500): Promise<Session> {
    return new Promise((resolve, reject) => {
      const socket = net.connect({ host: ip, port: 6668 });
      const timer = setTimeout(() => { socket.destroy(); reject(new Error(`No answer from ${ip}:6668`)); }, timeout);
      socket.once("connect", () => { clearTimeout(timer); resolve(new Session(socket, Buffer.from(localKey, "latin1"), version)); });
      socket.once("error", err => { clearTimeout(timer); reject(err); });
    });
  }

  close() { this.socket.destroy(); }

  private encode(cmd: number, json: Buffer): Buffer {
    const v = this.version;
    if (v === "3.5") return packFrame(P66, this.seq++, cmd, NO_HEADER.has(cmd) ? json : Buffer.concat([header(v), json]), this.key);
    if (v === "3.4") return packFrame(P55, this.seq++, cmd, ecb(this.key, NO_HEADER.has(cmd) ? json : Buffer.concat([header(v), json]), true), this.key);
    const enc = ecb(this.key, json, true);
    return packFrame(P55, this.seq++, cmd, NO_HEADER.has(cmd) ? enc : Buffer.concat([header(v), enc]));
  }

  send(cmd: number, json: Buffer) { this.socket.write(this.encode(cmd, json)); }

  // The next frame, decrypted (3.3 / 3.4) and without the version header
  async next(timeout: number): Promise<Frame> {
    const until = Date.now() + timeout;
    while (!this.frames.length) {
      if (this.closed) throw this.closed;
      const left = until - Date.now();
      if (left <= 0) throw new Error("timeout");
      await new Promise<void>((resolve) => {
        const t = setTimeout(() => { this.waiting = null; resolve(); }, left);
        this.waiting = () => { clearTimeout(t); resolve(); };
      });
    }
    const f = this.frames.shift()!;
    return { ...f, payload: this.decode(f.payload) };
  }

  private decode(p: Buffer): Buffer {
    const v = this.version;
    if (!p.length) return p;
    try {
      if (v === "3.4" && f16(p)) p = ecb(this.key, p, false);
      if (p.subarray(0, 3).toString() === v) p = p.subarray(15);
      if (v === "3.3" && p.length && f16(p)) p = ecb(this.key, p, false);
    } catch { /* not encrypted (a plain error text): kept as it is */ }
    return p;
  }

  // 3.4 / 3.5: agree on a session key. A wrong local key fails here (the device's HMAC doesn't match, or it hangs up).
  async negotiate(timeout: number) {
    if (this.version === "3.3") return;
    const real = this.realKey;
    const local = crypto.randomBytes(16);
    const neg = (cmd: number, data: Buffer) => this.version === "3.5"
      ? packFrame(P66, this.seq++, cmd, data, real)
      : packFrame(P55, this.seq++, cmd, ecb(real, data, true), real);
    this.socket.write(neg(CMD.NEG_START, local));
    const until = Date.now() + timeout;
    let resp: Frame | null = null;
    while (!resp) {
      const f = await this.nextRaw(until - Date.now());
      if (f.cmd === CMD.NEG_RESP) resp = f;
    }
    const p = this.version === "3.4" ? ecb(real, resp.payload, false) : resp.payload;
    if (p.length < 48 || !hmac(real, local).equals(p.subarray(16, 48))) throw new Error("wrong local key");
    const remote = p.subarray(0, 16);
    this.socket.write(neg(CMD.NEG_FINISH, hmac(real, remote)));
    const xor = Buffer.from(local.map((b, n) => b ^ remote[n]));
    if (this.version === "3.4") this.key = ecb(real, xor, true, false);
    else {
      const c = crypto.createCipheriv("aes-128-gcm", real, local.subarray(0, 12));
      this.key = Buffer.concat([c.update(xor), c.final()]).subarray(0, 16);
    }
  }

  private async nextRaw(timeout: number): Promise<Frame> {
    const until = Date.now() + timeout;
    while (!this.frames.length) {
      if (this.closed) throw this.closed;
      const left = until - Date.now();
      if (left <= 0) throw new Error("timeout");
      await new Promise<void>((resolve) => {
        const t = setTimeout(() => { this.waiting = null; resolve(); }, left);
        this.waiting = () => { clearTimeout(t); resolve(); };
      });
    }
    return this.frames.shift()!;
  }
}

const f16 = (b: Buffer) => b.length > 0 && b.length % 16 === 0;

function dpsOf(payload: Buffer): Record<string, unknown> | null {
  try {
    const j = JSON.parse(payload.toString("utf8")) as { dps?: Record<string, unknown>; data?: { dps?: Record<string, unknown> } };
    return j.dps ?? j.data?.dps ?? null;
  } catch { return null; }
}

// dps: the device's datapoint numbers, for devices that only answer a query naming them ("device22" below)
export interface TuyaTarget { id: string; ip: string; key: string; version: TuyaVersion; dps?: string[] }

const now = () => Math.floor(Date.now() / 1000);

// Every datapoint the device reports now, by number ({"1": true, "9": 0, …}).
// Some devices (tinytuya calls them device22: often 22-character ids) answer the normal query with "data unvalid"
// and must be asked with CONTROL_NEW naming the datapoints wanted. That answer is encrypted with the device's key, so
// it also proves the key (probe: identifying devices on the network).
export async function tuyaLocalStatus(t: TuyaTarget, timeout = 3000, probe = false): Promise<Record<string, unknown>> {
  const s = await Session.open(t.ip, t.key, t.version, timeout);
  try {
    await s.negotiate(timeout);
    const json = t.version === "3.3" ? { gwId: t.id, devId: t.id, uid: t.id, t: String(now()) } : {};
    s.send(t.version === "3.3" ? CMD.DP_QUERY : CMD.DP_QUERY_NEW, Buffer.from(JSON.stringify(json)));
    const until = Date.now() + timeout;
    let asked22 = false;
    for (;;) {
      const f = await s.next(until - Date.now());
      if (f.payload.includes("data unvalid")) {
        if (probe) return {};
        if (asked22) throw new Error("The device refused the query");
        asked22 = true;
        const dps = Object.fromEntries((t.dps?.length ? t.dps : ["1"]).map(d => [d, null]));
        s.send(CMD.CONTROL_NEW, Buffer.from(JSON.stringify({ devId: t.id, uid: t.id, t: String(now()), dps })));
        continue;
      }
      const dps = dpsOf(f.payload);
      if (dps) return dps;
    }
  } finally { s.close(); }
}

// Sets datapoints by number ({"1": false}); resolves once the device acknowledges
export async function tuyaLocalControl(t: TuyaTarget, dps: Record<string, unknown>, timeout = 3000) {
  const s = await Session.open(t.ip, t.key, t.version, timeout);
  try {
    await s.negotiate(timeout);
    const json = t.version === "3.3"
      ? { devId: t.id, uid: t.id, t: String(now()), dps }
      : { protocol: 5, t: now(), data: { dps } };
    s.send(t.version === "3.3" ? CMD.CONTROL : CMD.CONTROL_NEW, Buffer.from(JSON.stringify(json)));
    await s.next(timeout);
  } finally { s.close(); }
}

// A connection kept open to one device, for its pushes: Tuya devices send a STATUS frame by themselves whenever a
// datapoint changes (a button pressed, a value from the app), as long as the connection stays open. A heartbeat every
// 10 s keeps it open (devices close an idle one after about 30 s); 30 s without any frame counts as a dead connection,
// which is opened again (5 s, doubling up to 5 min). While it is open the device is read and controlled through it:
// most devices accept only one or two connections at a time.
const HEARTBEAT = 10_000;
const SILENT = 30_000;

export class TuyaLive {
  dps: Record<string, unknown> | null = null;
  private session: Session | null = null;
  private stopped = false;
  private wait = 5000;
  private acks: { resolve: () => void; reject: (err: Error) => void }[] = [];

  constructor(readonly target: TuyaTarget, private onDps: (dps: Record<string, unknown>) => void, private onState: (open: boolean) => void) {}

  get open() { return !!this.session && !!this.dps; }

  start() { this.loop(); return this; }

  stop() {
    this.stopped = true;
    this.session?.close();
  }

  private async loop() {
    while (!this.stopped) {
      const t = this.target;
      let s: Session | null = null;
      let beat: ReturnType<typeof setInterval> | undefined;
      try {
        s = await Session.open(t.ip, t.key, t.version, 3000);
        if (this.stopped) { s.close(); return; }
        await s.negotiate(3000);
        if (this.stopped) { s.close(); return; }
        this.session = s;
        const json = t.version === "3.3" ? { gwId: t.id, devId: t.id, uid: t.id, t: String(now()) } : {};
        s.send(t.version === "3.3" ? CMD.DP_QUERY : CMD.DP_QUERY_NEW, Buffer.from(JSON.stringify(json)));
        const session = s;
        beat = setInterval(() => {
          try { session.send(CMD.HEART_BEAT, Buffer.from(JSON.stringify(t.version === "3.3" ? { gwId: t.id, devId: t.id } : {}))); } catch { /* closed */ }
        }, HEARTBEAT);
        let asked22 = false;
        for (;;) {
          const f = await s.next(SILENT);
          if (f.cmd === CMD.CONTROL || f.cmd === CMD.CONTROL_NEW) this.acks.shift()?.resolve();
          if (f.payload.includes("data unvalid") && !asked22) {
            asked22 = true;
            const dps = Object.fromEntries((t.dps?.length ? t.dps : ["1"]).map(d => [d, null]));
            s.send(CMD.CONTROL_NEW, Buffer.from(JSON.stringify({ devId: t.id, uid: t.id, t: String(now()), dps })));
            continue;
          }
          const dps = dpsOf(f.payload);
          if (!dps) continue;
          const first = !this.dps;
          this.dps = { ...this.dps, ...dps };
          this.wait = 5000;
          if (first) this.onState(true);
          this.onDps(this.dps);
        }
      } catch { /* closed, silent or refused: opened again below */ }
      clearInterval(beat);
      s?.close();
      const was = this.open;
      this.session = null;
      this.dps = null;
      for (const ack of this.acks.splice(0)) ack.reject(new Error("the connection closed before the device answered"));
      if (was) this.onState(false);
      if (this.stopped) return;
      await new Promise(r => setTimeout(r, this.wait));
      this.wait = Math.min(this.wait * 2, 5 * 60_000);
    }
  }

  // Sets datapoints through the open connection; resolves on the device's acknowledgement
  control(dps: Record<string, unknown>, timeout = 3000): Promise<void> {
    const s = this.session;
    if (!s) return Promise.reject(new Error("not connected"));
    const t = this.target;
    const json = t.version === "3.3" ? { devId: t.id, uid: t.id, t: String(now()), dps } : { protocol: 5, t: now(), data: { dps } };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.acks = this.acks.filter(a => a !== done); reject(new Error("no acknowledgement")); }, timeout);
      const done = { resolve: () => { clearTimeout(timer); resolve(); }, reject: (err: Error) => { clearTimeout(timer); reject(err); } };
      this.acks.push(done);
      s.send(t.version === "3.3" ? CMD.CONTROL : CMD.CONTROL_NEW, Buffer.from(JSON.stringify(json)));
    });
  }
}

// ── Finding devices on the local network ──

const UDP_KEY = crypto.createHash("md5").update("yGAdlopoPVldABfn").digest();

// A device's broadcast (UDP 6666 plain, 6667 ECB, 7000 GCM): {"ip", "gwId", "version", …}
export function decodeBroadcast(msg: Buffer): { ip: string; gwId: string; version: string } | null {
  try {
    let payload: Buffer;
    const prefix = msg.length >= 4 ? msg.readUInt32BE(0) : 0;
    if (prefix === P55 || prefix === P66) {
      const { frames } = unpackFrames(msg, prefix === P66 ? UDP_KEY : undefined, prefix === P55);
      if (!frames.length) return null;
      payload = frames[0].payload;
      if (prefix === P66 && payload[0] !== 0x7b && payload[4] === 0x7b) payload = payload.subarray(4);
      if (payload[0] !== 0x7b) payload = ecb(UDP_KEY, payload, false);
    } else payload = ecb(UDP_KEY, msg, false);
    const j = JSON.parse(payload.toString("utf8").replace(/\0+$/, ""));
    return typeof j.ip === "string" && typeof j.gwId === "string" ? { ip: j.ip, gwId: j.gwId, version: String(j.version ?? "") } : null;
  } catch { return null; }
}

// Interfaces that are never the devices' network: Docker / VM bridges and tunnels
const VIRTUAL = /^(docker|br-|veth|virbr|vnet|cni|flannel|cali|kube|tun|tap|wg|zt|tailscale|lo)/;

function lanInterfaces() {
  const out: { address: string; broadcast: string }[] = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (VIRTUAL.test(name)) continue;
    for (const a of list ?? []) {
      if (a.family !== "IPv4" || a.internal) continue;
      const ip = a.address.split(".").map(Number), mask = a.netmask.split(".").map(Number);
      out.push({ address: a.address, broadcast: ip.map((o, n) => (o | (~mask[n] & 255)) & 255).join(".") });
    }
  }
  return out;
}

// v3.5 devices announce themselves only when asked: the app's discovery request (6699, REQ_DEVINFO, UDP 7000)
function askForDevices() {
  for (const iface of lanInterfaces()) {
    const s = dgram.createSocket("udp4");
    s.on("error", () => s.close());
    s.bind(0, iface.address, () => {
      try {
        s.setBroadcast(true);
        const msg = packFrame(P66, 0, 0x25, Buffer.from(JSON.stringify({ from: "app", ip: iface.address })), UDP_KEY);
        s.send(msg, 7000, iface.broadcast, () => s.close());
      } catch { s.close(); }
    });
  }
}

// Listens for device broadcasts (they come every few seconds; they reach Tiberius when it shares the devices'
// network, e.g. host networking), asking v3.5 devices every 6 s, as tinytuya's scanner does for 18 s
function listen(ms: number): Promise<Map<string, { ip: string; version: string }>> {
  const found = new Map<string, { ip: string; version: string }>();
  const sockets = [6666, 6667, 7000].map(port => {
    const s = dgram.createSocket({ type: "udp4", reuseAddr: true });
    s.on("message", msg => { const b = decodeBroadcast(msg); if (b) found.set(b.gwId, { ip: b.ip, version: b.version }); });
    s.on("error", () => s.close());
    try { s.bind(port); } catch { /* port taken */ }
    return s;
  });
  askForDevices();
  const ask = setInterval(askForDevices, 6000);
  return new Promise(resolve => setTimeout(() => {
    clearInterval(ask);
    for (const s of sockets) { try { s.close(); } catch { /* closed */ } }
    resolve(found);
  }, ms));
}

const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

// The /24 networks to scan: Tiberius' own private interfaces and the networks of devices known from other
// integrations (Shelly, Broadlink, Reolink addresses)
export function subnetsToScan(knownIps: string[]): string[] {
  const nets = new Set<string>();
  const add = (ip: string) => { if (PRIVATE.test(ip)) nets.add(ip.split(".").slice(0, 3).join(".")); };
  // The networks other devices are known on first, then Tiberius' own (not Docker's or a VPN's)
  for (const ip of knownIps) add(ip);
  for (const a of lanInterfaces()) add(a.address);
  return [...nets].slice(0, 8);
}

function portOpen(ip: string, port: number, timeout: number): Promise<boolean> {
  return new Promise(resolve => {
    const s = net.connect({ host: ip, port });
    const done = (open: boolean) => { s.destroy(); resolve(open); };
    s.setTimeout(timeout, () => done(false));
    s.once("connect", () => done(true));
    s.once("error", () => done(false));
  });
}

// The addresses that answer on a TCP port
export async function openOn(hosts: string[], port: number, timeout = 600): Promise<string[]> {
  const open = await pool(hosts, 128, ip => portOpen(ip, port, timeout));
  return hosts.filter((_, n) => open[n]);
}

async function pool<T, R>(items: T[], size: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const n = next++; out[n] = await fn(items[n]); }
  }));
  return out;
}

// Which device (of those not yet found) answers at this address, and with which protocol version
// (candidates is shared with the other addresses being tried: a device found elsewhere meanwhile is skipped)
async function identify(ip: string, candidates: { id: string; key: string }[]): Promise<{ id: string; version: TuyaVersion } | null> {
  for (const version of TUYA_VERSIONS) {
    for (const c of [...candidates]) {
      if (!candidates.includes(c)) continue;
      try {
        await tuyaLocalStatus({ id: c.id, ip, key: c.key, version }, 1500, true);
        return { id: c.id, version };
      } catch { /* not this one */ }
    }
  }
  return null;
}

// Finds the devices' addresses and protocol versions: broadcasts first, then a scan of TCP 6668 on the local
// networks, trying each remaining device's key on each address that answers
export async function discoverTuya(devices: { id: string; key: string }[], knownIps: string[], report?: (line: string) => void): Promise<Map<string, { ip: string; version: TuyaVersion }>> {
  const result = new Map<string, { ip: string; version: TuyaVersion }>();
  const heard = await listen(18_000);
  for (const d of devices) {
    const h = heard.get(d.id);
    // 3.2 speaks like 3.3
    const version = h?.version === "3.2" ? "3.3" : h?.version;
    if (h && (TUYA_VERSIONS as string[]).includes(version!)) result.set(d.id, { ip: h.ip, version: version as TuyaVersion });
  }
  const left = devices.filter(d => !result.has(d.id));
  if (!left.length) { report?.(`heard ${heard.size} broadcasts; found ${result.size} of ${devices.length}`); return result; }
  const taken = new Set([...result.values()].map(r => r.ip));
  const hosts = subnetsToScan(knownIps).flatMap(net => Array.from({ length: 254 }, (_, n) => `${net}.${n + 1}`)).filter(ip => !taken.has(ip));
  const scan = await scanHosts(hosts, left);
  for (const [id, r] of scan.found) result.set(id, r);
  report?.(`heard ${heard.size} broadcast${heard.size === 1 ? "" : "s"}; scanned ${[...new Set(hosts.map(h => h.split(".").slice(0, 3).join(".") + ".0/24"))].join(", ") || "no network"}; ${scan.open.length} address${scan.open.length === 1 ? "" : "es"} answer on TCP 6668${scan.open.length ? ` (${scan.open.join(", ")})` : ""}; found ${result.size} of ${devices.length}`);
  return result;
}

// The addresses answering on TCP 6668, each matched to a device by trying the remaining devices' keys
export async function scanHosts(hosts: string[], devices: { id: string; key: string }[]) {
  const found = new Map<string, { ip: string; version: TuyaVersion }>();
  const open = (await pool(hosts, 64, async ip => (await portOpen(ip, 6668, 700)) ? ip : null)).filter((ip): ip is string => !!ip);
  const remaining = [...devices];
  await pool(open, 8, async ip => {
    const match = await identify(ip, remaining);
    if (!match) return;
    found.set(match.id, { ip, version: match.version });
    const n = remaining.findIndex(r => r.id === match.id);
    if (n >= 0) remaining.splice(n, 1);
  });
  return { found, open };
}
