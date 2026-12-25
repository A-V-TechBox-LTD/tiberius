"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronRight, CloudOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Switch } from "@/components/ui/switch";
import { ListTile } from "@/components/ui/inset-list";
import { ViaChip } from "@/components/integrations/StatusPill";
import { PROVIDER_ICONS } from "@/lib/integrations/icons";
import { DEVICE_KINDS, formatPower, type Device, type IntegrationSummary } from "@/lib/integrations/types";
import { isNetworkClient, powerSwitchesOf, stateText, switchesOf, whereOf } from "@/lib/integrations/state";

// A device with the integration it comes from: one row of the Devices page
export interface DeviceItem { integration: IntegrationSummary; device: Device }

export const failed = (msg: string) => toast.error(msg, { duration: 15000, closeButton: true });

// One page per device: the integration's number, then the device's own id
export function deviceHref(integrationNumber: number, deviceId: string) {
  return `/user/management/devices/${integrationNumber}-${encodeURIComponent(deviceId)}`;
}

export { countOf, isOn, powerSwitchesOf, stateText, switchesOf } from "@/lib/integrations/state";

// The one switch a list row can show inline (single-switch devices)
export const onlySwitch = (d: Device) => { const s = powerSwitchesOf(d); return s.length === 1 ? s[0] : undefined; };

// A sensor's main state (door Open/Closed, motion…): what a list row or card shows where a switch would go
export const stateOf = (d: Device) => d.readings.find(r => r.track && r.group !== "diagnostic");

// Runs one control; returns false (after a toast) when the platform refused it
export async function runControl(integration: IntegrationSummary, device: Device, key: string, label: string, value?: boolean | string | number, valueLabel?: string) {
  const res = await fetch(`/api/management/integrations/${integration.id}/action`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ deviceId: device.id, deviceName: device.name, key, label, value, valueLabel }),
  }).catch(() => null);
  if (res?.ok) return true;
  failed((await res?.json().catch(() => null))?.error ?? "The device didn't respond");
  return false;
}

export function withSwitch(d: Device, key: string, on: boolean): Device {
  return { ...d, controls: d.controls.map(c => c.key === key && c.type === "switch" ? { ...c, on } : c) };
}

// A control the device refused goes back to how it was; the device's other controls keep what they have by now
export function putBack(now: Device, before: Device, key: string): Device {
  const was = before.controls.find(c => c.key === key);
  return was ? { ...now, controls: now.controls.map(c => c.key === key ? was : c) } : now;
}

// Turns a switch at once on screen, then on the device; put back if the device refused (returns false)
export type DeviceUpdate = (f: (d: Device) => Device) => void;
export async function toggle(item: DeviceItem, key: string, on: boolean, update: DeviceUpdate) {
  const c = switchesOf(item.device).find(x => x.key === key);
  if (!c) return false;
  update(d => withSwitch(d, key, on));
  const ok = await runControl(item.integration, item.device, key, c.label, on);
  if (!ok) update(d => putBack(d, item.device, key));
  return ok;
}

// The short state under a device's name in a list
export function summaryOf(d: Device) {
  if (!d.online) return "Offline";
  if (isNetworkClient(d)) return whereOf(d) ?? d.model ?? "Network client";
  const parts: string[] = [];
  // The network's own hardware: what it is and how many are connected to it
  if (d.kind === "network") {
    const clients = d.readings.find(r => r.key === "clients")?.value, networks = d.id === "wifi" ? switchesOf(d) : [];
    if (networks.length) return `${networks.filter(c => c.on).length} of ${networks.length} on`;
    return [d.model?.replace(/^UniFi (?=.)/, "") ?? DEVICE_KINDS.network, clients && `${clients} client${clients === "1" ? "" : "s"}`, d.power !== undefined && formatPower(d.power)].filter(Boolean).join(" · ");
  }
  if (d.power !== undefined) parts.push(formatPower(d.power));
  const s = powerSwitchesOf(d);
  if (s.length > 1) parts.push(`${s.filter(c => c.on).length} of ${s.length} on`);
  parts.push(DEVICE_KINDS[d.kind]);
  return parts.join(" · ");
}

// A list row: the device opens its page; a single switch works in place, a sensor shows its state
export function DeviceRow({ item, onChange }: { item: DeviceItem; onChange: DeviceUpdate }) {
  const { integration, device } = item;
  const sw = onlySwitch(device);
  const state = !powerSwitchesOf(device).length && device.online ? stateOf(device) : undefined;
  return (
    <div className="inset-row flex w-full items-center gap-3 pl-4 transition-colors hover:bg-accent/60">
      <ListTile icon={PROVIDER_ICONS[integration.provider]} />
      <span className="inset-row-body flex min-h-11 min-w-0 flex-1 items-center gap-2 py-2 pr-4">
        <Link href={deviceHref(integration.number, device.id)} className="min-w-0 flex-1">
          <span className="block wrap-break-word">{device.name}</span>
          <span className={`flex items-center gap-1.5 text-[0.8125rem] ${device.online ? "text-muted-foreground" : "text-destructive"}`}>
            {!isNetworkClient(device) && <ViaChip device={device} />}<span className="wrap-break-word">{summaryOf(device)}</span>
          </span>
        </Link>
        {sw && device.online
          ? <Switch checked={sw.on} onCheckedChange={on => toggle(item, sw.key, on, onChange)} aria-label={`${device.name}: ${sw.label}`} />
          : <Link href={deviceHref(integration.number, device.id)} tabIndex={-1} aria-hidden className="flex shrink-0 items-center gap-1 text-muted-foreground">{state && <span className="text-sm">{stateText(state)}</span>}<ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground/50" /></Link>}
      </span>
    </div>
  );
}

// In place of a page's devices when they couldn't be read (Tiberius didn't answer)
export function DevicesUnread({ onRetry }: { onRetry: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  return <EmptyState icon={CloudOff} title="Couldn't read the devices" description="Tiberius didn't answer." action={<Button size="sm" variant="outline" loading={busy} onClick={async () => { setBusy(true); await onRetry(); setBusy(false); }}>Try again</Button>} />;
}
