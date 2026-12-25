import version from "../../../version.json";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { listScenes } from "@/lib/automations/scenes";
import { getDateTimePrefs } from "@/lib/datetime-server";
import { listZones } from "@/lib/location/zones";
import { mayOpen } from "./access";
import { readPeople } from "./people";
import { forScreen, readDevices } from "./read";
import { dashboardByToken, type Dashboard } from "./store";
import { isMediaKey, PLAY_FOUND } from "@/lib/integrations/media";
import { powerSwitchesOf } from "@/lib/integrations/state";
import type { Device, DeviceControl, IntegrationSummary } from "@/lib/integrations/types";
import { resolve } from "./entities";
import { buttonsOf, onDeviceCard, sliderOf, switchOf } from "./styles";
import { entityKey, layoutRefs, refKey, refsOf, type Card, type EntityRef } from "./types";

// The dashboard a wall screen's request is about, only for who may open it: at a local address on the internal network, or
// signed in. Each request may only reach what that dashboard shows.
export async function kioskDashboard(params: Promise<{ token: string }>): Promise<Dashboard | NextResponse> {
  if (!await mayOpen(await headers())) return NextResponse.json({ error: "Sign in to use this dashboard" }, { status: 401 });
  const d = await dashboardByToken((await params).token);
  return d ?? NextResponse.json({ error: "This dashboard isn't there any more" }, { status: 404 });
}

// Whether this card has the control to press on it: only what the card itself works with, never what it only shows (a
// gauge, a graph, a line in a list), and nothing else of its device (a camera's siren, a restart)
function works(c: Card, r: EntityRef, integrationId: number, device: Device, control: DeviceControl): boolean {
  const whole = !r.control && !r.reading;
  const shown = resolve(r, { [refKey(r)]: { integration: { id: integrationId } as IntegrationSummary, device } });
  switch (c.type) {
    case "tile": return (!!c.parts?.includes("toggle") && switchOf(shown)?.key === control.key)
      || (!!c.parts?.some(p => p === "slider" || p === "presets") && sliderOf(shown)?.key === control.key)
      || (!!c.parts?.includes("buttons") && buttonsOf(shown).some(b => b.key === control.key));
    case "device": return onDeviceCard(device, control);
    case "button": return c.action === "press" ? r.control === control.key && control.type === "button"
      : c.action === "toggle" && control.type === "switch" && (whole ? powerSwitchesOf(device).some(s => s.key === control.key) : r.control === control.key);
    case "entities": case "picture": return switchOf(shown)?.key === control.key;
    case "thermostat": return !!c.entity && entityKey(r) === entityKey(c.entity) && r.control === control.key && control.type === "number";
    case "media": return whole && (isMediaKey(control.key) || control.key === PLAY_FOUND);
    case "camera": return !!device.screen && (control.key === "ui:on" || control.key === "ui:off");
    default: return false;
  }
}

export const kioskAllows = (d: Dashboard, integrationId: number, device: Device, control: DeviceControl) =>
  d.layout.pages.some(p => p.cards.some(c => refsOf(c).some(r => r.integrationId === integrationId && r.deviceId === device.id && works(c, r, integrationId, device, control))));

// A camera's video, its picture, a touch on a display's screen, a vacuum's map or Spotify's search ("integrationId:deviceId"), only for a card that shows it
const SHOWN = { live: ["camera"], snapshot: ["camera", "device"], screen: ["camera"], map: ["vacuum"], songs: ["media"] } satisfies Record<string, Card["type"][]>;
export function kioskDevice(d: Dashboard, device: string, use: keyof typeof SHOWN): EntityRef | null {
  const types: Card["type"][] = SHOWN[use];
  return d.layout.pages.flatMap(p => p.cards).find(c => types.includes(c.type) && c.entity && refKey(c.entity) === device)?.entity ?? null;
}

// Whether a map shows people: without one, no position leaves for the screen
export const showsPeople = (cards: Card[]) => cards.some(c => c.type === "map" && c.people);

export const kioskBy = (d: Dashboard) => `Dashboard: ${d.name}`;

// What a wall screen shows: the layout, the state of its devices (changes then come over its event stream) and how dates
// and times are written
export async function kioskState(d: Dashboard) {
  const cards = d.layout.pages.flatMap(p => p.cards);
  const sceneIds = new Set(cards.flatMap(c => c.sceneId ? [c.sceneId] : []));
  const [{ devices, failed }, scenes, zones, prefs, people] = await Promise.all([
    readDevices(layoutRefs(d.layout)),
    sceneIds.size ? listScenes() : [],
    cards.some(c => c.type === "map") ? listZones() : [],
    getDateTimePrefs(),
    showsPeople(cards) ? readPeople() : null,
  ]);
  return {
    version: version.version, name: d.name, layout: d.layout, zones, prefs, failed, onMap: people?.onMap ?? [],
    devices: Object.fromEntries(Object.entries(devices).map(([key, e]) => [key, forScreen(e.integration, e.device)])),
    scenes: scenes.filter(s => sceneIds.has(s.id)).map(s => ({ id: s.id, name: s.name })),
  };
}
