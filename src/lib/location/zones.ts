import { asc, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { people_zones, zones } from "@/lib/db/schema";
import type { Zone } from "./zone-types";

export type { Zone };

const toZone = (r: typeof zones.$inferSelect): Zone => ({ id: r.id, name: r.name, latitude: r.latitude, longitude: r.longitude, radius: r.radius, home: r.home });

// Home first, then by name
export async function listZones(): Promise<Zone[]> {
  return (await db.select().from(zones).orderBy(desc(zones.home), asc(zones.name))).map(toZone);
}

// Where Tiberius is: sunrise and sunset in flows, and the weather
export async function getHome(): Promise<Zone | null> {
  const [r] = await db.select().from(zones).where(eq(zones.home, true));
  return r ? toZone(r) : null;
}

export async function saveZone(id: number | null, data: Omit<Zone, "id">) {
  // Only one Home
  if (data.home) await db.update(zones).set({ home: false }).where(eq(zones.home, true));
  if (id) {
    const [old] = await db.select().from(zones).where(eq(zones.id, id));
    await db.update(zones).set(data).where(eq(zones.id, id));
    // Moved or resized: who is in it is learned anew, so nobody "arrives" because its circle changed
    if (old && (old.latitude !== data.latitude || old.longitude !== data.longitude || old.radius !== data.radius)) await db.delete(people_zones).where(eq(people_zones.zoneId, id));
    return id;
  }
  const [res] = await db.insert(zones).values(data);
  return res.insertId;
}

export async function deleteZone(id: number) {
  await db.delete(zones).where(eq(zones.id, id));
}
