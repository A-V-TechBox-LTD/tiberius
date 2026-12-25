import { and, asc, eq, gte, lt } from "drizzle-orm";
import { db } from "@/lib/db";
import { device_samples } from "@/lib/db/schema";
import type { Device } from "@/lib/integrations/types";
import { numberShown, parseNumber } from "./entities";
import type { EntityRef } from "./types";

// The numbers dashboards draw as graphs. The device hub keeps every device's latest values; once a minute the values
// that changed are saved (one per entity a minute), and the ones that didn't are saved again every 15 minutes so a
// steady value still draws a line. Kept 7 days. Nothing is read from the devices for this: it uses what the hub has.

const KEEP = 7 * 24 * 3600_000;
const STEADY = 15 * 60_000;

interface SampleState {
  started: boolean;
  latest: Map<string, { integrationId: number; deviceId: string; entity: string; value: number }>;
  saved: Map<string, { value: number; at: number }>;
  listeners: Set<(rows: SampleRow[]) => void>;
  prunedAt: number;
}
const g: SampleState = ((globalThis as { __tiberiusSamples?: SampleState }).__tiberiusSamples ??= {
  started: false, latest: new Map(), saved: new Map(), listeners: new Set(), prunedAt: 0,
});

// A saved value, keyed as the dashboards key a graph's entity (entityKey)
export interface SampleRow { key: string; at: number; value: number }

export const sampleEntity = (r: EntityRef) => r.control ? `c:${r.control}` : r.reading ? `r:${r.reading}` : "power";
const keyOf = (integrationId: number, deviceId: string, entity: string) => `${integrationId}:${deviceId}${entity === "power" ? "" : `:${entity}`}`;

function valuesOf(d: Device): [string, number][] {
  if (!d.online) return [];
  const out: [string, number][] = [];
  if (d.power !== undefined) out.push(["power", d.power]);
  for (const c of d.controls) if (c.type === "number") { const n = numberShown(c); if (n !== null) out.push([`c:${c.key}`, n]); }
  for (const r of d.readings) { const n = parseNumber(r.value).number; if (n !== null && Number.isFinite(n)) out.push([`r:${r.key}`, n]); }
  return out.filter(([entity]) => entity.length <= 70);
}

// The hub's devices as they change. there: all the integration has now; null: it didn't answer, so nobody knows
export function noteSamples(integrationId: number, devices: Device[], there: Device[] | null) {
  if (there) {
    const ids = new Set(there.map(d => d.id));
    for (const [k, v] of g.latest) if (v.integrationId === integrationId && !ids.has(v.deviceId)) { g.latest.delete(k); g.saved.delete(k); }
  }
  for (const d of devices) {
    // A device gone offline (or a value it no longer reports) stops being saved
    const prefix = `${integrationId}:${d.id}`;
    for (const [k, v] of g.latest) if (v.integrationId === integrationId && v.deviceId === d.id && k.startsWith(prefix)) g.latest.delete(k);
    for (const [entity, value] of valuesOf(d)) g.latest.set(keyOf(integrationId, d.id, entity), { integrationId, deviceId: d.id, entity, value });
  }
}

// An integration removed: its values are no longer sampled
export function forgetSamples(integrationId: number) {
  for (const k of g.latest.keys()) if (k.startsWith(`${integrationId}:`)) { g.latest.delete(k); g.saved.delete(k); }
}

// Open graphs (a wall screen, the dashboard editor) get each minute's new values
export function onSamples(fn: (rows: SampleRow[]) => void) {
  g.listeners.add(fn);
  return () => { g.listeners.delete(fn); };
}

async function saveMinute() {
  const now = Date.now();
  const due = [...g.latest].filter(([k, v]) => {
    const s = g.saved.get(k);
    return !s || s.value !== v.value || now - s.at >= STEADY;
  });
  if (due.length) {
    await db.insert(device_samples).values(due.map(([, v]) => ({ integrationId: v.integrationId, deviceId: v.deviceId, entity: v.entity, value: v.value, at: new Date(now) })));
    for (const [k, v] of due) g.saved.set(k, { value: v.value, at: now });
    const rows = due.map(([key, v]) => ({ key, at: now, value: v.value }));
    for (const fn of g.listeners) { try { fn(rows); } catch { /* a closed stream */ } }
  }
  if (now - g.prunedAt > 3600_000) {
    g.prunedAt = now;
    await db.delete(device_samples).where(lt(device_samples.at, new Date(now - KEEP)));
  }
}

// One timer, on the minute: it only writes what the hub already holds
export function startSamples() {
  if (g.started) return;
  g.started = true;
  const tick = () => {
    saveMinute().catch(err => console.error(`[samples] not saved: ${err instanceof Error ? err.message : err}`));
    setTimeout(tick, 60_000 - (Date.now() % 60_000));
  };
  setTimeout(tick, 60_000 - (Date.now() % 60_000));
}

export type Series = [number, number][];   // [epoch ms, value], at most `points` (averaged per slot)

export async function seriesOf(ref: EntityRef, hours: number, points = 120): Promise<Series> {
  const since = Date.now() - hours * 3600_000;
  const rows = await db.select({ value: device_samples.value, at: device_samples.at }).from(device_samples)
    .where(and(eq(device_samples.integrationId, ref.integrationId), eq(device_samples.deviceId, ref.deviceId), eq(device_samples.entity, sampleEntity(ref)), gte(device_samples.at, new Date(since))))
    .orderBy(asc(device_samples.at)).limit(20_000);
  if (rows.length <= points) return rows.map(r => [r.at.getTime(), r.value]);
  const slot = (Date.now() - since) / points;
  const sums = new Map<number, { t: number; v: number; n: number }>();
  for (const r of rows) {
    const k = Math.floor((r.at.getTime() - since) / slot);
    const s = sums.get(k) ?? { t: 0, v: 0, n: 0 };
    s.t += r.at.getTime(); s.v += r.value; s.n++;
    sums.set(k, s);
  }
  return [...sums.values()].map(s => [Math.round(s.t / s.n), s.v / s.n]);
}
