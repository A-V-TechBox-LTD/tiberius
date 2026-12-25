import { db } from "@/lib/db";
import { integrations } from "@/lib/db/schema";
import { clockIn } from "@/lib/datetime";
import { getDateTimePrefs } from "@/lib/datetime-server";
import { getRawSetting, setRawSetting } from "@/lib/encryption";
import { describeError } from "@/lib/errors";
import { devices as hubDevices, subscribe } from "@/lib/integrations/hub";
import { attentionOf, faultOf, isNetworkClient, trackedOf } from "@/lib/integrations/state";
import type { Device, Reading } from "@/lib/integrations/types";
import { onMoved } from "@/lib/location/people";
import { shared } from "@/lib/shared";
import { DOOR_MINUTES, isQuiet, type Kind } from "./kinds";
import { deliver, listeners, type Message } from "./push";

// Watches what users can be notified about (kinds.ts), besides the flows' own notifications: every minute, and at once
// when an alarm starts. Each thing is told once, while it lasts; what was told is kept in the database, so a restart
// doesn't tell it again. In a user's quiet hours only alarms (and the flows' own) come through: the rest waits, and is sent
// after them if it is still so; who arrives or leaves then isn't told

const MINUTE = 60_000, HOUR = 60 * MINUTE;
type Watched = Exclude<Kind, "flows" | "people">;
// One thing that is so now. key: what it is; name: what it is about, for one message about several
interface Fact extends Message { key: string; kind: Watched; name: string; minutes: number }
interface State {
  told: Record<string, number>;      // key: 0 while it lasts, then when it ended
  held: Record<string, Fact[]>;      // user: what waits for the end of the quiet hours, or for the internet
}

// How long it must last before it is told, and be over before it can be told again (a device that comes and goes)
const LASTS: Record<Watched, number> = { alarms: 0, doors: 0, offline: 10 * MINUTE, battery: 0, problems: 2 * MINUTE, integrations: 5 * MINUTE };
const OVER: Record<Watched, number> = { alarms: 5 * MINUTE, doors: 0, offline: 30 * MINUTE, battery: 24 * HOUR, problems: 30 * MINUTE, integrations: 30 * MINUTE };
const MANY: Partial<Record<Watched, string>> = { offline: "devices are offline", battery: "devices have a low battery", problems: "devices report a problem", integrations: "integrations have a problem" };
const KEPT = "notifications_told";

const g = shared("notifications", () => ({ started: false, since: new Map<string, number>(), state: null as State | null, saved: "", queue: Promise.resolve() as Promise<unknown> }));

// ── What is so on a device ───────────────────────────────────────────────────

const about = (r: Reading) => `${r.key} ${r.label}`.replace(/[_:]/g, " ");
const ALARM = /\b(smoke|gas|carbon monoxide|co|leak|flood|moisture|water ?sensor|overheating)\b/i, DOOR = /door|window|contact|gate|garage|opening/i;

const alarmsOf = (d: Device) => !d.online ? [] : trackedOf(d).filter(r => (ALARM.test(about(r)) && !/\d/.test(r.value) && attentionOf(r)) || (/\balarm\b/i.test(about(r)) && /^triggered$/i.test(r.value)));
const openOf = (d: Device) => !d.online ? [] : trackedOf(d).filter(r => DOOR.test(about(r)) && /^open(ed)?$/i.test(r.value));
const isBattery = (r: Reading) => /\bbattery\b/i.test(r.label);
function lowBattery(d: Device) {
  const r = d.online && d.readings.find(x => /^battery( level)?$/i.test(x.label) && (/^(low|critical)$/i.test(x.value) || (/^\d+(\.\d+)? ?%$/.test(x.value) && parseFloat(x.value) <= 15)));
  return r ? r.value : null;
}

function factsOf(ref: string, d: Device): Fact[] {
  if (isNetworkClient(d)) return [];   // phones and computers come and go
  const fact = (kind: Watched, what: string, title: string, body: string, minutes = 0): Fact => ({ key: `${kind}|${ref}|${what}`, kind, name: d.name, title, body, minutes });
  if (!d.online) return [fact("offline", "", `${d.name} is offline`, "It hasn't answered for 10 minutes")];
  const low = lowBattery(d), fault = faultOf({ ...d, readings: d.readings.filter(r => !isBattery(r)) });
  return [
    ...alarmsOf(d).map(r => fact("alarms", r.key, /^triggered$/i.test(r.value) ? "Alarm triggered" : /^overheating/i.test(r.label) ? r.label : `${r.label} detected`, d.name)),
    ...openOf(d).flatMap(r => DOOR_MINUTES.map(m => fact("doors", `${r.key}|${m}`, `${d.name} is open`, m === 60 ? "It has been open for an hour" : `It has been open for ${m} minutes`, m))),
    ...(low ? [fact("battery", "", "Low battery", `${d.name}: ${low}`)] : []),
    ...(fault ? [fact("problems", "", `${d.name} needs attention`, fault)] : []),
  ];
}

// ── The round ────────────────────────────────────────────────────────────────

