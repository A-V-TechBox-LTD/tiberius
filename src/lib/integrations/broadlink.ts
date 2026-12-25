import { shared } from "@/lib/shared";
import crypto from "crypto";
import dgram from "dgram";
import type { BroadlinkConfig } from "./store";
import { tracked } from "./coverage";
import { formatPower, type Device, type DeviceReport, type Reading } from "./types";

// Broadlink local protocol, after python-broadlink (github.com/mjg59/python-broadlink, MIT): UDP to port 80 of the
// device. A hello packet returns its type and MAC; auth (0x65) with the default AES-128-CBC key returns the session
// id and key; commands (0x6a) carry an encrypted payload. Broadlink has no public cloud API for other apps, so
// Tiberius reaches the device on its own network. A device locked in the Broadlink app refuses local control.

const INIT_KEY = Buffer.from("097628343fe99e23765c1513accf8b02", "hex");
const IV = Buffer.from("562e17996d093d28ddb3ba695a2e6f58", "hex");
const PORT = 80;
const RESEND = 1_000;            // UDP loses packets now and then: asked again every second, as python-broadlink does
const TIMEOUT = 10_000;
const TIMEOUT_OFFLINE = 3_000;   // a device already known to be offline doesn't hold up the others that long
const GRACE = 3 * 60_000;        // offline only after this long without an answer (as Home Assistant); until then its last state
const SESSION_AGE = 60 * 60_000; // hello and auth again after this (picks up a new name)

type Family = "sp2" | "sp4" | "sp4b" | "bg" | "rm" | "rm4";

// Device types by family (python-broadlink SUPPORTED_TYPES): the label is the model name shown in the app
const TYPES: Record<Family, Record<number, string>> = {
  sp2: {
    0x2717: "NEO", 0x2719: "SP2", 0x271a: "SP2", 0x2720: "SP mini", 0x2728: "SP2", 0x273e: "SP mini", 0x7530: "SP2",
    0x7539: "SP2-IL", 0x753e: "SP mini 3", 0x7540: "MP2", 0x7544: "SP2-CL", 0x7546: "SP2-UK/BR/IN", 0x7547: "SC1",
    0x7549: "SP mini 3", 0x7918: "SP2", 0x7919: "SP2", 0x791a: "SP2", 0x7d0d: "SP mini 3", 0x2711: "SP2", 0x2716: "NEO PRO",
    0x271d: "Ego", 0x2736: "SP mini+", 0x2733: "SP3", 0x7d00: "SP3-EU", 0x9479: "SP3S-US", 0x947a: "SP3S-EU",
  },
  sp4: {
    0x7568: "SP4L-CN", 0x756b: "SP4M-JP", 0x756c: "SP4M", 0x756f: "MCB1", 0x7579: "SP4L-EU", 0x757b: "SP4L-AU",
    0x7583: "SP mini 3", 0x7587: "SP4L-UK", 0x7d11: "SP mini 3", 0xa4f9: "WS4", 0xa569: "SP4L-UK", 0xa56a: "MCB1",
    0xa56b: "SCB1E", 0xa56c: "SP4L-EU", 0xa576: "SP4L-AU", 0xa589: "SP4L-UK", 0xa5d3: "SP4L-EU", 0xa6f4: "SP4D-US",
  },
  sp4b: {
    0x5115: "SCB1E", 0x51e2: "AHC/U-01", 0x6111: "MCB1", 0x6113: "SCB1E", 0x618b: "SP4L-EU", 0x6489: "SP4L-AU",
    0x648b: "SP4M-US", 0x648c: "SP4L-US", 0x6494: "SCB2",
  },
  rm: {
    0x2737: "RM mini 3", 0x27b7: "RM mini 3", 0x27c2: "RM mini 3", 0x27c7: "RM mini 3", 0x27cc: "RM mini 3", 0x27cd: "RM mini 3",
    0x27d0: "RM mini 3", 0x27d1: "RM mini 3", 0x27d3: "RM mini 3", 0x27dc: "RM mini 3", 0x27de: "RM mini 3", 0x278f: "RM mini",
    0x2712: "RM pro/pro+", 0x272a: "RM pro", 0x273d: "RM pro", 0x277c: "RM home", 0x2783: "RM home", 0x2787: "RM pro",
    0x278b: "RM plus", 0x2797: "RM pro+", 0x279d: "RM pro+", 0x27a1: "RM plus", 0x27a6: "RM plus", 0x27a9: "RM pro+", 0x27c3: "RM pro+",
  },
  rm4: {
    0x5f36: "RM mini 3", 0x6507: "RM mini 3", 0x6508: "RM mini 3",
    0x51da: "RM4 mini", 0x5209: "RM4 TV mate", 0x520c: "RM4 mini", 0x520d: "RM4C mini", 0x5211: "RM4C mate", 0x5212: "RM4 TV mate",
    0x5216: "RM4 mini", 0x521c: "RM4 mini", 0x6070: "RM4C mini", 0x610e: "RM4 mini", 0x610f: "RM4C mini", 0x62bc: "RM4 mini",
    0x62be: "RM4C mini", 0x6364: "RM4S", 0x648d: "RM4 mini", 0x6539: "RM4C mini", 0x653a: "RM4 mini",
    0x520b: "RM4 pro", 0x5213: "RM4 pro", 0x5218: "RM4C pro", 0x6026: "RM4 pro", 0x6184: "RM4C pro", 0x61a2: "RM4 pro",
    0x649b: "RM4 pro", 0x653c: "RM4 pro",
  },
  // BG Electrical outlets: SP4B packets; each socket is its own pwr1, pwr2 (, pwr3)
  bg: { 0x51e3: "BG800/BG900", 0x6480: "EHC31" },
};

