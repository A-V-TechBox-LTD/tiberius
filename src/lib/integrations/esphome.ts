import net from "net";
import { describeError } from "@/lib/errors";
import { shared } from "@/lib/shared";
import { satellite } from "@/lib/voice/satellite";
import { voiceReady } from "./elevenlabs";
import { LISTED, MOMENT, STATE_PART, UNUSED, entityId, entityOf, esphomeDevice, type Entity, type State } from "./esphome-entities";
import { Message, Wire, WrongKey, encode, keyOf, type Fields } from "./esphome-wire";
import type { PushEmit } from "./hub";
import { logProblem } from "./log";
import type { EsphomeConfig, EsphomeDevice, Integration } from "./store";
import type { Device } from "./types";

// Devices with ESPHome, each by its address: one connection to each, kept open, over which it tells every change and takes
// what is set. One with a microphone and a wake word is a voice for Tiberius too (lib/voice/satellite.ts)

export const PORT = 6053;
const PING = 15_000, SILENT = 50_000;                    // a device cut from power never says goodbye
const CONNECT = 6_000, SETTLE = 12_000;                  // to be there, and to have said all it has
const AWAY = 10_000;                                     // back within this: it was never offline
const MIC = 1, PLAYS = 2, OVER_API = 4;                  // what its voice part can do, as bits

interface Link {
  key: string; device: EsphomeDevice; socket: net.Socket | null; wire: Wire; closed: boolean;
  ready: boolean; lost: number; problem: string | null; tries: number; heardAt: number;
  info: Message | null; entities: Entity[]; coming: Entity[]; unused: Map<string, number>; states: Map<string, State>;
  wake: { words: { id: string; name: string }[]; active: string[] };
  voice: ReturnType<typeof satellite> | null; voiceProblem: string | null;
  settled: Promise<void>; settle: () => void;            // connected and read, or known not to be there
  timers: Set<NodeJS.Timeout>; retry?: NodeJS.Timeout; soon?: NodeJS.Timeout;
}
const links = shared("esphome links", () => new Map<string, Link>());                  // "integration:device"
const listeners = shared("esphome listeners", () => new Map<number, PushEmit>());
const hearing = shared("esphome hearing", () => ({ ready: false }));                   // ElevenLabs and an AI are there, as of the last read

const flagsOf = (l: Link) => l.info?.num(17) ?? 0;
export function hostOf(text: string): { host: string; port: number } {
  const [host, port] = text.split(":");
  return { host, port: Number(port) || PORT };
}

function reasonOf(err: NodeJS.ErrnoException, host: string): string {
  const { port } = hostOf(host);
  if (err.code === "ECONNREFUSED") return `Nothing answers as ESPHome there (port ${port})`;
  if (err.code === "ENOTFOUND" || err.code === "EAI_AGAIN") return "This address isn't known on the network";
  if (err.code === "EHOSTUNREACH" || err.code === "ENETUNREACH" || err.code === "ETIMEDOUT") return "The device doesn't answer at this address";
  return err.code === "ECONNRESET" || err.code === "EPIPE" ? "The device closed the connection" : describeError(err);
}

function send(l: Link, type: number, body: Fields = {}) {
  if (l.socket && l.wire.ready) l.socket.write(l.wire.pack(type, encode(body)));
}

function every(l: Link, ms: number, job: () => void) { const t = setInterval(job, ms); t.unref(); l.timers.add(t); }
function after(l: Link, ms: number, job: () => void) { const t = setTimeout(() => { l.timers.delete(t); job(); }, ms); t.unref(); l.timers.add(t); return t; }

// ---- The connection ----

