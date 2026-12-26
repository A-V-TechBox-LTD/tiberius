"use client";

import { createContext, useContext } from "react";
import { putBack, withSwitch } from "@/components/integrations/device-ui";
import type { DeviceMap } from "@/lib/dashboards/entities";
import type { Series } from "@/lib/dashboards/samples";
import type { Weather } from "@/lib/integrations/types";
import { refKey, type EntityRef, type OnMap } from "@/lib/dashboards/types";
import type { SavedPlan } from "@/lib/floorplan/types";
import type { Zone } from "@/lib/location/zone-types";
import type { Device, DeviceControl } from "@/lib/integrations/types";
import type { Videos } from "./use-videos";

type Target = Pick<EntityRef, "integrationId" | "deviceId">;

// What cards need from where they are shown: the editor (signed in, cards inert while arranging, so they need no disabled look) or a wall screen
// (its dashboard's token)
export interface Dash {
  devices: DeviceMap;
  setDevice: (target: Target, change: (d: Device) => Device) => void;   // shown at once, before the device answers
  run: (target: Target, key: string, label: string, value?: boolean | number | string, valueLabel?: string) => Promise<boolean>;
  runScene: (id: number) => Promise<void>;
  scenes: { id: number; name: string }[];
  camera: (target: Target) => { live: string; picture: string };
  touch: (target: Target) => string;       // where a touch on a display's screen goes, with ?device=
  videos: Videos;                         // the cameras that play video now
  vacuumMap: (target: Target) => string;   // the map's address, with ?device=
  image: (id: number) => string;
  plans: SavedPlan[] | null;              // the floorplans; null: not read yet
  planImage: (plan: number, id: number) => string;
  series: Record<string, Series>;         // "entityKey@hours"
  weather: { data: Weather | null; error?: string } | undefined;
  zones: Zone[];
  onMap: OnMap[];                         // where people are, for a map that shows them
  songs: (target: Target) => string;      // Spotify's search, with its query begun
  editing: boolean;
  still?: boolean;                        // a small preview: a camera shows one picture, not its video
  href: ((target: Target) => string) | null;
}

export const DashContext = createContext<Dash | null>(null);
export function useDash() {
  const d = useContext(DashContext);
  if (!d) throw new Error("useDash outside a dashboard");
  return d;
}

// A switch turned at once on screen, then on the device; put back if the device refused
export async function setSwitch(dash: Dash, target: Target, c: Extract<DeviceControl, { type: "switch" }>, on: boolean) {
  const before = dash.devices[refKey(target as EntityRef)]?.device;
  if (!before) return;
  dash.setDevice(target, d => withSwitch(d, c.key, on));
  if (!await dash.run(target, c.key, c.label, on)) dash.setDevice(target, d => putBack(d, before, c.key));
}

export async function setNumber(dash: Dash, target: Target, c: Extract<DeviceControl, { type: "number" }>, value: number, valueLabel: string) {
  const before = dash.devices[refKey(target as EntityRef)]?.device;
  if (!before) return;
  dash.setDevice(target, d => ({ ...d, controls: d.controls.map(x => x.key === c.key ? { ...c, value } : x) }));
  if (!await dash.run(target, c.key, c.label, value, valueLabel)) dash.setDevice(target, d => putBack(d, before, c.key));
}
