// Runs the flows: started once from instrumentation. "A device changes" cards listen to the device hub, which hands over
// each change as the platform pushes it (or as its polling sees it; integrations a flow watches are polled at the
// faster pace). Times, sun and intervals run on a minute tick.
import { describeError } from "@/lib/errors";
import { calendarDateIn, clockIn } from "@/lib/datetime";
import { getDateTimePrefs } from "@/lib/datetime-server";
import { getIntegration } from "@/lib/integrations/store";
import { loadDevices } from "@/lib/integrations";
import { devices as hubDevices, subscribe, watch } from "@/lib/integrations/hub";
import { onMqttMessage, sendMqtt, topicMatches, wantMqttTopics } from "@/lib/integrations/mqtt";
import { controlDevice } from "@/lib/integrations/control";
import { powerSwitchesOf } from "@/lib/integrations/state";
import type { Device } from "@/lib/integrations/types";
import { getScene, runScene } from "./scenes";
import { listAreas } from "@/lib/location/areas";
import { isIn, onMoved } from "@/lib/location/people";
import { notifyFlow } from "@/lib/notifications/push";
import { isDue } from "./due";
import { homeSun } from "@/lib/integrations/weather";
import { getFlow, listFlows, recordRun, setFlowEnabled } from "./flows";
import { CARD_TYPES, compare, deviceValues, numberOf, valueText, type DeviceValue, type FlowCard, type FlowRun, type FlowSummary } from "./flow-types";

const MAX_STEPS = 500;
const MAX_DEPTH = 5;   // flows starting flows
// A flow whose own action (or another flow's) starts it again: a few times is fine, more than this in a minute is a loop
const ECHO = 10_000, ECHOES = 20;

interface EngineState {
  started: boolean;
  flows: FlowSummary[];                                  // enabled ones
  seen: Map<string, Map<string, DeviceValue>>;           // "integrationId:deviceId" → its values as last seen
  unwatch: () => void;                                   // the hub's faster pace for the integrations flows watch
  minute?: number;                                       // the last one the tick handled
  ticking: boolean;
  touched: Map<string, number>;                          // what flows last acted on (a device, an MQTT topic), and when
  echoes: Map<number, { at: number[]; told: boolean }>;  // by flow: when it was started by such an action
}
// Shared by every server chunk (instrumentation, route handlers): one engine per process
const g: EngineState = ((globalThis as { __tiberiusFlows?: EngineState }).__tiberiusFlows ??= {
  started: false, flows: [], seen: new Map(), unwatch: () => {}, ticking: false, touched: new Map(), echoes: new Map(),
});

const splitRef = (ref: string) => { const i = ref.indexOf(":"); return { integrationId: Number(ref.slice(0, i)), deviceId: ref.slice(i + 1) }; };
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export async function reloadFlows() {
  g.flows = (await listFlows()).filter(f => f.enabled);
  // The messages the flows wait for
  const topics = new Map<number, Set<string>>();
  for (const f of g.flows) for (const c of f.graph.cards) if (c.type === "mqtt_message") topics.set(c.params.broker as number, (topics.get(c.params.broker as number) ?? new Set()).add(String(c.params.topic)));
  wantMqttTopics(topics);
  // Devices no longer watched are forgotten; a new watch starts from the device as the hub has it now
  const refs = watchedRefs();
  for (const ref of g.seen.keys()) if (!refs.has(ref)) g.seen.delete(ref);
  for (const ref of refs) {
    if (g.seen.has(ref)) continue;
    const { integrationId, deviceId } = splitRef(ref);
    const d = hubDevices(integrationId)?.devices.find(x => x.id === deviceId);
    if (d) g.seen.set(ref, new Map(deviceValues(d).map(v => [v.key, v])));
  }
  g.unwatch();
  g.unwatch = refs.size ? watch("flows", [...new Set([...refs].map(r => splitRef(r).integrationId))]) : () => {};
}

// The same, tried again until it works: with the database away for a moment the flows would stay as they were, or all off
export async function reloadFlowsSurely(): Promise<void> {
  await reloadFlows().catch(err => {
    console.error(`[flows] not loaded, tried again in 10 s: ${describeError(err)}`);
    setTimeout(reloadFlowsSurely, 10_000);
  });
}