function open(l: Link) {
  if (l.closed) return;
  const { host, port } = hostOf(l.device.host), socket = net.connect({ host, port });
  l.socket = socket;
  l.wire = new Wire(l.device.key ? keyOf(l.device.key) : null);
  const began = l.heardAt = Date.now();
  let failure: string | null = null, wrong = false;
  const end = (why: string) => { failure ??= why; socket.destroy(); };
  const slow = after(l, CONNECT, () => { if (socket.connecting) end("The device doesn't answer at this address"); });
  after(l, SETTLE, () => { if (l.socket === socket && !l.ready) end("The device answers, but doesn't say what it has"); });
  socket.setNoDelay(true);
  socket.on("connect", () => {
    clearTimeout(slow);
    socket.write(l.wire.first());
    if (l.wire.ready) greet(l);
    every(l, PING, () => { if (Date.now() - l.heardAt > SILENT) end("The device stopped answering"); else send(l, 7); });
  });
  socket.on("data", data => {
    l.heardAt = Date.now();
    try {
      const before = l.wire.ready, all = l.wire.take(data);
      if (!before && l.wire.ready) greet(l);
      for (const { type, body } of all) take(l, type, new Message(body), end);
    } catch (err) { wrong = err instanceof WrongKey; end(describeError(err)); }
  });
  socket.on("error", (err: NodeJS.ErrnoException) => { failure ??= reasonOf(err, l.device.host); });
  socket.on("close", () => {
    if (l.socket !== socket) return;
    for (const t of l.timers) clearTimeout(t);
    l.timers.clear();
    l.socket = null;
    l.voice?.stop();
    l.voice = null;
    if (l.ready) l.lost = Date.now();
    l.ready = false;
    if (l.closed) return;
    // Closed before a word: what a device without encryption does with an encrypted hello
    const mute = !l.wire.ready && !!l.device.key && !socket.connecting && l.heardAt === began;
    l.problem = mute && (!failure || /closed the connection/.test(failure)) ? "The device closed the connection. If it has no encryption, add it without a key" : failure ?? "The device closed the connection";
    l.settle();
    l.retry = setTimeout(() => open(l), wrong ? 60_000 : Math.min(30_000, 1000 * 2 ** l.tries++));
    l.retry.unref();
    // Said once it is clear that it doesn't come right back
    setTimeout(() => tell(l), l.lost ? Math.max(0, l.lost + AWAY + 100 - Date.now()) : 0).unref();
  });
}

function greet(l: Link) {
  send(l, 1, { 1: "Tiberius", 2: 1, 3: 14 });
  send(l, 3);                                            // older devices wait for a login, also without a password
  send(l, 9);
}

function close(key: string) {
  const l = links.get(key);
  if (!l) return;
  links.delete(key);
  l.closed = true;
  clearTimeout(l.retry);
  clearTimeout(l.soon);
  for (const t of l.timers) clearTimeout(t);
  l.voice?.stop();
  send(l, 5);
  l.socket?.end();
  setTimeout(() => l.socket?.destroy(), 500).unref();
  l.settle();
}

// ---- What it says ----

function take(l: Link, type: number, m: Message, end: (why: string) => void) {
  const listed = LISTED[type];
  if (listed) { l.coming.push(entityOf(listed, m)); return; }
  if (STATE_PART[type]) {
    const id = entityId(type, m.num(STATE_PART[type]), m.num(1));
    l.states.set(id, { message: m, at: Date.now() });
    if (type === 108) after(l, MOMENT + 100, () => tell(l));                           // and "Not pressed" again
    if (l.ready) tell(l);
    return;
  }
  if (UNUSED[type]) { l.unused.set(UNUSED[type], (l.unused.get(UNUSED[type]) ?? 0) + 1); return; }
  switch (type) {
    case 2: if (m.num(1) > 1) end("This device's ESPHome is newer than Tiberius knows"); return;
    case 4: if (m.bool(1)) end("This device has an old ESPHome password. Give it an encryption key instead"); return;
    case 5: send(l, 6); end("The device closed the connection"); return;
    case 7: send(l, 8); return;
    case 10: l.info = m; l.coming = []; l.unused.clear(); send(l, 11); return;
    case 19: {
      l.entities = l.coming;
      send(l, 20);
      if (flagsOf(l) & MIC && flagsOf(l) & OVER_API) { l.voice = voiceOf(l); send(l, 89, { 1: true, 2: 1 }); send(l, 121); }
      l.ready = true;
      l.tries = 0;
      l.problem = null;
      after(l, 500, () => { l.settle(); tell(l); });     // its states come right behind
      return;
    }
    case 36: send(l, 37, { 1: { fixed: Math.floor(Date.now() / 1000) } }); return;
    case 90: if (!l.voice) return; if (m.bool(1)) { send(l, 91, { 1: 0 }); l.voice.start(m.text(5)); } else l.voice.stop(); return;
    case 106: l.voice?.audio(m.bytes(1), m.bool(2)); return;
    case 122: l.wake = { words: m.messages(1).map(w => ({ id: w.text(1), name: w.text(2) })), active: m.texts(2) }; if (l.ready) tell(l); return;
  }
}