function classify(devtype: number): { family: Family; model: string } | null {
  for (const family of Object.keys(TYPES) as Family[]) {
    const model = TYPES[family][devtype];
    if (model) return { family, model };
  }
  return null;
}

const checksum = (buf: Buffer) => buf.reduce((sum, b) => sum + b, 0xbeaf) & 0xffff;

function aes(key: Buffer, data: Buffer, encrypt: boolean) {
  const c = encrypt ? crypto.createCipheriv("aes-128-cbc", key, IV) : crypto.createDecipheriv("aes-128-cbc", key, IV);
  c.setAutoPadding(false);
  return Buffer.concat([c.update(data), c.final()]);
}

class NoAnswer extends Error {}

const intact = (r: Buffer) => r.length >= 0x30 && r.readUInt16LE(0x20) === ((checksum(r) - r[0x20] - r[0x21]) & 0xffff);

// One request, one answer, on a fresh socket; sent again every second until the device answers
function exchangeNow(host: string, packet: Buffer): Promise<Buffer> {
  const timeout = isOffline(host) || missing.has(host) ? TIMEOUT_OFFLINE : TIMEOUT;
  return new Promise((resolve, reject) => {
    const sock = dgram.createSocket("udp4");
    let over = false;
    const done = (err: Error | null, msg?: Buffer) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      clearInterval(again);
      sock.close();
      if (err) reject(err); else resolve(msg!);
    };
    const transmit = () => sock.send(packet, PORT, host, err => { if (err) done(new NoAnswer(`${host} can't be reached: ${err.message}`)); });
    const timer = setTimeout(() => done(new NoAnswer(`No answer from ${host} within ${timeout / 1000} s (is it on a network Tiberius can reach?)`)), timeout);
    const again = setInterval(transmit, RESEND);
    sock.on("message", msg => { if (intact(msg)) done(null, msg); });   // a damaged answer: the next one counts
    sock.on("error", err => done(new NoAnswer(`${host} can't be reached: ${err.message}`)));
    transmit();
  });
}