export function startFlows() {
  if (g.started) return;
  g.started = true;
  reloadFlowsSurely();
  subscribe(c => {
    for (const d of c.changed) {
      const ref = `${c.integrationId}:${d.id}`;
      if (g.seen.has(ref) || watchedRefs().has(ref)) noticed(ref, d);
    }
  });
  onMoved(m => {
    for (const f of g.flows) for (const c of f.graph.cards) {
      if (c.type === "person_moves" && c.params.zone === m.zone && c.params.event === m.event && (!c.params.person || c.params.person === m.userId)) start(f, [c.id], `${m.name} ${m.event === "arrives" ? "arrived at" : "left"} ${m.zoneName}`);
    }
  });
  onMqttMessage(m => {
    for (const f of g.flows) for (const c of f.graph.cards) {
      if (c.type === "mqtt_message" && c.params.broker === m.integrationId && topicMatches(String(c.params.topic), m.topic) && (!c.params.payload || c.params.payload === m.payload)) start(f, [c.id], `Message on ${m.topic}: ${m.payload.slice(0, 80)}`, 0, topicKey(m.integrationId, m.topic));
    }
  });
  // The minute tick, a second after each minute starts; without the database again every 10 s, until it caught up
  const tick = async () => {
    let done = true;
    try { await minuteTick(); } catch (err) { done = false; console.error(`[flows] minute tick: ${describeError(err)}`); }
    const next = 61_000 - (Date.now() % 60_000);
    setTimeout(tick, done ? next : Math.min(next, 10_000));
  };
  setTimeout(tick, 61_000 - (Date.now() % 60_000));
  console.log("[flows] started");
}

// ── Devices ──────────────────────────────────────────────────────────────────

function watchedRefs() {
  const refs = new Set<string>();
  for (const f of g.flows) for (const c of f.graph.cards) if (c.type === "device_changes") refs.add(String(c.params.device));
  return refs;
}

// A device as it is now: as the hub has it (kept current by pushes and polling), else read (once per integration per run)
async function deviceNow(ref: string, cache: Map<number, Promise<Device[] | null>>): Promise<Device | null> {
  const { integrationId, deviceId } = splitRef(ref);
  const held = hubDevices(integrationId);
  if (held && !held.error) return held.devices.find(d => d.id === deviceId) ?? null;
  if (!cache.has(integrationId)) {
    cache.set(integrationId, getIntegration(integrationId).then(async i => {
      const r = i ? await loadDevices(i) : null;
      return r && !r.error ? r.devices : null;
    }));
  }
  return (await cache.get(integrationId))?.find(d => d.id === deviceId) ?? null;
}

// Compares a device with how it was last seen and starts the flows whose card matches the change
function noticed(ref: string, d: Device) {
  const now = new Map(deviceValues(d).map(v => [v.key, v]));
  const before = g.seen.get(ref);
  // An offline device can come without its values: the last ones are kept, so a change while it was away still counts
  g.seen.set(ref, new Map([...(before ?? []), ...now]));
  if (!before) return;   // the first look only learns the device
  for (const f of g.flows) {
    for (const c of f.graph.cards) {
      if (c.type !== "device_changes" || c.params.device !== ref) continue;
      const key = String(c.params.key), was = before.get(key), is = now.get(key);
      if (!was || !is) continue;
      const wanted = String(c.params.value ?? "");
      const op = c.params.op as string;
      let fired = false;
      if (op === "changes") fired = JSON.stringify(was.value) !== JSON.stringify(is.value);
      else if (op === "becomes") fired = compare(is, "is", wanted) && !compare(was, "is", wanted);
      else if (op === "above" || op === "below") fired = compare(is, op, wanted) && !compare(was, op, wanted) && numberOf(was.value) !== null;
      if (fired) start(f, [c.id], `${d.name}: ${is.label} ${op === "changes" ? "changed to" : op === "becomes" ? "became" : `went ${op}`} ${op === "above" || op === "below" ? wanted : valueText(is, is.value)}`, 0, ref);
    }
  }
}

// ── Time ─────────────────────────────────────────────────────────────────────

