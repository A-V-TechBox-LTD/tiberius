import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import type { Place } from "@/lib/location/zone-types";

// Address search for placing a zone, on OpenStreetMap's data (free, no key), through two services:
// - while typing (?suggest=1): Photon, made for search-as-you-type; fair use, so the page waits for a pause in the typing
//   and answers are cached. https://photon.komoot.io/
// - on Enter: Nominatim, better at full addresses with house numbers. Its policy: at most one request a second for the
//   whole application, no search-as-you-type, results cached. https://operations.osmfoundation.org/policies/nominatim/
const PHOTON = "https://photon.komoot.io/api/";
const NOMINATIM = "https://nominatim.openstreetmap.org/search";
const HEADERS = { "User-Agent": "Tiberius/1 (self-hosted smart home server)", "Accept-Language": "en" };
const cache = ((globalThis as { __tiberiusGeocode?: Map<string, { at: number; results: Place[] }> }).__tiberiusGeocode ??= new Map());
let last = 0;

const input = z.object({
  q: z.string().trim().min(3).max(200),
  suggest: z.literal("1").optional(),
  // Where the map is, in whole degrees (about 100 km): enough to put nearby places first
  lat: z.coerce.number().int().min(-90).max(90).optional(),
  lon: z.coerce.number().int().min(-180).max(180).optional(),
});

export async function GET(req: NextRequest) {
  await requireUser();
  const parsed = input.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Type at least 3 characters" }, { status: 400 });
  const { q, suggest, lat, lon } = parsed.data;
  const key = `${suggest ? `s:${lat}:${lon}` : "f"}:${q.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 24 * 3600_000) return NextResponse.json({ results: hit.results });
  try {
    const results = await (suggest ? photon(q, lat, lon) : nominatim(q));
    if (cache.size > 1000) cache.clear();
    cache.set(key, { at: Date.now(), results });
    return NextResponse.json({ results });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Refused ? e.message : "Address search didn't answer" }, { status: 424 });
  }
}

class Refused extends Error {}
async function ask<T>(url: string, params: Record<string, string>): Promise<T> {
  const res = await fetch(`${url}?${new URLSearchParams(params)}`, { headers: HEADERS, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Refused(`Address search answered ${res.status}`);
  return await res.json() as T;
}

async function nominatim(q: string): Promise<Place[]> {
  // One request a second, shared by everyone using this Tiberius
  const wait = last + 1100 - Date.now();
  last = Math.max(Date.now(), last + 1100);
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  const rows = await ask<{ display_name: string; lat: string; lon: string }[]>(NOMINATIM, { q, format: "jsonv2", limit: "5" });
  return rows.map(r => ({ name: r.display_name, latitude: Number(r.lat), longitude: Number(r.lon) }));
}

type Feature = { geometry: { coordinates: [number, number] }; properties: Partial<Record<"name" | "street" | "housenumber" | "postcode" | "district" | "city" | "state" | "country", string>> };
async function photon(q: string, lat?: number, lon?: number): Promise<Place[]> {
  const near: Record<string, string> = lat !== undefined && lon !== undefined ? { lat: String(lat), lon: String(lon), zoom: "8" } : {};
  const { features } = await ask<{ features: Feature[] }>(PHOTON, { q, limit: "8", lang: "en", ...near });
  const seen = new Set<string>();
  return features.flatMap(({ geometry, properties: p }) => {
    const street = [p.street, p.housenumber].filter(Boolean).join(" ");
    const name = [...new Set([p.name, street, p.district, [p.postcode, p.city].filter(Boolean).join(" "), p.city ? "" : p.state, p.country])].filter(Boolean).join(", ");
    if (!name || seen.has(name)) return [];   // one street comes as several pieces
    seen.add(name);
    return [{ name, latitude: geometry.coordinates[1], longitude: geometry.coordinates[0] }];
  }).slice(0, 5);
}
