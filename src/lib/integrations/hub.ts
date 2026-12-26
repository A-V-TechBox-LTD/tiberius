import { describeError } from "@/lib/errors";
import { forgetReports, keepReports } from "./coverage";
import type { Deviceless, Device, IntegrationDevices, ProviderKey } from "./types";

// The device state hub: one entry per integration with its latest devices. Every read (a page, a Check, a poll) and
// every push from a platform (a WebSocket, a kept-open local connection, MQTT) lands here; what changed goes to the
// listeners: device history, graph samples, the flows engine and the open pages (Server-Sent Events).
//
// Push first: where the platform tells about changes itself (see push.ts) its devices are "covered" and never polled.
// Polling is only for what has no push, at the platform's pace (POLL below): slow in the background (the history and
// flows need the truth even when nobody looks), faster while something is watching (an open page or wall screen, a flow
// that starts on that device).

export interface HubChange {
  integrationId: number;
  result: IntegrationDevices;   // the integration as it is now (every device)
  changed: Device[];            // devices that differ from before (all of them on the first read)
  first: boolean;               // the hub had no devices for it yet
}
export type DeviceProvider = Exclude<ProviderKey, Deviceless>;
export type HubListener = (c: HubChange) => void | Promise<void>;

// What a push source can say. devices: their fresh state (merged in, no read); changed: something changed, the
// integration is read again (debounced); covers: these devices report their changes themselves ("all": every one)
export interface PushEmit {
  devices(list: Device[]): void;
  changed(): void;
  covers(ids: string[] | "all"): void;
}
export type PushStart = (emit: PushEmit) => () => void;

interface Entry {
  id: number;
  provider: DeviceProvider;
  result: IntegrationDevices | null;
  at: number;                                   // last read or push
  readAt: number;                               // last read finished
  sources: Map<string, { stop: () => void; covers: Set<string> | "all" }>;
  timer?: ReturnType<typeof setTimeout>;        // next poll
  pending?: ReturnType<typeof setTimeout>;      // debounced read after a push said "changed"
  pushed: Map<string, number>;                  // device: when it last told its state itself
  asked: Map<string, { value: unknown; until: number }>;   // "device key": set from here, on a device that doesn't tell its state itself
  reading: Promise<void> | null;
  again: boolean;                               // changed while a read ran: read once more after it
}

interface HubState {
  started: boolean;
  entries: Map<number, Entry>;
  listeners: Set<HubListener>;
  watchers: Map<string, Set<number> | "all">;   // who watches what (a page, a wall screen, the flows engine)
  starting: Set<number>;
  numbers: Map<number, number>;                 // the integrations' numbers since one was deleted (lib/numbers.ts)
  removed: Set<number>;                         // deleted: a read still under way is ignored
  read?: (id: number) => Promise<IntegrationDevices | null>;
  sourcesFor?: (id: number) => Promise<{ provider: DeviceProvider; sources: [string, PushStart][] } | null>;
}

const g: HubState = ((globalThis as { __tiberiusHub?: HubState }).__tiberiusHub ??= {
  started: false, entries: new Map(), listeners: new Set(), watchers: new Map(), starting: new Set(), numbers: new Map(), removed: new Set(),
});