// One request at a time per device (a read, a control and learning can meet)
const queues = shared("broadlink queues", () => new Map<string, Promise<unknown>>());
function exchange(host: string, packet: Buffer): Promise<Buffer> {
  const run = (queues.get(host) ?? Promise.resolve()).then(() => exchangeNow(host, packet));
  const tail = run.catch(() => {});
  queues.set(host, tail);
  tail.then(() => { if (queues.get(host) === tail) queues.delete(host); });
  return run;
}

interface Session { host: string; devtype: number; mac: Buffer; id: number; key: Buffer; count: number; family: Family; model: string; name: string; at: number }

async function hello(host: string) {
  const p = Buffer.alloc(0x30);
  // Time and the sender's address are informational; the device answers without them
  p.writeUInt16LE(0, 0x1c);
  p[0x26] = 6;
  p.writeUInt16LE(checksum(p), 0x20);
  const r = await exchange(host, p);
  if (r.length < 0x80) throw new Error("Broadlink: unexpected answer to hello");
  const devtype = r[0x34] | (r[0x35] << 8);
  return {
    devtype,
    mac: Buffer.from(r.subarray(0x3a, 0x40)).reverse(),
    name: r.subarray(0x40).toString("utf8").split("\0")[0],
    locked: !!r[0x7f],
  };
}

async function send(s: Session, command: number, payload: Buffer): Promise<Buffer> {
  s.count = ((s.count + 1) | 0x8000) & 0xffff;
  const head = Buffer.alloc(0x38);
  Buffer.from("5aa5aa555aa5aa55", "hex").copy(head, 0);
  head.writeUInt16LE(s.devtype, 0x24);
  head.writeUInt16LE(command, 0x26);
  head.writeUInt16LE(s.count, 0x28);
  Buffer.from(s.mac).reverse().copy(head, 0x2a);
  head.writeUInt32LE(s.id, 0x30);
  head.writeUInt16LE(checksum(payload), 0x34);
  const padded = Buffer.concat([payload, Buffer.alloc((16 - (payload.length % 16)) % 16)]);
  const packet = Buffer.concat([head, aes(s.key, padded, true)]);
  packet.writeUInt16LE(checksum(packet), 0x20);

  const r = await exchange(s.host, packet);
  if (r.length < 0x30) throw new Error("Broadlink: answer too short");
  const error = r.readInt16LE(0x22);
  if (error !== 0) throw Object.assign(new Error(`Broadlink: device error ${error}`), { code: error });
  const body = r.subarray(0x38);
  return body.length ? aes(s.key, body.subarray(0, body.length - (body.length % 16)), false) : Buffer.alloc(0);
}

async function connect(host: string): Promise<Session> {
  const h = await hello(host);
  const kind = classify(h.devtype);
  if (!kind) throw new Error(`Broadlink: device type 0x${h.devtype.toString(16)} isn't supported (smart plugs SP, BG Electrical outlets and remotes RM are)`);
  if (h.locked) throw new Error("Broadlink: the device is locked. Unlock it in the Broadlink app (device settings → Lock device) to allow local control.");
  const s: Session = { host, devtype: h.devtype, mac: h.mac, id: 0, key: INIT_KEY, count: Math.floor(Math.random() * 0xffff), ...kind, name: h.name, at: Date.now() };
  const p = Buffer.alloc(0x50);
  p.fill(0x31, 0x04, 0x14);
  p[0x1e] = 0x01;
  p[0x2d] = 0x01;
  p.write("Test 1", 0x30, "ascii");
  const r = await send(s, 0x65, p);
  s.id = r.readUInt32LE(0);
  s.key = Buffer.from(r.subarray(0x04, 0x14));
  return s;
}

// The session is kept, so a read is one packet instead of three (hello, auth, read)
const sessions = shared("broadlink sessions", () => new Map<string, Promise<Session>>());
function session(host: string): Promise<Session> {
  const had = sessions.get(host);
  if (had) return had;
  const s = connect(host);
  sessions.set(host, s);
  s.catch(() => { if (sessions.get(host) === s) sessions.delete(host); });
  return s;
}