// The minutes since the last tick, once each: a late tick catches up, a clock set back a little doesn't repeat one
async function minuteTick() {
  if (g.ticking) return;
  g.ticking = true;
  try { await catchUp(); } finally { g.ticking = false; }
}
async function catchUp() {
  const minute = Math.floor(Date.now() / 60_000), last = g.minute ?? minute - 1;
  if (minute <= last && last - minute < 5) return;
  if (!g.flows.length) { g.minute = minute; return; }
  const { timezone } = await getDateTimePrefs();
  const sun = g.flows.some(f => f.graph.cards.some(c => c.type === "sun")) ? await homeSun() : null;
  g.minute = minute;   // only now: had the database failed above, the next tick catches these up
  for (let m = minute - last > 5 || minute < last ? minute : last + 1; m <= minute; m++) {
    for (const f of g.flows) for (const c of f.graph.cards) {
      if (isDue(c, m, timezone, sun)) start(f, [c.id], c.type === "time" ? "The time" : c.type === "interval" ? `Every ${c.params.minutes} minutes` : c.params.event === "sunrise" ? "Sunrise" : "Sunset");
    }
  }
}

// ── Running a flow ───────────────────────────────────────────────────────────

interface Run { flow: FlowSummary; by: string; depth: number; test: boolean; turnedOff: boolean; device: DeviceGet }   // turnedOff: by itself, so it goes on
class Stopped extends Error {}

const topicKey = (broker: number, topic: string) => `mqtt:${broker}:${topic}`;
const touch = (key: string) => { g.touched.set(key, Date.now()); };

// Whether this start is one too many of those the flows cause themselves (a flow that waits for a message and sends it,
// or two that switch each other's device). It can start again once it has been quiet for a minute
function loops(f: FlowSummary, key: string, trigger: string): boolean {
  const now = Date.now();
  if (now - (g.touched.get(key) ?? 0) > ECHO) return false;
  const e = g.echoes.get(f.id) ?? { at: [], told: false };
  g.echoes.set(f.id, e);
  e.at = e.at.filter(t => now - t < 60_000);
  if (!e.at.length) e.told = false;
  if (e.at.length < ECHOES) { e.at.push(now); return false; }
  if (!e.told) {
    e.told = true;
    console.error(`[flows] ${f.name}: stopped, its own actions keep starting it`);
    recordRun(f.id, trigger, "stopped", `Stopped: what flows do keeps starting this flow (${ECHOES} times in a minute). Change what starts it, or what it does`, new Date()).catch(() => {});
  }
  return true;
}

// about: the device or topic that started it, if one did
function start(f: FlowSummary, from: string[], trigger: string, depth = 0, about?: string) {
  if (about && loops(f, about, trigger)) return;
  runFlow(f, from, trigger, { depth }).catch(err => console.error(`[flows] ${f.name}: ${describeError(err)}`));
}

// Follows the wires from the starting cards (a card several of them lead to runs once): And cards choose Yes or No, Then
// cards act and pass on when done, also when one failed. Every step is written to the run's log
export async function runFlow(f: FlowSummary, from: string[], trigger: string, { depth = 0, test = false } = {}): Promise<{ result: FlowRun["result"]; detail: string }> {
  const startedAt = new Date();
  const cards = new Map(f.graph.cards.map(c => [c.id, c]));
  const log: string[] = [];
  const devices = new Map<number, Promise<Device[] | null>>();
  let steps = 0, acted = 0, failed = 0;
  const run: Run = {
    flow: f, by: `Flow: ${f.name}`, depth, test, turnedOff: false,
    device: async ref => {
      const d = await deviceNow(String(ref), devices);
      if (!d) throw new Error("The device wasn't found (its integration didn't answer, or it was removed)");
      return d;
    },
  };

  async function follow(ids: string[], branch?: "yes" | "no") {
    const next = new Set(f.graph.wires.filter(w => ids.includes(w.from) && w.branch === branch).map(w => cards.get(w.to)).filter((c): c is FlowCard => !!c));
    await Promise.all([...next].map(visit));
  }
  async function visit(c: FlowCard) {
    if (++steps > MAX_STEPS) { if (steps === MAX_STEPS + 1) log.push("Stopped: too many steps (a loop?)"); return; }
    const label = CARD_TYPES[c.type].label;
    if (CARD_TYPES[c.type].kind === "and") {
      let ok = false;
      try {
        ok = await check(c, run.device);
        log.push(`${label}: ${ok ? "Yes" : "No"}`);
      } catch (err) { log.push(`${label}: ${describeError(err)} → No`); }
      await follow([c.id], ok ? "yes" : "no");
      return;
    }
    try {
      const what = await act(c, run);
      acted++;
      log.push(what);
    } catch (err) {
      if (err instanceof Stopped) { log.push(err.message); return; }
      failed++;
      log.push(`${label}: failed: ${describeError(err)}`);
    }
    await follow([c.id]);
  }

  await follow(from);
  const result: FlowRun["result"] = failed ? "failed" : acted ? "ok" : "stopped";
  const detail = log.join("\n") || "Nothing is joined to the card that started it";
  await recordRun(f.id, trigger, result, detail, startedAt).catch(err => console.error(`[flows] ${f.name}: run not saved: ${describeError(err)}`));
  return { result, detail };
}

