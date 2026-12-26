import { and, asc, eq, gte, lt, notExists } from "drizzle-orm";
import { db } from "@/lib/db";
import { sample_series, samples } from "@/lib/db/schema";
import type { Device } from "@/lib/integrations/types";
import { numberShown, parseNumber } from "./entities";
import type { EntityRef } from "./types";

// The numbers dashboards draw as graphs. The device hub keeps every device's latest values; once a minute the values
// that changed are saved (one per entity a minute), and the ones that didn't are saved again every 15 minutes so a
// steady value still draws a line. Kept 7 days. What a value is of (its series) is written once, the values have its number. Nothing is read from the devices for this: it uses what the hub has.

const KEEP = 7 * 24 * 3600_000;
const STEADY = 15 * 60_000;

interface SampleState {
  started: boolean;
  latest: Map<string, { integrationId: number; deviceId: string; entity: string; value: number }>;
  saved: Map<string, { value: number; at: number }>;
  listeners: Set<(rows: SampleRow[]) => void>;
  prunedAt: number;
  series: Map<string, number> | null;   // the number of each; null: to be read again
}
const g: SampleState = ((globalThis as { __tiberiusSamples?: SampleState }).__tiberiusSamples ??= {
  started: false, latest: new Map(), saved: new Map(), listeners: new Set(), prunedAt: 0, series: null,
});

// A saved value, keyed as the dashboards key a graph's entity (entityKey)
export interface SampleRow { key: string; at: number; value: number }

export const sampleEntity = (r: EntityRef) => r.control ? `c:${r.control}` : r.reading ? `r:${r.reading}` : "power";
const keyOf = (integrationId: number, deviceId: string, entity: string) => `${integrationId}:${deviceId}${entity === "power" ? "" : `:${entity}`}`;

function valuesOf(d: Device): [string, number][] {
  if (!d.online) return [];
  const out: [string, number][] = [];
  if (d.power !== undefined) out.push(["power", d.power]);
  for (const c of d.controls) if (c.type === "number" && !c.key.startsWith("set:")) { const n = numberShown(c); if (n !== null) out.push([`c:${c.key}`, n]); }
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

// An integration removed: its values are no longer sampled, and those there are go
export async function forgetSamples(integrationId: number) {
  for (const k of g.latest.keys()) if (k.startsWith(`${integrationId}:`)) { g.latest.delete(k); g.saved.delete(k); }
  g.series = null;
  await db.delete(sample_series).where(eq(sample_series.integrationId, integrationId));
}

type Of = { integrationId: number; deviceId: string; entity: string };
const seriesKey = (v: Of) => `${v.integrationId}:${v.deviceId}\n${v.entity}`;
async function seriesNumbers(of: Of[]): Promise<Map<string, number>> {
  const read = async () => new Map((await db.select().from(sample_series)).map(s => [seriesKey(s), s.id]));
  let known = g.series ?? await read();
  const added = of.filter(v => !known.has(seriesKey(v)));
  if (added.length) {
    await db.insert(sample_series).ignore().values(added.map(({ integrationId, deviceId, entity }) => ({ integrationId, deviceId, entity })));
    known = await read();
  }
  return g.series = known;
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
    const numbers = await seriesNumbers(due.map(([, v]) => v));
    const values = due.flatMap(([, v]) => { const seriesId = numbers.get(seriesKey(v)); return seriesId ? { seriesId, value: v.value, at: new Date(now) } : []; });
    // Refused when a series was removed meanwhile (its camera, its integration): they are read again for the next minute
    if (values.length) await db.insert(samples).ignore().values(values).catch(err => { g.series = null; throw err; });
    for (const [k, v] of due) g.saved.set(k, { value: v.value, at: now });
    const rows = due.map(([key, v]) => ({ key, at: now, value: v.value }));
    for (const fn of g.listeners) { try { fn(rows); } catch { /* a closed stream */ } }
  }
  if (now - g.prunedAt > 3600_000) {
    g.prunedAt = now;
    await db.delete(samples).where(lt(samples.at, new Date(now - KEEP)));
    await db.delete(sample_series).where(notExists(db.select({ at: samples.at }).from(samples).where(eq(samples.seriesId, sample_series.id))));
    g.series = null;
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
  const rows = await db.select({ value: samples.value, at: samples.at }).from(samples).innerJoin(sample_series, eq(sample_series.id, samples.seriesId))
    .where(and(eq(sample_series.integrationId, ref.integrationId), eq(sample_series.deviceId, ref.deviceId), eq(sample_series.entity, sampleEntity(ref)), gte(samples.at, new Date(since))))
    .orderBy(asc(samples.at)).limit(20_000);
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