// A job with the device's session. A kept session the device no longer accepts (it restarted, another app signed in) is
// renewed once; a device that doesn't answer at all is not asked twice.
async function withSession<T>(host: string, job: (s: Session) => Promise<T>): Promise<T> {
  const kept = sessions.get(host);
  if (kept && Date.now() - (await kept.then(s => s.at, () => 0)) > SESSION_AGE && sessions.get(host) === kept) sessions.delete(host);
  const reused = sessions.has(host);
  const current = session(host);
  try { return await job(await current); }
  catch (err) {
    if (sessions.get(host) === current) sessions.delete(host);
    if (err instanceof NoAnswer || !reused) throw err;
    return job(await session(host));
  }
}

// ── Plugs ──

// JSON state packets (SP4 / SP4B / BG): magic a5a5 5a5a, flag (1 read, 2 write), 0x0b, JSON length, JSON; then a checksum
function sp4Packet(flag: number, state: Record<string, unknown>, b: boolean) {
  const js = Buffer.from(JSON.stringify(state));
  const o = b ? 2 : 0;                       // SP4B and BG put the total length in front
  const p = Buffer.alloc(12 + o);
  if (b) p.writeUInt16LE(12 + js.length, 0);
  Buffer.from("a5a55a5a", "hex").copy(p, o);
  p[o + 6] = flag;
  p[o + 7] = 0x0b;
  p.writeUInt32LE(js.length, o + 8);
  const out = Buffer.concat([p, js]);
  out.writeUInt16LE(checksum(out.subarray(o)), o + 4);
  return out;
}

async function sp4State(s: Session, flag: number, state: Record<string, unknown>) {
  const b = s.family === "sp4b" || s.family === "bg";
  const r = await send(s, 0x6a, sp4Packet(flag, state, b));
  const at = b ? 0x0a : 0x08;
  const len = r.readUInt32LE(at);
  return JSON.parse(r.subarray(at + 4, at + 4 + len).toString("utf8")) as Record<string, number | undefined>;
}

// BG Electrical: a switch per socket (and per socket's child lock on the EHC31), and the LED brightness
const SOCKET = /^(pwr|childlock)([1-4])$/;
function bgControls(state: Record<string, number | undefined>): Device["controls"] {
  const keys = Object.keys(state).filter(k => SOCKET.test(k)).sort((a, b) => a.slice(-1).localeCompare(b.slice(-1)) || b.localeCompare(a));
  const controls: Device["controls"] = keys.map(k => {
    const [, what, n] = k.match(SOCKET)!;
    return { type: "switch" as const, key: `bg:${k}`, label: what === "pwr" ? `Socket ${n}` : `Child lock ${n}`, on: !!state[k] };
  });
  if (typeof state.idcbrightness === "number") controls.push({ type: "number", key: "bg:idcbrightness", label: "LED brightness", value: state.idcbrightness, min: 0, max: 100, step: 1, unit: "%" });
  return controls;
}

// SP4: everything the plug reports in one answer; what it has decides what is shown (-1: it doesn't have it)
const SP4_SWITCHES: [string, string][] = [["ntlight", "Night light"], ["childlock", "Child lock"]];
const SP4_VALUES: [string, string, string][] = [["current", "Current", "A"], ["volt", "Voltage", "V"], ["power", "Power", "W"], ["totalconsum", "Energy total", "kWh"], ["overload", "Overload limit", "W"]];
function sp4Device(state: Record<string, number | undefined>): Pick<Device, "controls" | "readings" | "power" | "energy" | "report"> {
  const all = tracked(state), x = all.value;
  const has = (v: number | undefined): v is number => typeof v === "number" && v !== -1;
  const controls: Device["controls"] = [{ type: "switch", key: "power", label: "Power", on: !!x.pwr }];
  for (const [field, label] of SP4_SWITCHES) if (has(x[field])) controls.push({ type: "switch", key: `sp4:${field}`, label, on: !!x[field] });
  if (has(x.ntlbrightness)) controls.push({ type: "number", key: "sp4:ntlbrightness", label: "Night light brightness", value: x.ntlbrightness, min: 0, max: 100, step: 1, unit: "%" });
  const readings: Reading[] = SP4_VALUES.flatMap(([field, label, unit]) => has(x[field]) ? [{ key: field, label, value: `${Math.round(x[field]! / 10) / 100} ${unit}`, group: "sensor" as const }] : []);
  return { controls, readings, ...(has(state.power) ? { power: state.power / 1000 } : {}), ...(has(state.totalconsum) ? { energy: state.totalconsum } : {}), report: { more: all.left(), missed: [] } };
}