type DeviceGet = (ref: unknown) => Promise<Device>;

async function check(c: FlowCard, device: DeviceGet): Promise<boolean> {
  const p = c.params as Record<string, unknown>;
  switch (c.type) {
    case "device_is": {
      const d = await device(p.device);
      const v = deviceValues(d).find(x => x.key === p.key);
      if (!v) throw new Error(`${d.name} has no ${String(p.key)}`);
      return compare(v, p.op as "is", String(p.value));
    }
    case "time_between": {
      const { timezone } = await getDateTimePrefs();
      const m = clockIn(new Date(), timezone).minutes, from = p.from as number, to = p.to as number;
      if (from === to) return true;   // the whole day
      return from < to ? m >= from && m < to : m >= from || m < to;
    }
    case "days": {
      const { timezone } = await getDateTimePrefs();
      const list = p.days as number[];
      return !list.length || list.includes(clockIn(new Date(), timezone).weekday);
    }
    case "sun_is": {
      const sun = await homeSun();
      if (!sun) throw new Error("Set Home in Location → Zones first");
      const { timezone } = await getDateTimePrefs();
      const now = new Date();
      const s = sun(calendarDateIn(now, timezone));
      const up = typeof s === "object" ? now >= s.sunrise && now < s.sunset : s === "day";
      return p.is === "up" ? up : !up;
    }
    case "person_is": return await isIn(p.person as number, p.zone as number) === (p.is === "in");
    default: return false;
  }
}

