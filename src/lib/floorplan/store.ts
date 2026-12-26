import crypto from "crypto";
import { and, asc, eq, lt, notInArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { dashboard_images, floorplans, settings } from "@/lib/db/schema";
import { getRawSetting } from "@/lib/encryption";
import { deleteTalk } from "@/lib/ai-chat/talks";
import { floorplanChanged } from "@/lib/live";
import { UNDO_MS } from "@/lib/dashboards/store";
import { numberOf, withNumbers } from "@/lib/numbers";
import { EMPTY_PLAN, floorplan, planImages, type Floorplan, type SavedPlan } from "./types";

// A floorplan's pictures are among the dashboards' (dashboard_images), under its id below zero
export const planImagesOf = (id: number) => -id;

const read = (stored: string): Floorplan => {
  try { return floorplan.parse(JSON.parse(stored)); } catch { return EMPTY_PLAN; }
};
const toPlan = (r: typeof floorplans.$inferSelect & { number: number }): SavedPlan => ({ id: r.id, number: r.number, name: r.name, ...read(r.plan) });

// All of them, the oldest first
export async function listFloorplans(): Promise<SavedPlan[]> {
  return withNumbers(await db.select().from(floorplans).orderBy(asc(floorplans.id))).map(toPlan);
}

export async function getFloorplan(id: number): Promise<SavedPlan | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  const [r] = await db.select().from(floorplans).where(eq(floorplans.id, id));
  return r ? toPlan({ ...r, number: await numberOf(floorplans, id) }) : null;
}

export const planVersion = (name: string, { imageId, ratio, items, home, sketch }: Floorplan) => crypto.createHash("sha256").update(JSON.stringify([name, imageId, ratio, items, home, sketch])).digest("base64url").slice(0, 22);

export async function createFloorplan(name: string) {
  const [res] = await db.insert(floorplans).values({ name, plan: JSON.stringify(EMPTY_PLAN), updatedAt: new Date() });
  floorplanChanged();
  return res.insertId;
}

// Pictures it no longer uses are removed after a day (Undo may bring one back). from: the page that saved it
export async function saveFloorplan(id: number, name: string, plan: Floorplan, from?: string) {
  await db.update(floorplans).set({ name, plan: JSON.stringify(plan), updatedAt: new Date() }).where(eq(floorplans.id, id));
  const used = planImages(plan);
  await db.delete(dashboard_images).where(and(
    eq(dashboard_images.dashboardId, planImagesOf(id)), lt(dashboard_images.createdAt, new Date(Date.now() - UNDO_MS)), used.length ? notInArray(dashboard_images.id, used) : undefined,
  ));
  floorplanChanged(from);
}

export async function deleteFloorplan(id: number) {
  await db.delete(dashboard_images).where(eq(dashboard_images.dashboardId, planImagesOf(id)));
  await deleteTalk("floorplan", id);
  await db.delete(floorplans).where(eq(floorplans.id, id));
  floorplanChanged();
}

// In v0.1.239 there was one, kept as a setting, with its pictures under 0. All of it or nothing
export async function moveFirstFloorplan() {
  const stored = await getRawSetting("floorplan");
  if (!stored) return;
  await db.transaction(async tx => {
    const plan = read(stored);
    if (plan.imageId || plan.items.length) {
      const [res] = await tx.insert(floorplans).values({ name: "Floorplan", plan: JSON.stringify(plan), updatedAt: new Date() });
      await tx.update(dashboard_images).set({ dashboardId: planImagesOf(res.insertId) }).where(eq(dashboard_images.dashboardId, 0));
    }
    await tx.delete(settings).where(eq(settings.key, "floorplan"));
  });
}