// Watts now, from the older plugs that measure them (python-broadlink sp2s, sp3s)
const METERED: Record<number, "sp2s" | "sp3s"> = { 0x2711: "sp2s", 0x2716: "sp2s", 0x271d: "sp2s", 0x2736: "sp2s", 0x9479: "sp3s", 0x947a: "sp3s" };
async function meteredPower(s: Session): Promise<number | undefined> {
  const kind = METERED[s.devtype];
  if (!kind) return undefined;
  if (kind === "sp2s") {
    const p = Buffer.alloc(16);
    p[0] = 4;
    return (await send(s, 0x6a, p)).readUIntLE(4, 3) / 1000;
  }
  const r = await send(s, 0x6a, Buffer.from([8, 0, 254, 1, 5, 1, 0, 0, 0, 45]));
  return Number(Buffer.from(r.subarray(5, 8)).reverse().toString("hex")) / 100;   // the digits, written as hex
}

// SP2 / SP3: bit 0 the socket, bit 1 the SP3's night light
const SP3 = new Set([0x2733, 0x7d00, 0x9479, 0x947a]);
async function sp2Bits(s: Session): Promise<number> {
  const p = Buffer.alloc(16);
  p[0] = 1;
  return (await send(s, 0x6a, p))[4];
}

// Temperature (RM pro) and temperature and humidity (RM4 with its sensor cable): the RM mini has none
const NO_SENSOR = /mini|RM home/i;
async function climate(s: Session): Promise<Reading[]> {
  if (s.family === "rm" && NO_SENSOR.test(s.model)) return [];
  const r = await rmCommand(s, s.family === "rm4" ? 0x24 : 0x01);
  const values = s.family === "rm4" ? [r.readInt8(0) + r.readInt8(1) / 100, r[2] + r[3] / 100] : [r.readInt8(0) + r.readInt8(1) / 10];
  if (values.every(v => v === 0)) return [];   // no sensor cable
  return [
    { key: "temperature", label: "Temperature", value: `${Math.round(values[0] * 10) / 10} °C`, group: "sensor" },
    ...(values.length > 1 ? [{ key: "humidity", label: "Humidity", value: `${Math.round(values[1] * 10) / 10} %`, group: "sensor" as const }] : []),
  ];
}

async function setPower(s: Session, on: boolean) {
  if (s.family === "sp4" || s.family === "sp4b") { await sp4State(s, 2, { pwr: on ? 1 : 0 }); return; }
  await setBits(s, 1, on);
}

// The socket and the night light share a byte: the other one is kept as it is
async function setBits(s: Session, bit: 1 | 2, on: boolean) {
  const other = (await sp2Bits(s)) & (3 - bit);
  const p = Buffer.alloc(16);
  p[0] = 2;
  p[4] = other | (on ? bit : 0);
  await send(s, 0x6a, p);
}

// ── Remotes ──

async function rmCommand(s: Session, command: number, data = Buffer.alloc(0)) {
  if (s.family === "rm4") {
    const head = Buffer.alloc(6);
    head.writeUInt16LE(data.length + 4, 0);
    head.writeUInt32LE(command, 2);
    const r = await send(s, 0x6a, Buffer.concat([head, data]));
    return r.subarray(6, r.readUInt16LE(0) + 2);
  }
  const head = Buffer.alloc(4);
  head.writeUInt32LE(command, 0);
  return (await send(s, 0x6a, Buffer.concat([head, data]))).subarray(4);
}

