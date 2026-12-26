import crypto from "crypto";
import { and, asc, eq, lt, notInArray } from "drizzle-orm";
import { deleteTalk } from "@/lib/ai-chat/talks";
import { db } from "@/lib/db";
import { dashboard_images, dashboard_numbers, dashboard_old_numbers, dashboards } from "@/lib/db/schema";
import { dashboardChanged } from "@/lib/live";
import type { Floorplan } from "@/lib/floorplan/types";
import { COLS, EMPTY_LAYOUT, readLayout, type Layout } from "./types";

export interface Dashboard { id: number; name: string; token: string; layout: Layout; updatedAt: string | null; plan?: Floorplan }   // plan: for a wall screen that shows the floorplan

export const newToken = () => crypto.randomBytes(32).toString("base64url");
export const stored = (layout: Layout) => JSON.stringify({ ...layout, grid: COLS });

const duplicate = (e: unknown) => [e, (e as { cause?: unknown })?.cause].some(x => (x as { code?: string })?.code === "ER_DUP_ENTRY");

// Every dashboard's number, 1 to as many as there are: the only one is always 1. After a deletion the last one takes the
// free number and all others keep theirs, because wall screens are set to these addresses. That one's old number still
// opens it (dashboard_old_numbers) until a new dashboard gets it.
export async function linkNumbers(): Promise<Record<number, number>> {
  for (let left = 5; ; left--) {
    const [all, rows] = await Promise.all([db.select({ id: dashboards.id }).from(dashboards).orderBy(asc(dashboards.id)), db.select().from(dashboard_numbers)]);
    const numbers: Record<number, number> = Object.fromEntries(rows.filter(r => all.some(d => d.id === r.dashboardId)).map(r => [r.dashboardId, r.number]));
    const taken = new Set(Object.values(numbers)), free = all.map((_, n) => n + 1).filter(n => !taken.has(n));
    if (!free.length) return numbers;
    // Those past the end first, in their order, then the new ones
    const place = (id: number) => numbers[id] ?? Infinity;
    const without = all.map(d => d.id).filter(id => place(id) > all.length).sort((a, b) => place(a) === place(b) ? a - b : place(a) - place(b));
    try {
      await db.transaction(async tx => {
        await tx.delete(dashboard_numbers).where(notInArray(dashboard_numbers.dashboardId, all.map(d => d.id)));
        for (const [n, dashboardId] of without.entries()) {
          const number = free[n], old = numbers[dashboardId];
          if (old) await tx.update(dashboard_numbers).set({ number }).where(eq(dashboard_numbers.dashboardId, dashboardId));
          else await tx.insert(dashboard_numbers).values({ dashboardId, number });
          await tx.delete(dashboard_old_numbers).where(eq(dashboard_old_numbers.number, number));
          if (old) await tx.insert(dashboard_old_numbers).values({ number: old, dashboardId }).onDuplicateKeyUpdate({ set: { dashboardId } });
          numbers[dashboardId] = number;
        }
      });
      return numbers;
    } catch (e) { if (!left || !duplicate(e)) throw e; }   // given out at the same moment: read again
  }
}

// The dashboard with this number, or that had it. It is easily guessed: only for who may open the dashboards anyway (access.ts)
export async function dashboardByNumber(typed: string): Promise<Dashboard | null> {
  if (!/^[1-9]\d{0,5}$/.test(typed)) return null;
  for (const t of [dashboard_numbers, dashboard_old_numbers]) {
    const [r] = await db.select({ d: dashboards }).from(t).innerJoin(dashboards, eq(dashboards.id, t.dashboardId)).where(eq(t.number, Number(typed)));
    if (r) return toDashboard(r.d);
  }
  return null;
}

function toDashboard(r: typeof dashboards.$inferSelect): Dashboard {
  let parsed: Layout = EMPTY_LAYOUT;
  try { parsed = readLayout(JSON.parse(r.layout)) ?? EMPTY_LAYOUT; } catch { /* the empty layout */ }
  return { id: r.id, name: r.name, token: r.token, layout: parsed, updatedAt: (r.updatedAt ?? r.createdAt)?.toISOString() ?? null };
}

