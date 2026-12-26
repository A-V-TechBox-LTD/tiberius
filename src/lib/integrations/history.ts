import { and, count, desc, eq, lt } from "drizzle-orm";
import { db } from "@/lib/db";
import { device_events, device_states } from "@/lib/db/schema";
import type { Device } from "./types";

// Device history: the device hub hands over every change (pushed by the platform or seen on a read), compared here with
// the state saved last time; every difference is recorded as an event. Changes made through Tiberius are recorded as
// they are made, with who made them (the device's own report of that change, often quicker, isn't recorded twice).

// Every value worth a history line, by key: switches, options, numbers (position, brightness) and tracked readings
// (inputs, doors, firmware state…). raw is compared; shown is what the history says.
interface Value { label: string; raw: string; shown: string; kind: "switch" | "other" }
interface State { online: boolean; values: Record<string, Value> }

const shownNumber = (c: Extract<Device["controls"][number], { type: "number" }>, v: number) =>
  `${Math.round(v / 10 ** (c.scale ?? 0) * 1000) / 1000}${c.unit ? ` ${c.unit}` : ""}`;

// An option list without a value (a radio station to start) has no state, only what was asked of it
function stateOf(d: Device): State {
  const values: State["values"] = {};
  for (const c of d.controls) {
    if (c.type === "switch") values[c.key] = { label: c.label, raw: c.on ? "on" : "off", shown: c.on ? "on" : "off", kind: "switch" };
    else if (c.type === "select" && c.value !== "") values[c.key] = { label: c.label, raw: c.value, shown: c.options.find(o => o.value === c.value)?.label ?? c.value, kind: "other" };
    else if (c.type === "number" && c.value !== null) values[c.key] = { label: c.label, raw: String(c.value), shown: shownNumber(c, c.value), kind: "other" };
  }
  for (const r of d.readings) if (r.track) values[`reading:${r.key}`] = { label: r.label, raw: r.value, shown: r.value, kind: "other" };
  return { online: d.online, values };
}

function parse(text: string): State | null {
  try {
    const s = JSON.parse(text) as State & { switches?: Record<string, { label: string; on: boolean }> };
    // Saved before v0.1.152: switches only
    if (!s.values && s.switches) {
      s.values = Object.fromEntries(Object.entries(s.switches).map(([k, v]) => [k, { label: v.label, raw: v.on ? "on" : "off", shown: v.on ? "on" : "off", kind: "switch" as const }]));
    }
    return s.values ? { online: s.online, values: s.values } : null;
  } catch { return null; }
}

// A history line fits its column (255): long values are cut short
const clip = (text: string, max: number) => text.length > max ? `${text.slice(0, max - 1)}…` : text;
const line = (v: Value) => clip(v.kind === "switch" ? `${v.label} turned ${v.shown}` : `${v.label} changed to ${clip(v.shown, 120)}`, 255);

// Changes being made through Tiberius right now: "integrationId:deviceId:key" → the value asked for
const expected = ((globalThis as { __tiberiusExpected?: Map<string, { raw: string; until: number }> }).__tiberiusExpected ??= new Map());
const rawOf = (value: boolean | string | number) => typeof value === "boolean" ? (value ? "on" : "off") : String(value);

export function expectChange(integrationId: number, deviceId: string, key: string, value: boolean | string | number | undefined) {
  if (value !== undefined) expected.set(`${integrationId}:${deviceId}:${key}`, { raw: rawOf(value), until: Date.now() + 15_000 });
}
export const dropExpected = (integrationId: number, deviceId: string, key: string) => expected.delete(`${integrationId}:${deviceId}:${key}`);

// What changed between two states, as history lines ("Power turned on", "Door changed to Open", "Went offline")
function differences(integrationId: number, deviceId: string, before: State, after: State): string[] {
  const lines: string[] = [];
  if (before.online !== after.online) lines.push(after.online ? "Came back online" : "Went offline");
  if (after.online) {
    for (const [key, v] of Object.entries(after.values)) {
      const was = before.values[key];
      if (!was || was.raw === v.raw) continue;
      const wait = expected.get(`${integrationId}:${deviceId}:${key}`);
      if (wait && wait.until > Date.now() && wait.raw === v.raw) {   // recorded with who asked for it
        expected.delete(`${integrationId}:${deviceId}:${key}`);
        continue;
      }
      lines.push(line(v));
    }
  }
  return lines;
}

