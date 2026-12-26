"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { deviceHref, runControl } from "@/components/integrations/device-ui";
import type { PeopleNow } from "@/lib/dashboards/people";
import { withPeople, type DeviceMap } from "@/lib/dashboards/entities";
import { refKey, type EntityRef } from "@/lib/dashboards/types";
import type { SavedPlan } from "@/lib/floorplan/types";
import type { IntegrationDevices } from "@/lib/integrations/types";
import { useLive } from "@/lib/live-client";
import type { Area } from "@/lib/location/area-types";
import type { Zone } from "@/lib/location/zone-types";
import type { Dash } from "./context";

export interface HomeContext { scenes: { id: number; name: string }[]; zones: Zone[]; people: PeopleNow; plans: SavedPlan[] | null }

// The home as the dashboard editor and a floorplan's page show it to who is signed in: every device as it is now, the
// scenes, zones and people, and the areas
export function useHome() {
  const [all, setDevices] = useState<DeviceMap>({});   // without people: those come with the context
  const [context, setContext] = useState<HomeContext>({ scenes: [], zones: [], people: { devices: {}, onMap: [] }, plans: null });
  const devices = useMemo(() => withPeople(all, context.people.devices), [all, context.people.devices]);
  const [areas, setAreas] = useState<Area[]>([]);

  const readDevices = useCallback(() => {
    fetch("/api/management/devices").then(async r => {
      if (!r.ok) throw new Error();
      const { groups } = await r.json() as { groups: IntegrationDevices[] };
      setDevices(all => {
        const map: DeviceMap = {};
        for (const g of groups) for (const device of g.devices) map[`${g.integration.id}:${device.id}`] = { integration: g.integration, device };
        // An integration that can't be read now keeps its devices
        const failed = new Set(groups.filter(g => g.error && !g.devices.length).map(g => g.integration.id));
        for (const [key, e] of Object.entries(all)) if (failed.has(e.integration.id)) map[key] ??= e;
        return map;
      });
    }).catch(() => toast.error("The devices couldn't be read"));
  }, []);
  const readContext = useCallback(() => { fetch("/api/management/dashboards/context").then(async r => { if (r.ok) setContext(await r.json()); }).catch(() => {}); }, []);
  useEffect(() => {
    readDevices();
    readContext();
    fetch("/api/location/areas").then(r => r.json()).then(j => setAreas(j.areas ?? [])).catch(() => {});
  }, [readDevices, readContext]);
  // The live stream opened again after a break: read once for what was missed
  useLive("connected", () => { readDevices(); readContext(); });
  useLive("people", people => setContext(c => ({ ...c, people })));
  useLive("floorplan", readContext);
  // Changes as they happen (the device hub, over the live stream)
  useLive("devices", m => setDevices(all => {
    const next = { ...all };
    for (const device of m.devices) next[`${m.integration.id}:${device.id}`] = { integration: m.integration, device };
    return next;
  }));
  return { devices, setDevices, context, areas };
}

// What cards and a floorplan do with those devices, through the API of who is signed in
export function signedInDash(devices: DeviceMap, setDevices: React.Dispatch<React.SetStateAction<DeviceMap>>, context: HomeContext) {
  const of = (id: number, what: string, deviceId: string) => `/api/management/integrations/${id}/${what}?device=${encodeURIComponent(deviceId)}`;
  return {
    devices, scenes: context.scenes, zones: context.zones, onMap: context.people.onMap, plans: context.plans,
    setDevice: (t, change) => setDevices(d => { const k = refKey(t as EntityRef); return d[k] ? { ...d, [k]: { ...d[k], device: change(d[k].device) } } : d; }),
    run: async (t, key, label, value, valueLabel) => {
      const e = devices[refKey(t as EntityRef)];
      return e ? runControl(e.integration, e.device, key, label, value, valueLabel) : false;
    },
    camera: t => ({ live: of(t.integrationId, "live", t.deviceId), picture: of(t.integrationId, "snapshot", t.deviceId) }),
    touch: t => of(t.integrationId, "screen", t.deviceId),
    vacuumMap: t => of(t.integrationId, "map", t.deviceId),
    songs: t => `/api/management/integrations/${t.integrationId}/songs?`,
    planImage: (plan, id) => `/api/management/floorplans/${plan}/images/${id}`,
    href: t => deviceHref(devices[refKey(t)]?.integration.number ?? 0, t.deviceId),
  } satisfies Partial<Dash>;
}
