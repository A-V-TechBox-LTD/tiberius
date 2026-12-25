import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { areas, device_areas } from "@/lib/db/schema";
import { withNumbers } from "@/lib/numbers";
import type { Area as AreaRow } from "./area-types";

export type { AreaRow };

// Rooms, by name, with the devices in each ("integrationId:deviceId")
export async function listAreas(): Promise<AreaRow[]> {
  const [rows, links] = await Promise.all([
    db.select().from(areas).orderBy(asc(areas.name)),
    db.select().from(device_areas),
  ]);
  return withNumbers(rows).map(a => ({
    id: a.id, number: a.number, name: a.name, icon: a.icon,
    devices: links.filter(l => l.areaId === a.id).map(l => `${l.integrationId}:${l.deviceId}`),
  }));
}

export async function createArea(name: string, icon: string) {
  const [res] = await db.insert(areas).values({ name, icon });
  return res.insertId;
}

export async function updateArea(id: number, data: { name?: string; icon?: string }) {
  await db.update(areas).set(data).where(eq(areas.id, id));
}

export async function deleteArea(id: number) {
  await db.delete(device_areas).where(eq(device_areas.areaId, id));
  await db.delete(areas).where(eq(areas.id, id));
}

// Puts devices in an area (a device leaves its previous one), or out of any area (areaId null)
export async function setDevicesArea(devices: { integrationId: number; deviceId: string }[], areaId: number | null) {
  for (const d of devices) {
    await db.delete(device_areas).where(and(eq(device_areas.integrationId, d.integrationId), eq(device_areas.deviceId, d.deviceId)));
    if (areaId !== null) await db.insert(device_areas).values({ ...d, areaId });
  }
}

export async function forgetIntegrationAreas(integrationIds: number[]) {
  if (integrationIds.length) await db.delete(device_areas).where(inArray(device_areas.integrationId, integrationIds));
}