// Compares freshly read devices with their saved states and records the changes; one after the other per integration, as
// two at once would both compare with the same old state
const tracking = ((globalThis as { __tiberiusTracking?: Map<number, Promise<void>> }).__tiberiusTracking ??= new Map());
export function trackDevices(integrationId: number, devices: Device[]): Promise<void> {
  const next = (tracking.get(integrationId) ?? Promise.resolve()).catch(() => {}).then(() => track(integrationId, devices));
  tracking.set(integrationId, next);
  return next;
}
async function track(integrationId: number, devices: Device[]) {
  const saved = new Map((await db.select().from(device_states).where(eq(device_states.integrationId, integrationId)))
    .map(r => [r.deviceId, r]));
  const now = new Date();
  for (const d of devices) {
    const row = saved.get(d.id);
    const before = row ? parse(row.state) : null;
    // Values this read doesn't include (Tuya's option lists come only with the device's page) keep their last state
    const current = stateOf(d);
    const state: State = { online: current.online, values: { ...before?.values, ...current.values } };
    const lines = before ? differences(integrationId, d.id, before, state) : [];
    const text = JSON.stringify(state);
    if (!row) {
      await db.insert(device_states).ignore().values({ integrationId, deviceId: d.id, state: text }); // two reads at once: the first wins
    } else if (lines.length) {
      await db.update(device_states).set({ state: text }).where(and(eq(device_states.integrationId, integrationId), eq(device_states.deviceId, d.id)));
      await db.insert(device_events).values(lines.map(line => ({ integrationId, deviceId: d.id, text: line, createdAt: now })));
    } else if (row.state !== text) {
      // Nothing to record, other details changed (a renamed switch, a value seen for the first time): saved
      await db.update(device_states).set({ state: text }).where(and(eq(device_states.integrationId, integrationId), eq(device_states.deviceId, d.id)));
    }
  }
}

// A change made through Tiberius: recorded with who made it, and saved as the device's state so the next read
// doesn't record it a second time
export function actionText(label: string, value: boolean | string | number | undefined, valueLabel?: string) {
  if (value === undefined) return label;
  if (typeof value === "boolean") return `${label} turned ${value ? "on" : "off"}`;
  return `${label} set to ${valueLabel || value}`;
}

export async function recordAction(integrationId: number, deviceId: string, key: string, text: string, value: boolean | string | number | undefined, userEmail: string, valueLabel?: string) {
  const now = new Date();
  // The device's own report of this change may still be on its way: it is left out for a few more seconds
  const wait = expected.get(`${integrationId}:${deviceId}:${key}`);
  if (wait) wait.until = Math.min(wait.until, Date.now() + 3000);
  await db.insert(device_events).values({ integrationId, deviceId, text: clip(text, 255), userEmail, createdAt: now });
  if (value === undefined) return;
  const [row] = await db.select().from(device_states).where(and(eq(device_states.integrationId, integrationId), eq(device_states.deviceId, deviceId)));
  const state = row ? parse(row.state) : null;
  const saved = state?.values[key];
  if (!state || !saved) return;
  const raw = rawOf(value);
  state.values[key] = { ...saved, raw, shown: typeof value === "boolean" ? raw : valueLabel || raw };
  await db.update(device_states).set({ state: JSON.stringify(state) }).where(and(eq(device_states.integrationId, integrationId), eq(device_states.deviceId, deviceId)));
}

// One page of the device's history, newest first, and how many entries there are
export async function deviceEvents(integrationId: number, deviceId: string, page: number, size: number) {
  const mine = and(eq(device_events.integrationId, integrationId), eq(device_events.deviceId, deviceId));
  const [rows, [{ total }]] = await Promise.all([
    db.select().from(device_events).where(mine)
      .orderBy(desc(device_events.createdAt), desc(device_events.id)).limit(size).offset((page - 1) * size),
    db.select({ total: count() }).from(device_events).where(mine),
  ]);
  return {
    events: rows.map(r => ({ id: r.id, text: r.text, userEmail: r.userEmail, at: (r.createdAt ?? new Date()).toISOString() })),
    total,
  };
}

// Once a day: what is older than 90 days goes
const KEEP_DAYS = 90;
export const deleteOldEvents = () => db.delete(device_events).where(lt(device_events.createdAt, new Date(Date.now() - KEEP_DAYS * 86_400_000)));

// An integration removed: its devices' history goes with it
export async function forgetIntegration(integrationId: number) {
  await db.delete(device_events).where(eq(device_events.integrationId, integrationId));
  await db.delete(device_states).where(eq(device_states.integrationId, integrationId));
}