// The buttons learned on one remote, in the order they were learned. Each has an id that is never used again: scenes,
// flows and dashboards keep it, so removing a button can't make them send another one's code. Buttons from before
// v0.1.195 were known by their position, which is their id
export const buttonsOf = (c: BroadlinkConfig, host: string) => c.commands.filter(x => x.host === host).map((x, n) => ({ ...x, id: x.id ?? n }));
export const buttonKey = (id: number) => `cmd:${id}`;
const withIds = (c: BroadlinkConfig) => [...new Set(c.commands.map(x => x.host))].flatMap(host => buttonsOf(c, host));
export const addButton = (c: BroadlinkConfig, host: string, name: string, code: string): BroadlinkConfig => ({ ...c, commands: [...withIds(c), { id: Date.now(), host, name, code }] });
export const removeButton = (c: BroadlinkConfig, host: string, id: number): BroadlinkConfig => ({ ...c, commands: withIds(c).filter(x => !(x.host === host && x.id === id)) });

// Waits up to 25 s for a button press aimed at the remote; the code comes back as base64
export async function learnBroadlinkCode(host: string): Promise<string> {
  const s = await withSession(host, async s => {
    if (s.family === "rm" || s.family === "rm4") await rmCommand(s, 0x03);
    return s;
  });
  if (s.family !== "rm" && s.family !== "rm4") throw new Error("Only Broadlink remotes (RM) can learn codes");
  const until = Date.now() + 25_000;
  while (Date.now() < until) {
    await new Promise(r => setTimeout(r, 1000));
    try {
      const data = await rmCommand(s, 0x04);
      if (data.length) return data.toString("base64");
    } catch { /* nothing captured yet */ }
  }
  throw new Error("No code received. Point the remote at the Broadlink and press the button within 25 seconds.");
}

const remoteButtons = (c: BroadlinkConfig, host: string): Device["controls"] => buttonsOf(c, host).map(b => ({ type: "button", key: buttonKey(b.id), label: b.name }));

const readDevice = (c: BroadlinkConfig, host: string) => withSession(host, async (s): Promise<Device> => {
  const details = [{ label: "Model", value: s.model }, { label: "Address", value: host }, { label: "MAC", value: [...s.mac].map(b => b.toString(16).padStart(2, "0")).join(":") }];
  const base = { id: host, name: s.name || s.model, model: s.model, online: true, ip: host, readings: [], details };
  const missed: DeviceReport["missed"] = [];
  const optional = <T,>(what: string, job: Promise<T>) => job.catch((err: unknown) => { missed.push({ what, why: err instanceof Error ? err.message : String(err) }); return undefined; });
  if (s.family === "rm" || s.family === "rm4") {
    await hello(host);   // that it is there; its buttons have no state to read
    const readings = await optional("Temperature and humidity", climate(s)) ?? [];
    return { ...base, kind: "remote", learn: true, controls: remoteButtons(c, host), readings, report: { more: [], missed } };
  }
  if (s.family === "bg") {
    const all = tracked(await sp4State(s, 1, {}));
    return { ...base, kind: "plug", controls: bgControls(all.value), report: { more: all.left(), missed } };
  }
  if (s.family === "sp4" || s.family === "sp4b") return { ...base, kind: "plug", ...sp4Device(await sp4State(s, 1, {})) };
  const bits = await sp2Bits(s);
  const power = await optional("Power now", meteredPower(s));
  return {
    ...base, kind: "plug", power, readings: power === undefined ? [] : [{ key: "power", label: "Power", value: formatPower(power), group: "sensor" }],
    controls: [{ type: "switch", key: "power", label: "Power", on: !!(bits & 1) }, ...(SP3.has(s.devtype) ? [{ type: "switch" as const, key: "nightlight", label: "Night light", on: !!(bits & 2) }] : [])],
    report: { more: [], missed },
  };
});

