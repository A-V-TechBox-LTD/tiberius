"use client";

import { useCallback, useEffect, useState } from "react";
import { mergeDevices, useLive } from "@/lib/live-client";
import type { Device, IntegrationDevices } from "@/lib/integrations/types";
import { deviceKey } from "@/lib/location/area-types";

async function fetchGroups(): Promise<IntegrationDevices[] | null> {
  const res = await fetch("/api/management/devices", { cache: "no-store" }).catch(() => null);
  const json = res?.ok ? await res.json().catch(() => null) as { groups?: IntegrationDevices[] } | null : null;
  return json?.groups ?? null;
}

// Every integration's devices for a page (Home, Devices, Areas): read when it opens and after the live stream comes
// back, then changed as the devices change. A read that fails keeps what is shown; unread: there is nothing to show
// because it failed. change() works on the device as it is by then, so a late answer never undoes another change.
export function useDeviceGroups() {
  const [groups, setGroups] = useState<IntegrationDevices[] | null>(null);
  const [failed, setFailed] = useState(false);

  const read = useCallback(async () => {
    const fresh = await fetchGroups();
    if (fresh) setGroups(fresh);
    setFailed(!fresh);
    return !!fresh;
  }, []);
  useEffect(() => {
    let live = true;
    fetchGroups().then(g => { if (!live) return; if (g) setGroups(g); setFailed(!g); });
    return () => { live = false; };
  }, []);

  useLive("devices", m => setGroups(gs => gs && gs.map(g => g.integration.id === m.integration.id
    ? { ...g, integration: m.integration, devices: mergeDevices(g.devices, m.devices), error: m.error } : g)));
  useLive("connected", () => { read(); });

  const change = useCallback((integrationId: number, deviceId: string, f: (d: Device) => Device) => setGroups(gs => gs && gs.map(g =>
    g.integration.id === integrationId ? { ...g, devices: g.devices.map(d => d.id === deviceId ? f(d) : d) } : g)), []);

  return { groups, unread: failed && !groups, read, change };
}

// An area's devices as they are now: found (by key), and how many can't be read (their integration doesn't answer).
// One that its integration no longer has is in neither
export function areaDevices(keys: string[], groups: IntegrationDevices[]) {
  const all = new Map(groups.flatMap(g => g.devices.map(device => [deviceKey(g.integration.id, device.id), { integration: g.integration, device }] as const)));
  const down = new Set(groups.filter(g => g.error || g.integration.status !== "connected").map(g => String(g.integration.id)));
  const missing = keys.filter(k => !all.has(k) && down.has(k.slice(0, k.indexOf(":"))));
  return { items: keys.flatMap(k => all.get(k) ?? []), missing };
}
