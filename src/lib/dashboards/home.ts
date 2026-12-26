import { randomBytes } from "crypto";
import { eq } from "drizzle-orm";
import { listScenes } from "@/lib/automations/scenes";
import { db } from "@/lib/db";
import { dashboards, user_homes } from "@/lib/db/schema";
import { listAreas } from "@/lib/location/areas";
import { buildDashboard } from "./build";
import { readDevices } from "./read";
import { createDashboard, getDashboard, listDashboards, saveDashboard, type Dashboard } from "./store";
import { stylesOf } from "./styles";
import { EMPTY_LAYOUT, MAX_CARDS, MAX_PAGES } from "./types";

// What each user's Home shows: one of the dashboards, or (no row) the page made from the areas by itself. A deleted
// dashboard takes its row with it, so Home is then that page again
export async function homeOf(userId: number): Promise<Dashboard | null> {
  const [r] = await db.select({ id: user_homes.dashboardId }).from(user_homes).where(eq(user_homes.userId, userId));
  return r ? getDashboard(r.id) : null;
}

export async function setHome(userId: number, dashboardId: number | null) {
  if (dashboardId === null) await db.delete(user_homes).where(eq(user_homes.userId, userId));
  else await db.insert(user_homes).values({ userId, dashboardId }).onDuplicateKeyUpdate({ set: { dashboardId } });
}

export const homeChoices = async () => (await db.select({ id: dashboards.id, name: dashboards.name }).from(dashboards).orderBy(dashboards.name));

// A dashboard with what the areas have, to change from there: the scenes, then each area under its name. Null: no area
// has a device yet
export async function dashboardFromAreas(): Promise<{ id: number; name: string } | null> {
  const [areas, scenes, all] = await Promise.all([listAreas(), listScenes(), listDashboards()]);
  const refs = areas.flatMap(a => a.devices.map(k => ({ integrationId: Number(k.slice(0, k.indexOf(":"))), deviceId: k.slice(k.indexOf(":") + 1) })));
  const { devices } = await readDevices(refs);
  const groups = areas.map(a => ({ name: a.name, cards: [
    { type: "heading", text: a.name, h: 1 },
    // A remote is a page of buttons, not something to look at
    ...a.devices.filter(k => devices[k] && devices[k].device.kind !== "remote").map(ref => {
      const [integrationId, deviceId] = [devices[ref].integration.id, devices[ref].device.id];
      return { ref, ...(devices[ref].device.kind === "vacuum" && stylesOf({ integrationId, deviceId }, devices).some(s => s.label === "Buttons") ? { show: "Buttons" } : {}) };
    }),
  ] })).filter(g => g.cards.length > 1);
  if (!groups.length) return null;
  const top = scenes.length ? [{ type: "heading", text: "Scenes", h: 1 }, ...scenes.slice(0, 12).map(s => ({ type: "scene", scene: s.id }))] : [];
  const one = [...top, ...groups.flatMap(g => g.cards)];
  // More than a page holds: a page for each area
  const pages = one.length <= MAX_CARDS ? [{ name: "Home", cards: one }]
    : groups.slice(0, MAX_PAGES).map((g, n) => ({ name: g.name.slice(0, 40), cards: [...(n ? [] : top), ...g.cards].slice(0, MAX_CARDS) }));
  const taken = new Set(all.map(d => d.name.toLowerCase()));
  let name = "Home";
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `Home ${n}`;
  const built = buildDashboard({ name, pages }, EMPTY_LAYOUT, devices, scenes, [], () => randomBytes(5).toString("hex"));
  if (!built.ok) throw new Error(built.errors.join("; "));
  const id = await createDashboard(name);
  await saveDashboard(id, { layout: built.layout });
  return { id, name };
}
