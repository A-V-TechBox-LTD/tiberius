// What a wall screen may reach: only what its dashboard shows, and of a device only what the card on it works with
import { isMediaKey, PLAY_FOUND } from "@/lib/integrations/media";
import { powerSwitchesOf } from "@/lib/integrations/state";
import type { Device, DeviceControl, IntegrationSummary } from "@/lib/integrations/types";
import { resolve } from "./entities";
import type { Dashboard } from "./store";
import { buttonsOf, inMenu, onDeviceCard, sliderOf, switchOf } from "./styles";
import { entityKey, planRefs, refKey, refsOf, type Card, type EntityRef } from "./types";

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
    // The outlet that is placed itself, or what the menu of a device has
    case "floorplan": return switchOf(shown)?.key === control.key || (r.control === control.key && control.type === "button") || onDeviceCard(device, control) || inMenu(device, control)
      || (!!device.media && control.key === PLAY_FOUND) || (!!device.screen && (control.key === "ui:on" || control.key === "ui:off"));
    default: return false;
  }
}

export const kioskAllows = (d: Dashboard, integrationId: number, device: Device, control: DeviceControl) =>
  d.layout.pages.some(p => p.cards.some(c => refsOf(c, d.plans).some(r => r.integrationId === integrationId && r.deviceId === device.id && works(c, r, integrationId, device, control))));

// A camera's video, its picture, a touch on a display's screen, a vacuum's map or Spotify's search ("integrationId:deviceId"), only for a card that shows it
const SHOWN = { live: ["camera"], snapshot: ["camera", "device"], screen: ["camera"], map: ["vacuum"], songs: ["media"] } satisfies Record<string, Card["type"][]>;
export function kioskDevice(d: Dashboard, device: string, use: keyof typeof SHOWN): EntityRef | null {
  const types: Card["type"][] = SHOWN[use];
  return d.layout.pages.flatMap(p => p.cards).find(c => types.includes(c.type) && c.entity && refKey(c.entity) === device)?.entity
    ?? (use === "map" ? null : (d.plans ?? []).flatMap(planRefs).find(r => refKey(r) === device)) ?? null;
}

// The scenes it can start: those of its buttons, and those on its floorplans
export const scenesOf = (d: Dashboard) => new Set([...d.layout.pages.flatMap(p => p.cards), ...(d.plans ?? []).flatMap(p => p.items)].flatMap(x => x.sceneId ? [x.sceneId] : []));