function voiceOf(l: Link) {
  const step = (event: number, data: Record<string, string> = {}) => send(l, 92, { 1: event, 2: Object.entries(data).map(([k, v]) => ({ 1: k, 2: v })) });
  return satellite({
    id: l.key, name: l.device.name, step,
    stream: flagsOf(l) & PLAYS ? pcm => send(l, 106, { 1: pcm }) : null,
    // The address this device reached: Tiberius's own on its network
    address: () => { const a = (l.socket?.localAddress ?? "").replace(/^::ffff:/, ""); return `http://${a.includes(":") ? `[${a}]` : a}:${process.env.PORT || 3000}`; },
    told: problem => { l.voiceProblem = problem; tell(l); },
  });
}

// Its state to the hub: at most four times a second
function tell(l: Link) {
  if (l.closed || l.soon) return;
  l.soon = setTimeout(() => {
    l.soon = undefined;
    const id = Number(l.key.split(":")[0]), emit = listeners.get(id);
    if (l.closed || !emit) return;
    emit.devices([deviceOf(l).device]);
    emit.covers(coveredOf(id));
  }, 250);
  l.soon.unref();
}
// One that is away is watched too: it is connected to again by itself, and that is told
const coveredOf = (integrationId: number) => [...links.values()].filter(l => l.key.startsWith(`${integrationId}:`)).map(l => l.device.id);

function deviceOf(l: Link) {
  const i = l.info, online = l.ready || (l.lost > 0 && Date.now() - l.lost < AWAY);
  const hears = !!(flagsOf(l) & MIC), over = !!(flagsOf(l) & OVER_API);
  const built = esphomeDevice({ name: i?.text(13) || i?.text(2) || l.device.name, parts: new Map(i?.messages(20).map(p => [p.num(1), p.text(2)])), voice: hears }, l.entities, l.states);
  const active = l.wake.words.find(w => w.id === l.wake.active[0]);
  if (hears && l.wake.words.length > 1) {
    built.controls.push({ type: "select", key: "wake", label: "Wake word", value: active?.id ?? "", options: l.wake.words.map(w => ({ value: w.id, label: w.name })) });
  }
  const voice = !hears ? "" : !over ? "Its software is too old to talk to Tiberius" : !hearing.ready ? "Needs ElevenLabs, and Anthropic or OpenAI, in Integrations" : l.voiceProblem ? `The last question failed: ${l.voiceProblem}` : active ? `Ready: say “${active.name}”` : "Ready";
  const details = [["Address", l.device.host], ["Maker", i?.text(12)], ["Model", i?.text(6)], ["Software", [i?.text(8), i?.text(9)].filter(Boolean).join(" ")], ["ESPHome", i?.text(4)], ["MAC address", i?.text(3)],
    ["Voice", voice], ["Connection", l.problem && !l.ready ? l.problem : i ? `ESPHome, ${l.device.key ? "encrypted" : "not encrypted"}` : ""]] as const;
  const device: Device = {
    id: l.device.id, name: l.device.name, ...(i?.text(6) ? { model: i.text(6) } : {}), kind: built.kind, online, ip: hostOf(l.device.host).host, via: "local",
    controls: built.controls, readings: built.readings, ...(built.media ? { media: built.media } : {}), ...(built.power !== undefined ? { power: built.power } : {}), ...(built.energy !== undefined ? { energy: built.energy } : {}),
    details: details.flatMap(([label, value]) => value ? [{ label, value }] : []),
    report: { more: built.more, missed: [...l.unused].map(([what, n]) => ({ what: `${what.charAt(0).toUpperCase()}${what.slice(1)}${n > 1 ? ` (${n})` : ""}`, why: "Tiberius has no use for it yet" })) },
  };
  return { device, sends: built.sends };
}