// Each device's last answer: shown while it misses a few reads, and its name after that
const seen = shared("broadlink seen", () => new Map<string, { device: Device; at: number }>());
const missing = shared("broadlink missing", () => new Set<string>());   // addresses that have never answered
const isOffline = (host: string) => Date.now() - (seen.get(host)?.at ?? Date.now()) > GRACE;

async function readOrLast(c: BroadlinkConfig, host: string): Promise<Device> {
  try {
    const device = await readDevice(c, host);
    seen.set(host, { device, at: Date.now() });
    missing.delete(host);
    return device;
  } catch (err) {
    const last = seen.get(host);
    if (!last) missing.add(host);
    if (!last || !(err instanceof NoAnswer) || isOffline(host)) throw err;
    return last.device.kind === "remote" ? { ...last.device, controls: remoteButtons(c, host) } : last.device;
  }
}

// Every address at once; one that hasn't answered for a while is listed offline. None answering is a connection error.
export async function listBroadlinkDevices(c: BroadlinkConfig): Promise<Device[]> {
  const results = await Promise.allSettled(c.hosts.map(host => readOrLast(c, host)));
  const failed = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
  if (failed && results.every(r => r.status === "rejected")) throw failed.reason;
  return results.map((r, n): Device => r.status === "fulfilled" ? r.value : {
    id: c.hosts[n], name: seen.get(c.hosts[n])?.device.name ?? c.hosts[n], model: seen.get(c.hosts[n])?.device.model, kind: seen.get(c.hosts[n])?.device.kind ?? "other", online: false, ip: c.hosts[n], controls: [], readings: [],
    details: [{ label: "Address", value: c.hosts[n] }, { label: "Problem", value: r.reason instanceof Error ? r.reason.message : String(r.reason) }],
  }).sort((a, b) => a.name.localeCompare(b.name));
}

export async function broadlinkAction(c: BroadlinkConfig, host: string, key: string, value: unknown) {
  if (!c.hosts.includes(host)) throw new Error("Unsupported action");
  await withSession(host, s => act(c, s, host, key, value));
}

async function act(c: BroadlinkConfig, s: Session, host: string, key: string, value: unknown): Promise<void> {
  const bg = key.match(/^bg:(pwr[1-4]|childlock[1-4]|idcbrightness)$/);
  if (bg && s.family === "bg") {
    const field = bg[1];
    if (field === "idcbrightness" && typeof value === "number") { await sp4State(s, 2, { idcbrightness: Math.round(Math.min(100, Math.max(0, value))) }); return; }
    if (field !== "idcbrightness" && typeof value === "boolean") { await sp4State(s, 2, { [field]: value ? 1 : 0 }); return; }
    throw new Error("Unsupported action");
  }
  const sp4 = key.match(/^sp4:(ntlight|childlock|ntlbrightness)$/);
  if (sp4 && (s.family === "sp4" || s.family === "sp4b")) {
    if (sp4[1] === "ntlbrightness" && typeof value === "number") { await sp4State(s, 2, { ntlbrightness: Math.round(Math.min(100, Math.max(0, value))) }); return; }
    if (sp4[1] !== "ntlbrightness" && typeof value === "boolean") { await sp4State(s, 2, { [sp4[1]]: value ? 1 : 0 }); return; }
    throw new Error("Unsupported action");
  }
  if (key === "nightlight" && typeof value === "boolean" && SP3.has(s.devtype)) return setBits(s, 2, value);
  if (key === "power" && typeof value === "boolean" && s.family !== "rm" && s.family !== "rm4" && s.family !== "bg") return setPower(s, value);
  const cmd = buttonsOf(c, host).find(b => buttonKey(b.id) === key);
  if (!cmd || (s.family !== "rm" && s.family !== "rm4")) throw new Error("Unsupported action");
  await rmCommand(s, 0x02, Buffer.from(cmd.code, "base64"));
}
