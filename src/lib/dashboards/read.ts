import { loadDevices } from "@/lib/integrations";
import { devices as hubDevices } from "@/lib/integrations/hub";
import { getIntegration } from "@/lib/integrations/store";
import type { Device, IntegrationDevices, IntegrationSummary } from "@/lib/integrations/types";
import type { DeviceEntry, DeviceMap } from "./entities";
import { readPeople } from "./people";
import { PEOPLE, refKey, type EntityRef } from "./types";

// As the device hub has it (kept current by pushes and polling); read only when the hub has nothing yet
async function read(id: number): Promise<IntegrationDevices | null> {
  const held = hubDevices(id);
  if (held) return held;
  const i = await getIntegration(id);
  return i ? loadDevices(i) : null;
}

// What a wall screen gets of a device: what its cards show. Its link needs no sign-in, so addresses, accounts, ids and
// the device's report stay here
export function forScreen(integration: IntegrationSummary, device: Device): DeviceEntry {
  const { id, number, provider, name } = integration;
  return { integration: { id, number, provider, name, method: "", status: integration.status, statusMessage: null, checkedAt: null }, device: { ...device, details: [], ip: undefined, report: undefined, speakers: undefined } };
}

// The devices the entities belong to, and nothing else
export async function readDevices(refs: EntityRef[]): Promise<{ devices: DeviceMap; failed: Record<number, string> }> {
  const wanted = new Set(refs.map(refKey));
  const ids = new Set(refs.map(r => r.integrationId)), someone = ids.delete(PEOPLE);
  const [people, ...results] = await Promise.all([someone ? readPeople() : null, ...[...ids].map(read)]);
  const map: DeviceMap = {}, failed: Record<number, string> = {};
  for (const r of results) {
    if (!r) continue;
    if (r.error) {
      failed[r.integration.id] = r.integration.name;
      // Never read yet: offline, not "Not found"
      for (const ref of refs) if (ref.integrationId === r.integration.id) map[refKey(ref)] = {
        integration: r.integration, device: { id: ref.deviceId, name: r.integration.name, kind: "other", online: false, controls: [], readings: [], details: [] },
      };
    }
    for (const device of r.devices) {
      const key = `${r.integration.id}:${device.id}`;
      if (wanted.has(key)) map[key] = { integration: r.integration, device };
    }
  }
  for (const [key, e] of Object.entries(people?.devices ?? {})) if (wanted.has(key)) map[key] = e;
  return { devices: map, failed };
}
