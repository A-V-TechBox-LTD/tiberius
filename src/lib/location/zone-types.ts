// Shared by the server and the pages: a circle on the map (metres)
import { z } from "zod";

export interface Zone { id: number; name: string; latitude: number; longitude: number; radius: number; home: boolean }

// An address found by the search
export interface Place { name: string; latitude: number; longitude: number }

export const RADIUS = { min: 20, max: 50_000 };

export const zoneInput = z.object({
  name: z.string().trim().min(1).max(100),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  radius: z.number().int().min(RADIUS.min).max(RADIUS.max),
  home: z.boolean(),
});

// The zone in a phone's arrive and leave links: by its name, which stays the same when Tiberius is set up again; by its
// number when another one has that name too, and in the links made before v0.1.225
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const linkOfZone = (zones: Zone[], zone: Zone) => zones.filter(z => sameName(z.name, zone.name)).length > 1 ? String(zone.id) : zone.name;
export const zoneOfLink = (zones: Zone[], place: string) => zones.find(z => sameName(z.name, place)) ?? zones.find(z => String(z.id) === place);

// Between two places, in metres, and as it is shown
const RAD = Math.PI / 180, EARTH = 6_371_000;
export function metres(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const h = Math.sin((b.latitude - a.latitude) * RAD / 2) ** 2 + Math.cos(a.latitude * RAD) * Math.cos(b.latitude * RAD) * Math.sin((b.longitude - a.longitude) * RAD / 2) ** 2;
  return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}
export const distance = (m: number) => m >= 1000 ? `${Math.round(m / 100) / 10} km` : `${Math.round(m)} m`;
