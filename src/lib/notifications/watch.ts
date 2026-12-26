import { db } from "@/lib/db";
import { integrations } from "@/lib/db/schema";
import { getRawSetting, setRawSetting } from "@/lib/encryption";
import { describeError } from "@/lib/errors";
import { devices as hubDevices } from "@/lib/integrations/hub";
import { isNetworkClient } from "@/lib/integrations/state";
import type { Device } from "@/lib/integrations/types";
import { shared } from "@/lib/shared";
import type { Kind } from "./kinds";
import { deliver, listeners, type Message } from "./push";

// Watches what users can be told about without a flow (kinds.ts): devices that go offline and integrations that disconnect,
// every minute. Each thing is told once, while it lasts; what was told is kept in the database, so a restart doesn't tell it
// again

const MINUTE = 60_000;
// One thing that is so now. key: what it is; name: what it is about, for one message about several
interface Fact extends Message { key: string; kind: Kind; name: string }
interface State {
  told: Record<string, number>;      // key: 0 while it lasts, then when it ended
  held: Record<string, Fact[]>;      // user: what waits for the internet
}

// How long it must last before it is told, and be over before it can be told again (a device that comes and goes)
const LASTS: Record<Kind, number> = { offline: 10 * MINUTE, integrations: 5 * MINUTE };
const OVER = 30 * MINUTE;
const MANY: Record<Kind, string> = { offline: "devices are offline", integrations: "integrations have a problem" };
const KEPT = "notifications_told";

const g = shared("notifications", () => ({ started: false, since: new Map<string, number>(), state: null as State | null, saved: "", queue: Promise.resolve() as Promise<unknown> }));

const isOffline = (d: Device) => !d.online && !isNetworkClient(d);   // phones and computers come and go

// Everything that is so now, and which of the things told before nobody can tell about now (an integration that doesn't
// answer or hasn't been read yet): those stay as they were
async function look() {
  const rows = await db.select({ id: integrations.id, name: integrations.name, status: integrations.status, message: integrations.statusMessage }).from(integrations);
  const facts: Fact[] = [], read = new Set<string>(), all = new Set(rows.map(r => String(r.id)));
  for (const r of rows) {
    if (r.status === "error") facts.push({ key: `integrations|${r.id}|`, kind: "integrations", name: r.name, title: `${r.name} needs attention`, body: (r.message ?? "It isn't answering").slice(0, 200) });
    const held = hubDevices(r.id);
    if (!held || held.error) continue;
    read.add(String(r.id));
    for (const d of held.devices) if (isOffline(d)) facts.push({ key: `offline|${r.id}:${d.id}|`, kind: "offline", name: d.name, title: `${d.name} is offline`, body: "It hasn't answered for 10 minutes" });
  }
  const unknown = (key: string) => {
    const [kind, ref] = key.split("|"), id = ref.split(":")[0];
    return kind !== "integrations" && all.has(id) && !read.has(id);
  };
  return { facts, unknown };
}

// Several of a kind at once (a hub without power) are one message
function together(facts: Fact[]): Message[] {
  return [...new Set(facts.map(f => f.kind))].map(kind => {
    const mine = facts.filter(f => f.kind === kind);
    if (mine.length === 1) return { title: mine[0].title, body: mine[0].body };
    return { title: `${mine.length} ${MANY[kind]}`, body: mine.slice(0, 6).map(f => f.name).join(", ") + (mine.length > 6 ? ` and ${mine.length - 6} more` : "") };
  });
}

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
    if (told[key] && now - told[key] >= OVER) delete told[key];
  }
  const news = facts.filter(f => {
    if (!g.since.has(f.key)) g.since.set(f.key, now);
    if (f.key in told || now - g.since.get(f.key)! < LASTS[f.kind]) return false;
    return true;
  });
  if (news.length || Object.keys(held).length) {
    const all = await listeners();
    for (const f of news) told[f.key] = 0;   // only now: had the database failed above, the next round would tell it
    for (const id of Object.keys(held)) if (!all.some(l => String(l.userId) === id)) delete held[id];
    for (const { userId, prefs, devices } of all) {
      const mine = [...(held[userId] ?? []).filter(f => so.has(f.key)), ...news].filter(f => prefs[f.kind]);
      const results = await Promise.all(together(mine).map(message => deliver(devices, message)
        .catch(err => { console.error(`[notifications] ${describeError(err)}`); return { sent: 0, unreachable: true }; })));   // tried again in the next round
      if (results.some(r => r.unreachable) && results.every(r => !r.sent)) held[userId] = mine; else delete held[userId];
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
  setInterval(run, MINUTE);
  console.log("[notifications] started");
}
