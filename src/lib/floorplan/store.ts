import crypto from "crypto";
import { and, eq, lt, notInArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { dashboard_images } from "@/lib/db/schema";
import { getRawSetting, setRawSetting } from "@/lib/encryption";
import { floorplanChanged } from "@/lib/live";
import { UNDO_MS } from "@/lib/dashboards/store";
import { EMPTY_PLAN, floorplan, planImages, type Floorplan } from "./types";

export const PLAN_KEY = "floorplan";
export const PLAN_IMAGES = 0;   // its pictures are among the dashboards' (dashboard_images), as those of no dashboard
export const PLAN_MOST = 60_000;   // characters: a setting holds 64 KB

export async function getFloorplan(): Promise<Floorplan> {
  try { return floorplan.parse(JSON.parse(await getRawSetting(PLAN_KEY) ?? "null")); } catch { return EMPTY_PLAN; }
}

export const planVersion = (p: Floorplan) => crypto.createHash("sha256").update(JSON.stringify(p)).digest("base64url").slice(0, 22);

// Pictures it no longer uses are removed after a day (Undo may bring one back). from: the page that saved it
export async function saveFloorplan(plan: Floorplan, from?: string) {
  await setRawSetting(PLAN_KEY, JSON.stringify(plan));
  const used = planImages(plan);
  await db.delete(dashboard_images).where(and(
    eq(dashboard_images.dashboardId, PLAN_IMAGES), lt(dashboard_images.createdAt, new Date(Date.now() - UNDO_MS)), used.length ? notInArray(dashboard_images.id, used) : undefined,
  ));
  floorplanChanged(from);
}