// Seconds between reads of what has no push: [background, watched]. Local reads are cheap, so 60 s keeps history and
// flows within a minute and 10 s keeps an open page current. Cloud reads count against the platform's quota or rate
// limit: Tuya's free cloud allows about 26,000 calls a month (every 5 min ≈ 8,600; every 3 min ≈ 14,400), Roborock's
// cloud is asked through MQTT only for vacuums that don't answer locally, and pushes its state changes anyway.
const POLL: Record<DeviceProvider, [number, number]> = {
  shelly: [60, 15],      // Gen1 and cloud-key devices; Gen2+ local and OAuth cloud are pushed (WebSocket)
  tuya: [300, 180],      // only cloud-only devices are left once the local connections are open
  reolink: [60, 10],
  frigate: [60, 10],     // only while its /ws isn't connected
  rtsp: [60, 30],        // only asked whether it is there, and not while its video plays
  esphome: [60, 10],     // every device tells its changes itself, and is connected to again by itself
  roborock: [300, 30],   // the MQTT pushes cover state changes; this fills in consumables and totals
  broadlink: [60, 10],   // no push in the protocol
  spotify: [60, 10],     // /me/player: no push in the Web API; the page moves the position on between reads, so 10 s is enough
  homepod: [300, 60],    // connected HomePods push their changes; this only finds ones that joined or came back
  matter: [300, 60],     // every device tells its changes itself
  mqtt: [60, 10],        // only while the broker is away
  unifi: [60, 10],       // its events tell what changes; reading tells who left, and the internet's rates
  weather: [900, 900],   // the service has new values every 15 minutes
};
// Devices that can be gone without a word (a vacuum without power, a new HomePod nobody told about): read now and then
// even when all of them push
const QUIET = new Set<DeviceProvider>(["roborock", "homepod"]);
// Push what they do, but not what is set on them (a vacuum's volume, child lock, do not disturb), and may answer with the
// old value for a moment. ms: what was asked for stands until a read confirms it, or this long
const UNTOLD: Partial<Record<DeviceProvider, number>> = { roborock: 30_000 };
const HOLD = 8000;
const DEBOUNCE = 400;
const MIN_GAP = 2000;

export function configureHub(read: HubState["read"], sourcesFor: HubState["sourcesFor"]) {
  g.read = read;
  g.sourcesFor = sourcesFor;
}

export function subscribe(fn: HubListener) {
  g.listeners.add(fn);
  return () => { g.listeners.delete(fn); };
}

// The integration's devices as the hub has them (null before its first read)
export const devices = (integrationId: number) => g.entries.get(integrationId)?.result ?? null;
// A device only the cloud knows, while the cloud doesn't answer: its last state, said to be that. That says nothing
// about the device, so it isn't offline
export function lastFromCloud(integrationId: number, deviceId: string, why: string): Device | undefined {
  const d = devices(integrationId)?.devices.find(x => x.id === deviceId);
  if (d?.via !== "cloud") return undefined;
  return { ...d, details: d.details?.map(x => x.label === "Connection" ? { ...x, value: `Cloud: no answer now, this is its last known state (${why})` } : x) };
}
// Every device of every integration, as last read or pushed
export const knownDevices = (): Device[] => [...g.entries.values()].flatMap(e => e.result?.devices ?? []);
export const hubStarted = () => g.started;

// A watcher (open page, wall screen, flows) wants these integrations current: polled at the faster pace
export function watch(key: string, ids: number[] | "all") {
  g.watchers.set(key, ids === "all" ? "all" : new Set(ids));
  for (const e of g.entries.values()) schedule(e);
  return () => {
    if (!g.watchers.delete(key)) return;
    for (const e of g.entries.values()) schedule(e);
  };
}
const watched = (id: number) => [...g.watchers.values()].some(w => w === "all" || w.has(id));

// A cloud answers with the old state for a few seconds after a command: what was asked for stands until then
function withAsked(e: Entry, d: Device): Device {
  if (!e.asked.size) return d;
  return { ...d, controls: d.controls.map(c => {
    const a = e.asked.get(`${d.id} ${c.key}`);
    if (!a || a.until < Date.now()) return c;
    if (UNTOLD[e.provider] && a.value === (c.type === "switch" ? c.on : "value" in c ? c.value : undefined)) { e.asked.delete(`${d.id} ${c.key}`); return c; }
    if (c.type === "switch" && typeof a.value === "boolean") return { ...c, on: a.value };
    if (c.type === "select" && typeof a.value === "string") return { ...c, value: a.value };
    if (c.type === "number" && typeof a.value === "number") return { ...c, value: a.value };
    return c;
  }) };
}

const withNumber = (r: IntegrationDevices): IntegrationDevices => ({ ...r, integration: { ...r.integration, number: g.numbers.get(r.integration.id) ?? r.integration.number } });

