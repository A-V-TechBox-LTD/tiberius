// What was said to the AI about each flow, scene, dashboard and floorplan, so that the talk goes on the next time it is opened
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { ai_talks, dashboards, floorplans, flows, scenes } from "@/lib/db/schema";
import type { Said } from "./types";

const ABOUT = { flow: flows, scene: scenes, dashboard: dashboards, floorplan: floorplans };
export type TalkAbout = keyof typeof ABOUT;

const KEEP = 60, KEEP_CHARACTERS = 1_000_000;   // the newest messages, and pasted files can be long

const about = (kind: TalkAbout, id: number) => and(eq(ai_talks.kind, kind), eq(ai_talks.targetId, id));

export async function getTalk(kind: TalkAbout, id: number): Promise<Said[]> {
  const [r] = await db.select({ messages: ai_talks.messages }).from(ai_talks).where(about(kind, id));
  try { return r ? JSON.parse(r.messages) as Said[] : []; } catch { return []; }
}

export async function addToTalk(kind: TalkAbout, id: number, said: Said[]) {
  const t = ABOUT[kind];
  if (!(await db.select({ id: t.id }).from(t).where(eq(t.id, id))).length) return;   // removed while the AI was answering
  let all = [...await getTalk(kind, id), ...said].slice(-KEEP);
  while (all.length > said.length && (all[0].role !== "user" || all.reduce((n, m) => n + m.text.length, 0) > KEEP_CHARACTERS)) all = all.slice(1);
  const messages = JSON.stringify(all);
  await db.insert(ai_talks).values({ kind, targetId: id, messages }).onDuplicateKeyUpdate({ set: { messages } });
}

export async function deleteTalk(kind: TalkAbout, id: number) {
  await db.delete(ai_talks).where(about(kind, id));
}