// What a dashboard says, as one short word: an editor whose own differs works on an older one
export const versionOf = (name: string, { pages, bar }: Layout) => crypto.createHash("sha256").update(JSON.stringify([name, pages, ...(bar === false ? [bar] : [])])).digest("base64url").slice(0, 22);

export async function listDashboards(): Promise<Dashboard[]> {
  return (await db.select().from(dashboards).orderBy(asc(dashboards.name))).map(toDashboard);
}

export async function getDashboard(id: number): Promise<Dashboard | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  const [r] = await db.select().from(dashboards).where(eq(dashboards.id, id));
  return r ? toDashboard(r) : null;
}

// An open wall screen asks for its dashboard by this token, which stays the same when the numbers move
export async function dashboardByToken(token: string): Promise<Dashboard | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [r] = await db.select().from(dashboards).where(eq(dashboards.token, token));
  return r ? toDashboard(r) : null;
}

export async function createDashboard(name: string, bar = true) {
  const [res] = await db.insert(dashboards).values({ name, token: newToken(), layout: stored(bar ? EMPTY_LAYOUT : { ...EMPTY_LAYOUT, bar }), updatedAt: new Date() });
  return res.insertId;
}

export const UNDO_MS = 24 * 3600_000;

// Saves the name and layout; pictures no card uses any more are removed after a day (Undo may bring the card back)
export async function saveDashboard(id: number, data: { name?: string; layout?: Layout }) {
  await db.update(dashboards).set({
    ...(data.name !== undefined ? { name: data.name } : {}),
    ...(data.layout ? { layout: stored(data.layout) } : {}),
    updatedAt: new Date(),
  }).where(eq(dashboards.id, id));
  if (data.layout) {
    const used = data.layout.pages.flatMap(p => p.cards.flatMap(c => c.imageId ? [c.imageId] : []));
    await db.delete(dashboard_images).where(and(
      eq(dashboard_images.dashboardId, id), lt(dashboard_images.createdAt, new Date(Date.now() - UNDO_MS)), used.length ? notInArray(dashboard_images.id, used) : undefined,
    ));
  }
  dashboardChanged(id);   // open wall screens show the new layout
}

export async function deleteDashboard(id: number) {
  await db.delete(dashboard_images).where(eq(dashboard_images.dashboardId, id));
  await db.delete(dashboard_numbers).where(eq(dashboard_numbers.dashboardId, id));
  await db.delete(dashboard_old_numbers).where(eq(dashboard_old_numbers.dashboardId, id));
  await deleteTalk("dashboard", id);
  await db.delete(dashboards).where(eq(dashboards.id, id));
  dashboardChanged(id);
}

export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const IMAGE_MAX = 5 * 1024 * 1024;

// The file's own first bytes decide its type, not what the browser said
export function imageType(data: Buffer): (typeof IMAGE_TYPES)[number] | null {
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  if (data.subarray(0, 4).toString("latin1") === "RIFF" && data.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

// A picture sent by a form (field "file"), or what is wrong with it
export async function uploadedImage(req: Request): Promise<{ type: string; data: Buffer } | string> {
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) return "Choose a picture";
  if (file.size > IMAGE_MAX) return "The picture is larger than 5 MB";
  const data = Buffer.from(await file.arrayBuffer()), type = imageType(data);
  return type ? { type, data } : "Use a PNG, JPEG or WebP picture";
}

export async function addImage(dashboardId: number, type: string, data: Buffer) {
  const [res] = await db.insert(dashboard_images).values({ dashboardId, type, data: data.toString("base64"), createdAt: new Date() });
  return res.insertId;
}

export async function getImage(dashboardId: number, imageId: number) {
  if (!Number.isInteger(imageId) || imageId <= 0) return null;
  const [r] = await db.select().from(dashboard_images).where(and(eq(dashboard_images.id, imageId), eq(dashboard_images.dashboardId, dashboardId)));
  return r ? { type: r.type, data: Buffer.from(r.data, "base64") } : null;
}

export function imageResponse(img: { type: string; data: Buffer } | null) {
  if (!img) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(img.data), { headers: { "Content-Type": img.type, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" } });
}
