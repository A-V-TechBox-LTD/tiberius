import { and, asc, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { deleteTalk } from "@/lib/ai-chat/talks";
import { db } from "@/lib/db";
import { flow_runs, flows } from "@/lib/db/schema";
import { numberOf, withNumbers } from "@/lib/numbers";
import { graphSchema, type FlowGraph, type FlowRun, type FlowSummary } from "./flow-types";

const KEEP_RUNS = 50;

function parseGraph(json: string): FlowGraph {
  try {
    const parsed = graphSchema.safeParse(JSON.parse(json));
    if (parsed.success) return parsed.data as FlowGraph;
  } catch { /* an empty flow */ }
  return { cards: [], wires: [] };
}

type Row = typeof flows.$inferSelect;
const toFlow = (r: Row & { number: number }, lastResult: string | null = null): FlowSummary => ({
  id: r.id, number: r.number, name: r.name, enabled: r.enabled, graph: parseGraph(r.graph),
  lastRunAt: r.lastRunAt ? r.lastRunAt.toISOString() : null, lastResult,
});

// Every flow, by name, with how its last run ended
export async function listFlows(): Promise<FlowSummary[]> {
  const rows = await db.select().from(flows).orderBy(asc(flows.name));
  const ids = (await db.select({ id: sql<number>`MAX(${flow_runs.id})` }).from(flow_runs).groupBy(flow_runs.flowId)).map(r => Number(r.id));
  const last = ids.length ? await db.select({ flowId: flow_runs.flowId, result: flow_runs.result }).from(flow_runs).where(inArray(flow_runs.id, ids)) : [];
  const results = new Map(last.map(r => [r.flowId, r.result]));
  return withNumbers(rows).map(r => toFlow(r, results.get(r.id) ?? null));
}

export async function getFlow(id: number): Promise<FlowSummary | null> {
  const [r] = await db.select().from(flows).where(eq(flows.id, id));
  if (!r) return null;
  const [last] = await db.select({ result: flow_runs.result }).from(flow_runs).where(eq(flow_runs.flowId, id)).orderBy(desc(flow_runs.id)).limit(1);
  return toFlow({ ...r, number: await numberOf(flows, id) }, last?.result ?? null);
}

export async function saveFlow(id: number | null, data: { name: string; enabled?: boolean; graph: FlowGraph }) {
  const row = { name: data.name, enabled: data.enabled, graph: JSON.stringify(data.graph), updatedAt: new Date() };
  if (id) { await db.update(flows).set(row).where(eq(flows.id, id)); return id; }
  const [res] = await db.insert(flows).values(row);
  return res.insertId;
}

export async function setFlowEnabled(id: number, enabled: boolean) {
  await db.update(flows).set({ enabled, updatedAt: new Date() }).where(eq(flows.id, id));
}

export async function deleteFlow(id: number) {
  await db.delete(flow_runs).where(eq(flow_runs.flowId, id));
  await deleteTalk("flow", id);
  await db.delete(flows).where(eq(flows.id, id));
}

// One run (of a flow that is still there): what started it, how it ended, each step in words; only the newest runs are kept
export async function recordRun(flowId: number, trigger: string, result: FlowRun["result"], detail: string, at: Date) {
  if (!(await db.select({ id: flows.id }).from(flows).where(eq(flows.id, flowId))).length) return;
  await db.insert(flow_runs).values({ flowId, trigger: trigger.slice(0, 255), result, detail: detail.slice(0, 60_000), createdAt: at });
  await db.update(flows).set({ lastRunAt: at }).where(and(eq(flows.id, flowId), or(isNull(flows.lastRunAt), lt(flows.lastRunAt, at))));
  const [cut] = await db.select({ id: flow_runs.id }).from(flow_runs).where(eq(flow_runs.flowId, flowId)).orderBy(desc(flow_runs.id)).limit(1).offset(KEEP_RUNS - 1);
  if (cut) await db.delete(flow_runs).where(and(eq(flow_runs.flowId, flowId), lt(flow_runs.id, cut.id)));
}

// The runs kept, newest first
export async function flowRuns(flowId: number): Promise<FlowRun[]> {
  const rows = await db.select().from(flow_runs).where(eq(flow_runs.flowId, flowId)).orderBy(desc(flow_runs.createdAt), desc(flow_runs.id)).limit(KEEP_RUNS);
  return rows.map(r => ({ id: r.id, trigger: r.trigger, result: r.result as FlowRun["result"], detail: r.detail, at: (r.createdAt ?? new Date()).toISOString() }));
}
