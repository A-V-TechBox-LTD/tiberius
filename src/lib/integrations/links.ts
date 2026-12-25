import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { integration_links } from "@/lib/db/schema";
import { decrypt, encrypt } from "@/lib/encryption";
import { shared } from "@/lib/shared";
import type { Device, LinkCount } from "./types";

// Local-first: the cloud account sets an integration up and lists its devices; reading and controlling them then goes
// over the local network whenever a device answers there, and through the cloud only when it doesn't.
// What that needs (the cloud inventory with each device's address, Tuya local keys and datapoint numbers) is kept here,
// apart from the integration's credentials, so refreshing it never races a token refresh.

export interface ShellyLink { id: string; name: string; code?: string; gen?: string; ip?: string }
export interface TuyaSpec { code: string; dp_id?: number; type: string; values: string; name?: string }
export interface TuyaLink {
  id: string; name: string; category?: string; product?: string; productId?: string; key?: string; sub?: boolean;
  node?: string;                                        // behind a hub: its own address there (the product or its length tells the radio)
  ip?: string; version?: string;                        // found on the local network
  functions?: TuyaSpec[]; status?: TuyaSpec[];          // datapoints with their numbers (v1.1 specifications)
  full?: boolean;                                        // the device's own data model is merged in: every datapoint has its name
  native?: Record<string, string[]>;                    // option names the device itself uses, where the specification renames them
}
import type { RoborockLink } from "./roborock";

export interface LinkData {
  inventoryAt?: number;                                 // when the cloud inventory was last read
  shelly?: ShellyLink[];
  tuya?: TuyaLink[];
  roborock?: RoborockLink[];
  roborockRooms?: Record<string, string>;               // Roborock: the home's room names by their cloud id
  reolink?: { firmware?: string; avoid: ("settings" | "live" | "performance" | "events" | "extras")[] };   // what this firmware's web service can't be asked
  // Matter: its controller's own store (keys, pairings, the devices' last state; matter.ts), and by node number each
  // paired device's id here and the name given to it; names: of the devices behind a bridge, by their id
  matter?: { store?: string; nodes: Record<string, { id: string; name?: string }>; names?: Record<string, string> };
  scannedAt?: number;                                   // Tuya and Roborock: last local-network search
}

const memory = ((globalThis as { __tiberiusLinks?: Map<number, LinkData> }).__tiberiusLinks ??= new Map());

export async function linkData(integrationId: number): Promise<LinkData> {
  const cached = memory.get(integrationId);
  if (cached) return cached;
  const [row] = await db.select().from(integration_links).where(eq(integration_links.integrationId, integrationId)).limit(1);
  let data: LinkData = {};
  try { if (row) data = JSON.parse(decrypt(row.data)); } catch { /* unreadable: start again from the cloud */ }
  memory.set(integrationId, data);
  return data;
}

export async function saveLinkData(integrationId: number, data: LinkData) {
  memory.set(integrationId, data);
  const sealed = encrypt(JSON.stringify(data));
  await db.insert(integration_links).values({ integrationId, data: sealed, updatedAt: new Date() })
    .onDuplicateKeyUpdate({ set: { data: sealed, updatedAt: new Date() } });
}

// How many of the devices answered on the local network on the last read
export async function saveLinkCounts(integrationId: number, local: number, total: number) {
  await db.insert(integration_links).values({ integrationId, data: encrypt(JSON.stringify(memory.get(integrationId) ?? {})), local, total, updatedAt: new Date() })
    .onDuplicateKeyUpdate({ set: { local, total } });
}

// The small devices behind a hub or gateway are counted apart, by their radio
const radios = shared("device radios", () => new Map<number, LinkCount["radios"]>());
export function countLinks(integrationId: number, devices: Pick<Device, "via" | "radio">[]): LinkCount {
  const found: NonNullable<LinkCount["radios"]> = {};
  for (const { radio } of devices) if (radio) found[radio] = (found[radio] ?? 0) + 1;
  radios.set(integrationId, found);
  return { local: devices.filter(d => d.via === "local").length, total: devices.length, radios: found };
}

export async function linkCounts(): Promise<Map<number, LinkCount>> {
  const rows = await db.select({ id: integration_links.integrationId, local: integration_links.local, total: integration_links.total }).from(integration_links);
  return new Map(rows.map(r => [r.id, { local: r.local, total: r.total, radios: radios.get(r.id) }]));
}

export async function forgetLinks(integrationId: number) {
  memory.delete(integrationId);
  radios.delete(integrationId);
  await db.delete(integration_links).where(eq(integration_links.integrationId, integrationId));
}

// Devices that just failed to answer locally are read through the cloud for a few minutes before being tried again,
// so a device that is asleep (battery) or out of reach doesn't slow every read down
const failed = ((globalThis as { __tiberiusLocalFailed?: Map<string, number> }).__tiberiusLocalFailed ??= new Map());
const RETRY = 5 * 60_000;
export const triedRecently = (integrationId: number, deviceId: string) => (failed.get(`${integrationId}:${deviceId}`) ?? 0) > Date.now() - RETRY;
export function localResult(integrationId: number, deviceId: string, ok: boolean) {
  if (ok) failed.delete(`${integrationId}:${deviceId}`);
  else failed.set(`${integrationId}:${deviceId}`, Date.now());
}
