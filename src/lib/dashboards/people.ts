import { getDateTimePrefs } from "@/lib/datetime-server";
import { formatRecent } from "@/lib/datetime";
import { live, sendToSignedIn, sse } from "@/lib/live";
import { shared } from "@/lib/shared";
import { onPeople, listPeople } from "@/lib/location/people";
import type { Person } from "@/lib/location/people-types";
import { listZones } from "@/lib/location/zones";
import type { Zone } from "@/lib/location/zone-types";
import type { Device, IntegrationSummary } from "@/lib/integrations/types";
import type { DeviceMap } from "./entities";
import { PEOPLE, type OnMap } from "./types";

// People (Location → People) on dashboards. For the cards each one is a device of an integration numbered PEOPLE, so a tile, a list
// or a picture shows them like anything else. They are never in the device hub: where someone was is not kept in the history
export interface PeopleNow { devices: DeviceMap; onMap: OnMap[] }

const integration = { id: PEOPLE, number: PEOPLE, provider: "people", name: "People", method: "", status: "connected", statusMessage: null, checkedAt: null } as unknown as IntegrationSummary;

// Home counts first, then the smallest zone they are in: a room of the city is more exact than the city
function placeOf(p: Person, zones: Zone[]): { name: string; where: NonNullable<Device["person"]>["where"]; since: string } | null {
  const [z] = zones.filter(z => p.at.some(a => a.zone === z.id)).sort((a, b) => Number(b.home) - Number(a.home) || a.radius - b.radius);
  if (z) return { name: z.name, where: z.home ? "home" : "zone", since: p.at.find(a => a.zone === z.id)!.since };
  return p.left ? { name: "Away", where: "away", since: p.left } : null;
}

export async function readPeople(): Promise<PeopleNow> {
  const [people, zones, prefs] = await Promise.all([listPeople(), listZones(), getDateTimePrefs()]);
  return {
    devices: Object.fromEntries(people.map(p => {
      const at = placeOf(p, zones);
      const device: Device = {
        id: String(p.id), name: p.name, kind: "person", online: true, controls: [], readings: [], details: [],
        person: { state: at ? `${at.name} · ${formatRecent(at.since, prefs)}` : "Not known yet", where: at?.where ?? null },
      };
      return [`${PEOPLE}:${p.id}`, { integration, device }];
    })),
    onMap: people.flatMap(p => p.position ? [{ id: p.id, name: p.name, latitude: p.position.latitude, longitude: p.position.longitude }] : []),
  };
}

// Someone moved: the open dashboards and the wall screens that show people. A wall screen's link needs no sign-in, so it gets
// only the people on its cards, and positions only for a map that shows them
const told = shared("people told", () => ({ last: "" }));
async function send() {
  const now = await readPeople(), text = JSON.stringify(now);
  if (text === told.last) return;
  told.last = text;
  sendToSignedIn("people", now);
  for (const k of live.kiosks) {
    const devices = Object.fromEntries(Object.entries(now.devices).filter(([key]) => k.devices.has(key)));
    if (k.peopleMap || Object.keys(devices).length) k.send(sse("people", { devices, onMap: k.peopleMap ? now.onMap : [] }));
  }
}
export const watchPeople = () => onPeople(() => { send().catch(err => console.error(`[people] dashboards not told: ${err instanceof Error ? err.message : err}`)); });