// Every read lands here: what changed goes to the listeners. since: when the read began; a device that told its state
// itself after that is newer than the read. Returns the integration as it is now, which is what a page should show
export function publish(result: IntegrationDevices, since: number): IntegrationDevices {
  const id = result.integration.id;
  if (g.removed.has(id)) return result;
  result = withNumber(result);   // the read may have begun before another integration was deleted
  const e = g.entries.get(id);
  // A read that failed (the cloud didn't answer) says nothing about the devices: they keep their last state
  const kept = e?.result?.devices;
  if (result.error && kept?.length) result = { ...result, devices: kept };
  else if (e && kept) {
    const was = new Map(kept.map(d => [d.id, d]));
    result = { ...result, devices: result.devices.map(d => (e.pushed.get(d.id) ?? 0) > since ? was.get(d.id) ?? d : withAsked(e, d)) };
  }
  if (!e) {
    if (g.started && !g.starting.has(id)) start(id).catch(() => {});   // read before the hub knew it (just added)
    emitChange(id, null, result);
    return result;
  }
  const before = e.result;
  e.result = result;
  e.at = Date.now();
  emitChange(id, before, result);
  schedule(e);
  return result;
}

function emitChange(id: number, before: IntegrationDevices | null, result: IntegrationDevices) {
  const old = new Map((before?.devices ?? []).map(d => [d.id, JSON.stringify(d)]));
  const changed = result.devices.filter(d => old.get(d.id) !== JSON.stringify(d));
  const statusChanged = !!before && JSON.stringify(before.integration) !== JSON.stringify(result.integration);
  if (before && !changed.length && !statusChanged) return;
  for (const fn of g.listeners) {
    Promise.resolve().then(() => fn({ integrationId: id, result, changed, first: !before })).catch(err => console.error(`[hub] listener: ${describeError(err)}`));
  }
}

// Fresh devices from a push, merged into the integration's list
function pushDevices(e: Entry, list: Device[]) {
  if (!e.result || !list.length) return;
  const fresh = new Map(keepReports(e.id, list).map(d => [d.id, d]));
  const before = e.result;
  const devicesNow = before.devices.map(d => fresh.get(d.id) ?? d);
  e.result = { ...before, devices: devicesNow };
  e.at = Date.now();
  for (const d of list) e.pushed.set(d.id, e.at);
  emitChange(e.id, before, e.result);
}

// Read the integration again now (a push said something changed, a control was sent); one read at a time
export function refresh(integrationId: number, delay = DEBOUNCE) {
  const e = g.entries.get(integrationId);
  if (!e || e.pending) return;   // a read is already coming: it sees this change too
  // A platform pushing many changes a second (Frigate while something moves) is read at most every 2 s
  e.pending = setTimeout(() => read(e), Math.max(delay, e.readAt + MIN_GAP - Date.now()));
}

async function read(e: Entry) {
  if (g.entries.get(e.id) !== e) return;
  clearTimeout(e.pending);
  e.pending = undefined;
  clearTimeout(e.timer);
  e.timer = undefined;
  if (e.reading) { e.again = true; return; }
  e.reading = (async () => {
    try {
      await g.read?.(e.id);                     // it hands what it read to publish()
    } catch (err) {
      console.error(`[hub] integration ${e.id}: ${describeError(err)}`);
    }
  })();
  await e.reading;
  e.reading = null;
  if (g.entries.get(e.id) !== e) return;   // started again meanwhile: the new one goes on, with its own polling
  e.readAt = Date.now();
  if (e.again) { e.again = false; refresh(e.id); }
  else schedule(e);
}

// A control was sent: a device that pushes tells its new state itself; any other is read again at once, and through a
// cloud (or where it is UNTOLD) again later, as it takes a while to know
export function controlled(integrationId: number, deviceId: string, key: string, value: unknown) {
  const e = g.entries.get(integrationId);
  const untold = e && UNTOLD[e.provider];
  if (!e || (coveredBy(e, deviceId) && !untold)) return;
  refresh(integrationId, 0);
  if (e.result?.devices.find(d => d.id === deviceId)?.via === "local" && !untold) return;
  for (const [k, a] of e.asked) if (a.until < Date.now()) e.asked.delete(k);
  if (value !== undefined) e.asked.set(`${deviceId} ${key}`, { value, until: Date.now() + (untold ?? HOLD) });
  for (const ms of [3000, 10_000, ...(untold ? [untold + 1000] : [])]) setTimeout(() => { if (g.entries.get(integrationId) === e) refresh(integrationId, 0); }, ms).unref();
}
const coveredBy = (e: Entry, id: string) => [...e.sources.values()].some(s => s.covers === "all" || s.covers.has(id));