async function act(c: FlowCard, run: Run): Promise<string> {
  const { flow: f, by, device, depth } = run;
  const p = c.params as Record<string, unknown>;
  switch (c.type) {
    case "device_set": {
      const d = await device(p.device);
      const { integrationId } = splitRef(String(p.device));
      const i = await getIntegration(integrationId);
      // Toggle needs the state of now: through the cloud it can be minutes old
      const now = p.value === "toggle" && i && d.via === "cloud" ? (await loadDevices(i)).devices.find(x => x.id === d.id) ?? d : d;
      const control = now.controls.find(x => x.key === p.key);
      if (!i || !control) throw new Error(`${d.name} has no ${String(p.key)}`);
      if (!d.online) throw new Error(`${d.name} is offline`);
      let value: boolean | number | string | undefined, valueLabel: string | undefined;
      if (control.type === "switch") value = p.value === "toggle" ? !control.on : p.value === true || p.value === "on";
      else if (control.type === "number") {
        const n = numberOf(p.value);
        if (n === null) throw new Error("No number set");
        const scale = control.scale ?? 0;
        value = Math.round(n * 10 ** scale);
        if (value < control.min || value > control.max) throw new Error(`${d.name}: ${control.label} takes ${control.min / 10 ** scale} to ${control.max / 10 ** scale}, not ${n}`);
        valueLabel = `${value / 10 ** scale}${control.unit ? ` ${control.unit}` : ""}`;
      } else if (control.type === "select") {
        value = String(p.value);
        valueLabel = control.options.find(o => o.value === value)?.label;
      }
      touch(String(p.device));
      await controlDevice(i, { deviceId: d.id, deviceName: d.name, key: control.key, label: control.label, value, valueLabel }, by);
      return `${d.name}: ${control.label}${value === undefined ? " pressed" : ` → ${valueLabel ?? (typeof value === "boolean" ? (value ? "on" : "off") : value)}`}`;
    }
    case "area_power": {
      const area = (await listAreas()).find(a => a.id === p.area);
      if (!area) throw new Error("The area was removed");
      const kinds = p.what === "lights" ? ["light"] : p.what === "switches" ? ["switch", "plug"] : ["light", "switch", "plug"];
      let changed = 0;
      const errors: string[] = [], away: string[] = [];
      await Promise.all(area.devices.map(async ref => {
        const { integrationId, deviceId } = splitRef(ref);
        const d = await device(ref).catch(() => null), known = d ?? hubDevices(integrationId)?.devices.find(x => x.id === deviceId);
        if (!known || !kinds.includes(known.kind)) return;
        if (!d?.online) { away.push(known.name); return; }
        const i = await getIntegration(integrationId);
        if (!i) return;
        touch(ref);
        // Every switch is told, also one that seems right already: what is known of it can be minutes old
        for (const s of powerSwitchesOf(d)) {
          try { await controlDevice(i, { deviceId: d.id, deviceName: d.name, key: s.key, label: s.label, value: p.on as boolean }, by); if (s.on !== p.on) changed++; }
          catch (err) { errors.push(`${d.name}: ${describeError(err)}`); }
        }
      }));
      const missed = away.length ? `; not reached: ${away.join(", ")}` : "";
      if (errors.length) throw new Error(errors.join("; ") + missed);
      return `${area.name}: ${changed} turned ${p.on ? "on" : "off"}${missed}`;
    }
    case "scene": {
      const scene = await getScene(p.scene as number);
      if (!scene) throw new Error("The scene was removed");
      for (const a of scene.actions) touch(`${a.integrationId}:${a.deviceId}`);
      const failed = await runScene(scene, by);
      if (failed.length) throw new Error(`${scene.name}: ${failed.join("; ")}`);
      return `Scene ${scene.name} set`;
    }
    case "delay":
      await sleep((p.seconds as number) * 1000);
      // Turned off or removed meanwhile: it stops here. A Test of a flow that is off goes on, and so does one that turned
      // itself off (to turn itself on again after the wait)
      if (!run.test && !run.turnedOff) {
        const now = await getFlow(f.id);
        if (!now?.enabled) throw new Stopped(`Stopped during a Wait: the flow was ${now ? "turned off" : "removed"}`);
      }
      return `Waited ${p.seconds} s`;
    case "flow_enable": {
      const id = (p.flow as number) || f.id;
      const target = await getFlow(id);
      if (!target) throw new Error("The flow was removed");
      await setFlowEnabled(id, p.enabled as boolean);
      if (id === f.id) run.turnedOff = !p.enabled;
      await reloadFlows();
      return `Flow ${target.name} turned ${p.enabled ? "on" : "off"}`;
    }
    case "flow_run": {
      if (depth >= MAX_DEPTH) throw new Error("Too many flows starting each other");
      const target = await getFlow(p.flow as number);
      if (!target) throw new Error("The flow was removed");
      if (!target.enabled) throw new Error(`Flow ${target.name} is off`);
      const starts = target.graph.cards.filter(x => x.type === "manual").map(x => x.id);
      if (!starts.length) throw new Error(`Flow ${target.name} has no "This flow is started" card`);
      start(target, starts, `Started by flow ${f.name}`, depth + 1);
      return `Flow ${target.name} started`;
    }
    case "mqtt_send": {
      const i = await getIntegration(p.broker as number);
      if (!i) throw new Error("The MQTT integration was removed");
      touch(topicKey(i.id, String(p.topic)));
      await sendMqtt(i, String(p.topic), String(p.payload ?? ""), p.retain === true);
      return `Message sent to ${p.topic}`;
    }
    case "notify": {
      const sent = await notifyFlow(String(p.title ?? ""), String(p.message));
      return `Notification sent to ${sent} device${sent === 1 ? "" : "s"}`;
    }
    default: throw new Error("Not an action");
  }
}

// Test: from its "This flow is started" cards, or from every When card when none of those leads anywhere
export async function testFlow(flowId: number, trigger: string) {
  const f = await getFlow(flowId);
  if (!f) return null;
  const when = f.graph.cards.filter(c => CARD_TYPES[c.type].kind === "when");
  if (!when.length) return { result: "stopped" as const, detail: "The flow has no When card" };
  const joined = when.filter(c => f.graph.wires.some(w => w.from === c.id)), manual = joined.filter(c => c.type === "manual");
  return runFlow(f, (manual.length ? manual : joined).map(c => c.id), trigger, { test: true });
}