// ---- The integration ----

const same = (a: EsphomeDevice, b: EsphomeDevice) => a.host === b.host && a.key === b.key;

// One connection for each device there is, none for what is gone
function connect(i: Integration, c: EsphomeConfig) {
  const wanted = new Map(c.devices.map(d => [`${i.id}:${d.id}`, d]));
  for (const [key, l] of links) if (key.startsWith(`${i.id}:`) && !(wanted.has(key) && same(wanted.get(key)!, l.device))) close(key);
  for (const [key, device] of wanted) {
    const has = links.get(key);
    if (has) { has.device = device; continue; }
    let settle = () => {};
    const settled = new Promise<void>(done => { settle = done; });
    const l: Link = {
      key, device, socket: null, wire: new Wire(null), closed: false, ready: false, lost: 0, problem: null, tries: 0, heardAt: 0, info: null, entities: [], coming: [], unused: new Map(), states: new Map(),
      wake: { words: [], active: [] }, voice: null, voiceProblem: null, settled, settle, timers: new Set(),
    };
    links.set(key, l);
    open(l);
  }
  return c.devices.map(d => links.get(`${i.id}:${d.id}`)!);
}

export async function listEsphome(i: Integration, c: EsphomeConfig): Promise<Device[]> {
  const mine = connect(i, c);
  hearing.ready = await voiceReady().catch(() => false);
  await Promise.all(mine.map(l => l.settled));
  return mine.map(l => {
    logProblem(`${l.key}:there`, `[integration:esphome] ${l.device.name}`, l.ready ? null : l.problem);
    return deviceOf(l).device;
  });
}

export function watchEsphome(i: Integration, c: EsphomeConfig, emit: PushEmit) {
  listeners.set(i.id, emit);
  connect(i, c);
  emit.covers(coveredOf(i.id));
  return () => { if (listeners.get(i.id) === emit) listeners.delete(i.id); forgetEsphome(i.id); };
}

export function forgetEsphome(id: number) { for (const key of [...links.keys()]) if (key.startsWith(`${id}:`)) close(key); }

// Why a device isn't there now
export const esphomeProblem = (integrationId: number, deviceId: string) => { const l = links.get(`${integrationId}:${deviceId}`); return l && !l.ready ? l.problem ?? "The device doesn't answer" : undefined; };

export async function esphomeAction(i: Integration, c: EsphomeConfig, deviceId: string, key: string, value: unknown) {
  const l = connect(i, c).find(x => x.device.id === deviceId);
  if (!l) throw new Error("This device was removed");
  await l.settled;
  if (!l.ready) throw new Error(l.problem ?? "The device doesn't answer");
  if (key === "wake") {
    if (!l.wake.words.some(w => w.id === value)) throw new Error("Unsupported action");
    l.wake.active = [String(value), ...l.wake.active.slice(1).filter(w => w !== value)];
    send(l, 123, { 1: l.wake.active });
    return tell(l);
  }
  const make = deviceOf(l).sends.get(key);
  if (!make) throw new Error("Unsupported action");
  const { type, body } = make(value);
  send(l, type, body);
}