// The next poll, if anything isn't covered by a push
function schedule(e: Entry) {
  clearTimeout(e.timer);
  e.timer = undefined;
  if (g.entries.get(e.id) !== e || e.reading) return;
  const ids = e.result?.devices.map(d => d.id) ?? [];
  const needsPoll = !e.result || e.result.error !== undefined || ids.some(id => !coveredBy(e, id));
  if (!needsPoll && !QUIET.has(e.provider)) return;
  const [slow, fast] = POLL[e.provider];
  const every = (needsPoll && watched(e.id) ? fast : slow) * 1000;
  const wait = Math.max(1000, e.at + every - Date.now());
  e.timer = setTimeout(() => read(e), wait);
}

// Starts (or restarts) the hub for one integration: its push sources, then a first read
export async function start(integrationId: number) {
  stop(integrationId);
  g.starting.add(integrationId);
  const info = await g.sourcesFor?.(integrationId).finally(() => g.starting.delete(integrationId));
  stop(integrationId);   // started twice at once: the later one wins, the earlier one's connections are closed
  if (!info) return;
  const e: Entry = { id: integrationId, provider: info.provider, result: null, at: 0, readAt: 0, sources: new Map(), pushed: new Map(), asked: new Map(), reading: null, again: false };
  g.entries.set(integrationId, e);
  for (const [name, startSource] of info.sources) {
    const slot = { stop: () => {}, covers: new Set<string>() as Set<string> | "all" };
    e.sources.set(name, slot);
    const emit: PushEmit = {
      devices: list => { if (g.entries.get(integrationId) === e) pushDevices(e, list); },
      changed: () => { if (g.entries.get(integrationId) === e) refresh(integrationId); },
      covers: ids => {
        if (g.entries.get(integrationId) !== e) return;
        slot.covers = ids === "all" ? "all" : new Set(ids);
        schedule(e);
      },
    };
    try { slot.stop = startSource(emit); }
    catch (err) { console.error(`[hub] integration ${integrationId} ${name}: ${describeError(err)}`); }
  }
  refresh(integrationId, 0);
}

export function stop(integrationId: number) {
  const e = g.entries.get(integrationId);
  if (!e) return;
  g.entries.delete(integrationId);
  clearTimeout(e.timer);
  clearTimeout(e.pending);
  for (const s of e.sources.values()) { try { s.stop(); } catch { /* already closed */ } }
}

// Added, edited (new address, new sign-in) or removed: its connections start again from the saved settings
export function restart(integrationId: number) {
  if (!g.started) return;
  start(integrationId).catch(err => console.error(`[hub] integration ${integrationId}: ${describeError(err)}`));
}

// Deleted: closed, and nothing more is taken from it
export function forget(integrationId: number) {
  g.removed.add(integrationId);
  forgetReports(integrationId);
  stop(integrationId);
}

// After a deletion the integrations that came later have other numbers in their addresses: open pages get them at once
export function renumber(all: { id: number; number: number }[]) {
  g.numbers = new Map(all.map(i => [i.id, i.number]));
  for (const e of g.entries.values()) {
    const before = e.result;
    if (before) emitChange(e.id, before, e.result = withNumber(before));
  }
}

export async function startHub(ids: number[]) {
  if (g.started) return;
  g.started = true;
  await Promise.all(ids.map(id => start(id).catch(err => console.error(`[hub] integration ${id}: ${describeError(err)}`))));
  console.log(`[hub] started: ${ids.length} integration${ids.length === 1 ? "" : "s"}`);
}

export function stopHub() {
  for (const id of [...g.entries.keys()]) stop(id);
}