// Everything that is so now, and which of the things told before nobody can tell about now (an integration that doesn't
// answer or hasn't been read yet): those stay as they were
async function look() {
  const rows = await db.select({ id: integrations.id, name: integrations.name, status: integrations.status, message: integrations.statusMessage }).from(integrations);
  const facts: Fact[] = [], read = new Set<string>(), all = new Set(rows.map(r => String(r.id)));
  for (const r of rows) {
    if (r.status === "error") facts.push({ key: `integrations|${r.id}|`, kind: "integrations", name: r.name, title: `${r.name} needs attention`, body: (r.message ?? "It isn't answering").slice(0, 200), minutes: 0 });
    const held = hubDevices(r.id);
    if (!held || held.error) continue;
    read.add(String(r.id));
    for (const d of held.devices) facts.push(...factsOf(`${r.id}:${d.id}`, d));
  }
  const unknown = (key: string) => {
    const [kind, ref] = key.split("|"), id = ref.split(":")[0];
    return kind !== "integrations" && all.has(id) && !read.has(id);
  };
  return { facts, unknown };
}

// Several of a kind at once (a hub without power) are one message
function together(facts: Fact[]): { message: Message; urgent: boolean }[] {
  const out: { message: Message; urgent: boolean }[] = [];
  for (const kind of new Set(facts.map(f => f.kind))) {
    const mine = facts.filter(f => f.kind === kind), many = MANY[kind];
    if (many && mine.length > 1) out.push({ message: { title: `${mine.length} ${many}`, body: mine.slice(0, 6).map(f => f.name).join(", ") + (mine.length > 6 ? ` and ${mine.length - 6} more` : "") }, urgent: false });
    else out.push(...mine.map(f => ({ message: { title: f.title, body: f.body }, urgent: kind === "alarms" })));
  }
  return out;
}

const minutesNow = async () => clockIn(new Date(), (await getDateTimePrefs()).timezone).minutes;

async function load(): Promise<State> {
  const empty = { told: {}, held: {} };
  g.saved = await getRawSetting(KEPT) ?? "";
  try { return { ...empty, ...(g.saved ? JSON.parse(g.saved) : {}) }; } catch { return empty; }
}

async function round() {
  const state = g.state ??= await load(), { told, held } = state, now = Date.now();
  const { facts, unknown } = await look(), so = new Set(facts.map(f => f.key));
  for (const key of g.since.keys()) if (!so.has(key) && !unknown(key)) g.since.delete(key);
  for (const key of Object.keys(told)) {
    if (so.has(key)) told[key] = 0;
    else if (unknown(key)) continue;
    else if (!told[key]) told[key] = now;
    if (told[key] && now - told[key] >= OVER[key.split("|")[0] as Watched]) delete told[key];
  }
  const news = facts.filter(f => {
    if (!g.since.has(f.key)) g.since.set(f.key, now);
    if (f.key in told || now - g.since.get(f.key)! < LASTS[f.kind] + f.minutes * MINUTE) return false;
    return true;
  });
  if (news.length || Object.keys(held).length) {
    const all = await listeners(), minutes = await minutesNow();
    for (const f of news) told[f.key] = 0;   // only now: had the database failed above, the next round would tell it
    for (const id of Object.keys(held)) if (!all.some(l => String(l.userId) === id)) delete held[id];
    for (const { userId, prefs, devices } of all) {
      const wanted = (f: Fact) => prefs.on[f.kind] && (f.kind !== "doors" || f.minutes === prefs.doorMinutes), quiet = isQuiet(prefs, minutes);
      const mine = [...(held[userId] ?? []).filter(f => so.has(f.key)), ...news].filter(wanted);
      const later = mine.filter(f => quiet && f.kind !== "alarms"), send = mine.filter(f => !later.includes(f));
      const results = await Promise.all(together(send).map(({ message, urgent }) => deliver(devices, message, urgent)
        .catch(err => { console.error(`[notifications] ${describeError(err)}`); return { sent: 0, unreachable: true }; })));   // tried again in the next round
      const waiting = results.some(r => r.unreachable) && results.every(r => !r.sent) ? mine : later;
      if (waiting.length) held[userId] = waiting; else delete held[userId];
    }
  }
  const text = JSON.stringify(state);
  if (text !== g.saved) { await setRawSetting(KEPT, text); g.saved = text; }
}

// One round after the other: two at once would tell the same thing twice
const run = () => (g.queue = g.queue.then(round).catch(err => console.error(`[notifications] ${describeError(err)}`)));

export function startNotifier() {
  if (g.started) return;
  g.started = true;
  subscribe(c => { if (c.changed.some(d => alarmsOf(d).some(r => !g.since.has(`alarms|${c.integrationId}:${d.id}|${r.key}`)))) return void run(); });
  onMoved(m => {
    (async () => {
      const wanting = (await listeners()).filter(l => l.userId !== m.userId && l.prefs.on.people);
      if (!wanting.length) return;
      const minutes = await minutesNow();
      const devices = wanting.filter(l => !isQuiet(l.prefs, minutes)).flatMap(l => l.devices);
      await deliver(devices, { title: m.zoneName, body: `${m.name} ${m.event === "arrives" ? "arrived" : "left"}` });
    })().catch(err => console.error(`[notifications] ${describeError(err)}`));
  });
  setInterval(run, MINUTE);
  console.log("[notifications] started");
}
