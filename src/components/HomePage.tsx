"use client";

import { createElement, useMemo, useState } from "react";
import Link from "next/link";
import { CloudOff, House, Lightbulb, TriangleAlert, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import { EmptyState } from "@/components/ui/empty-state";
import { RowsSkeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { WeatherIcon } from "@/components/dashboards/weather-icons";
import { CATEGORIES, DeviceIcon, statesOf } from "@/components/integrations/DeviceCard";
import { DevicesUnread, deviceHref, onlySwitch, toggle, type DeviceItem, type DeviceUpdate } from "@/components/integrations/device-ui";
import { runSavedScene } from "@/components/automations/scene-run";
import { sceneIcon } from "@/lib/automations/scene-icons";
import type { Scene } from "@/lib/automations/scene-types";
import { mediaStateText } from "@/lib/integrations/media";
import { attentionOf, attentionText, isNetworkClient, isOn, powerSwitchesOf, stateText, trackedOf } from "@/lib/integrations/state";
import { formatPower, type Device } from "@/lib/integrations/types";
import { areaIcon, deviceKey, type Area } from "@/lib/location/area-types";
import { areaDevices, useDeviceGroups } from "@/lib/use-device-groups";
import { Pack } from "@/components/Pack";
import { HomePicker, type HomeChoice } from "@/components/HomePicker";
import { pageTitle } from "@/lib/ui-conventions";
import { cn } from "@/lib/utils";

const ORDER = CATEGORIES.flatMap(c => c.kinds);
const reading = (d: Device, label: RegExp) => d.online ? d.readings.find(r => label.test(r.label) && !/device|battery|cpu|chip/i.test(r.label)) : undefined;
// A door or leak sensor that also measures temperature is not climate: its own state comes first
const isClimate = (d: Device) => d.kind === "sensor" && !!reading(d, /temperature/i) && !statesOf(d).length;
// What a home should tell about by itself: something left open, or a leak, smoke, gas. Not motion or a person in view
const WARNS = /door|window|contact|leak|water|smoke|gas|carbon|tamper/i;
const warns = (d: Device) => d.online && d.kind !== "camera" && trackedOf(d).some(r => WARNS.test(`${r.key} ${r.label}`) && attentionOf(r));

// The home's power now: the devices that meter themselves, or a meter that sees more than all of them (the mains)
function powerNow(all: Device[]): number | null {
  const metered = all.filter(d => d.online && d.power !== undefined);
  if (!metered.length) return null;
  const [own, meters] = [metered.filter(d => powerSwitchesOf(d).length), metered.filter(d => !powerSwitchesOf(d).length)];
  return Math.max(own.reduce((n, d) => n + d.power!, 0), ...meters.map(d => d.power!));
}

// What a device's row says on the right, before its switch
function valueOf(d: Device): { text: string; tone?: string } | null {
  if (!d.online) return { text: "Offline", tone: "text-destructive" };
  if (d.media) return { text: d.media.title || mediaStateText(d.media) };
  if (powerSwitchesOf(d).length > 1) return { text: `${powerSwitchesOf(d).filter(c => c.on).length} of ${powerSwitchesOf(d).length} on` };
  const position = d.kind === "cover" ? d.controls.find(c => c.type === "number" && /(:position|^percent_control(_\d)?)$/.test(c.key)) : undefined;
  if (position?.type === "number" && position.value !== null) return { text: position.value <= position.min ? "Closed" : position.value >= position.max ? "Open" : `${Math.round((position.value - position.min) / ((position.max - position.min) || 1) * 100)}% open` };
  const temperature = isClimate(d) && reading(d, /temperature/i);
  if (temperature) return { text: [temperature.value, reading(d, /humidity/i)?.value].filter(Boolean).join(" · ") };
  const state = trackedOf(d).find(r => attentionOf(r)) ?? trackedOf(d)[0];
  if (state) return { text: stateText(state), tone: attentionOf(state) ? "text-warning" : undefined };
  return d.power !== undefined && isOn(d) ? { text: formatPower(d.power) } : null;
}

// Home: the state of the house in one line (weather, lights, power, what needs a look) with the scenes, then a card per
// area with its devices; a single switch works in place, everything else is on the device's page
export function HomePage({ areas, scenes, choice }: { areas: Area[]; scenes: Scene[]; choice: HomeChoice }) {
  const { groups, unread, read, change } = useDeviceGroups();
  const [running, setRunning] = useState<number | null>(null);

  const items = useMemo(() => new Map((groups ?? []).flatMap(g => g.devices.map(device => [deviceKey(g.integration.id, device.id), { integration: g.integration, device }] as const))), [groups]);
  const update = (x: DeviceItem): DeviceUpdate => f => change(x.integration.id, x.device.id, f);

  const all = [...items.values()];
  const outside = all.find(x => x.device.weather), weather = outside?.device.weather;   // the Weather integration, when added
  const lights = all.filter(x => x.device.kind === "light" && isOn(x.device)).length;
  const power = powerNow(all.map(x => x.device));
  const warnings = all.filter(x => warns(x.device));
  const offline = all.filter(x => !x.device.online).length;
  const alert = [...(warnings.length > 2 ? [`${warnings.length} need a look`] : warnings.map(x => attentionText(x.device))), offline ? `${offline} offline` : null].filter(Boolean).join(" · ");
  const shown = areas.map(area => ({ area, items: area.devices.flatMap(k => items.get(k) ?? []) })).filter(a => a.items.length);
  const silent = !shown.length && areas.some(a => areaDevices(a.devices, groups ?? []).missing.length > 0);   // there are rooms, but nothing in them answers
  const placed = new Set(areas.flatMap(a => a.devices));
  const loose = [...items].filter(([k, x]) => !placed.has(k) && !x.device.weather && !isNetworkClient(x.device)).length;

  async function run(s: Scene) {
    setRunning(s.id);
    await runSavedScene(s.id, s.name);
    setRunning(null);
  }

  return (
    <>
      {/* The picker keeps its place at the end of the title's line; what stands between them takes more lines when it needs to */}
      <div className="mb-4 flex items-start gap-2 max-sm:flex-wrap">
        <h1 className={cn(pageTitle, "mr-2 max-sm:flex-1")}>Home</h1>
        <HomePicker {...choice} className="shrink-0 sm:order-last" />
        <div className="flex min-h-9 min-w-0 flex-1 flex-wrap items-center gap-2 max-sm:basis-full">
          {weather && <Pill href={hrefOf(outside!)} icon={<WeatherIcon code={weather.now.code} day={weather.now.day} className="h-3.5 w-3.5" />}>{Math.round(weather.now.temperature)}° outside</Pill>}
          {groups && lights > 0 && <Pill icon={<Lightbulb className="h-3.5 w-3.5" />}>{lights} light{lights === 1 ? "" : "s"} on</Pill>}
          {power !== null && <Pill icon={<Zap className="h-3.5 w-3.5" />}>{formatPower(power)}</Pill>}
          {alert && <Pill alert href={warnings.length + offline === 1 ? hrefOf(warnings[0] ?? all.find(x => !x.device.online)!) : "/management/devices"} icon={<TriangleAlert className="h-3.5 w-3.5 shrink-0" />}>{alert}</Pill>}
          {scenes.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
              {scenes.map(s => {
                const Icon = sceneIcon(s.icon);
                return <Button key={s.id} size="sm" variant="outline" onClick={() => run(s)} loading={running === s.id} disabled={running !== null}><Icon className="mr-1.5 h-4 w-4 text-brand" />{s.name}</Button>;
              })}
            </div>
          )}
        </div>
      </div>

      {unread ? <DevicesUnread onRetry={read} />
        : !groups ? <RowsSkeleton rows={4} boxed />
        : shown.length ? (
          <Pack steady className="gap-3" cards={shown.map(({ area, items: list }) => ({ key: String(area.id), wide: Math.min(4, Math.ceil(list.length / 5)), node: <AreaCard area={area} items={list} update={update} /> }))} />
        )
        : silent ? <EmptyState icon={CloudOff} title="Your devices aren't answering" description="They show here as soon as their integrations answer." action={<Link href="/management/integrations" className={buttonVariants()}>Integrations</Link>} />
        : <EmptyState icon={House} title="Your rooms go here" description="Put your devices in areas and they show here, live." action={<Link href="/location/areas" className={buttonVariants()}>Areas</Link>} />}
      {groups && shown.length > 0 && loose > 0 && <Link href="/location/areas" className="mt-3 inline-block text-sm text-muted-foreground hover:text-foreground hover:underline">{loose} device{loose === 1 ? "" : "s"} in no area</Link>}
    </>
  );
}

const hrefOf = (x: DeviceItem) => deviceHref(x.integration.number, x.device.id);

function Pill({ icon, alert, href, children }: { icon: React.ReactNode; alert?: boolean; href?: string; children: React.ReactNode }) {
  const look = cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm", alert ? "bg-destructive/12 text-destructive" : "bg-muted text-muted-foreground");
  return href ? <Link href={href} className={cn(look, alert ? "hover:bg-destructive/20" : "hover:text-foreground")}>{icon}<span className="wrap-break-word">{children}</span></Link> : <span className={look}>{icon}{children}</span>;
}

// One area: its climate beside its name (that sensor then needs no row), then its devices, lights first
function AreaCard({ area, items, update }: { area: Area; items: DeviceItem[]; update: (item: DeviceItem) => DeviceUpdate }) {
  const climate = items.find(x => isClimate(x.device));
  const rows = items.filter(x => x !== climate && x.device.kind !== "remote")
    .sort((a, b) => ORDER.indexOf(a.device.kind) - ORDER.indexOf(b.device.kind) || a.device.name.localeCompare(b.device.name));
  return (
    <section className="ui-card @container rounded-xl border border-edge bg-card px-3.5 py-2.5 shadow-xs">
      <div className="flex items-center gap-2.5 pb-1">
        <Link href={`/location/areas/${area.number}`} className="flex min-w-0 flex-1 items-center gap-2.5 font-medium hover:underline">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-brand">{createElement(areaIcon(area.icon), { className: "h-4 w-4" })}</span>
          <span className="min-w-0 wrap-break-word">{area.name}</span>
        </Link>
        {climate && <Link href={hrefOf(climate)} className="shrink-0 text-sm text-muted-foreground tabular-nums hover:text-foreground">{valueOf(climate.device)!.text}</Link>}
      </div>
      <div className="gap-x-8 @xl:columns-2 @4xl:columns-3 @7xl:columns-4">
      {rows.map(x => {
        const d = x.device, sw = d.online ? onlySwitch(d) : undefined, value = valueOf(d);
        return (
          <div key={deviceKey(x.integration.id, d.id)} className="flex min-h-9 break-inside-avoid items-center gap-2.5">
            <Link href={hrefOf(x)} className="group flex min-w-0 flex-1 items-center gap-2.5 py-1 text-sm">
              <span className={cn("shrink-0", isOn(d) ? "text-brand" : "text-muted-foreground")}><DeviceIcon device={d} /></span>
              <span className="min-w-0 flex-1 wrap-break-word group-hover:underline">{d.name}</span>
              {value && <span className={cn("max-w-[50%] text-right text-xs wrap-break-word tabular-nums", value.tone ?? "text-muted-foreground")}>{value.text}</span>}
            </Link>
            {sw && <Switch checked={sw.on} onCheckedChange={on => toggle(x, sw.key, on, update(x))} aria-label={`${d.name}: ${sw.label}`} />}
          </div>
        );
      })}
      </div>
    </section>
  );
}
