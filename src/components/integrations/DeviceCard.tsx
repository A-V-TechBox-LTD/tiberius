"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Blinds, Box, Cctv, CloudSun, DoorClosed, DoorOpen, Lightbulb, MonitorSmartphone, Power, Radar, Radio, Router, Thermometer, Bot, Music, Tv, UserRound } from "lucide-react";
import { BlindsOpen, SocketUk } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Range } from "@/components/ui/range";
import { Switch } from "@/components/ui/switch";
import { ViaChip } from "@/components/integrations/StatusPill";
import { deviceHref, putBack, runControl, summaryOf, withSwitch } from "@/components/integrations/device-ui";
import { attentionOf, firstButtons, isLight, isNetworkClient, isOpenCover, powerSwitchesOf, shownValue, trackedOf } from "@/lib/integrations/state";
import { pressLook } from "./press-icons";
import { mediaStateText, sendMedia } from "@/lib/integrations/media";
import { pictureError } from "@/components/integrations/LiveView";
import { MediaArt, MediaButtons } from "@/components/integrations/MediaPlayer";
import { formatPower, type Device, type DeviceControl, type DeviceKind, type IntegrationSummary } from "@/lib/integrations/types";
import { Fit } from "@/components/dashboards/Fit";
import { cn } from "@/lib/utils";

type NumberDef = Extract<DeviceControl, { type: "number" }>;

// The sections of an integration's page, in this order (a section shows only when it has devices)
export const CATEGORIES: { title: string; kinds: DeviceKind[] }[] = [
  { title: "Lights", kinds: ["light"] },
  { title: "Switches and plugs", kinds: ["switch", "plug"] },
  { title: "Covers", kinds: ["cover"] },
  { title: "Sensors", kinds: ["sensor"] },
  { title: "Cameras", kinds: ["camera"] },
  { title: "Displays", kinds: ["display"] },
  { title: "Vacuums", kinds: ["vacuum"] },
  { title: "Media players", kinds: ["media"] },
  { title: "Remotes", kinds: ["remote"] },
  { title: "Network", kinds: ["network"] },
  { title: "People", kinds: ["person"] },
  { title: "Other", kinds: ["other"] },
];

const tracked = trackedOf;
// The states a sensor is there for (a door, a leak, motion), all right or not: they come before what else it measures
export const statesOf = (d: Device) => tracked(d).filter(r => attentionOf(r) !== null);
const reading = (d: Device, label: RegExp) => d.readings.find(r => label.test(r.label) && !/device|battery|cpu|chip/i.test(r.label));
const battery = (d: Device) => d.readings.find(r => /^battery( level)?$/i.test(r.label));
const sliderOf = (d: Device, key: RegExp) => d.controls.find((c): c is NumberDef => c.type === "number" && key.test(c.key));
// The card's icon: what the device is (a door sensor shows its door open or closed)
const KIND_ICONS = { light: Lightbulb, plug: SocketUk, switch: Power, cover: Blinds, sensor: Radar, camera: Cctv, remote: Radio, vacuum: Bot, media: Music, display: Tv, network: Router, person: UserRound, other: Box, client: MonitorSmartphone, open: DoorOpen, closed: DoorClosed, climate: Thermometer };
export const kindIcon = (kind: DeviceKind) => KIND_ICONS[kind];
export function DeviceIcon({ device: d }: { device: Device }) {
  const door = tracked(d).find(r => /door|window|contact/i.test(`${r.key} ${r.label}`));
  const climate = d.kind === "sensor" && !statesOf(d).length && reading(d, /temperature/i);
  const Icon = d.weather ? CloudSun : KIND_ICONS[door ? (attentionOf(door) ? "open" : "closed") : climate ? "climate" : isNetworkClient(d) ? "client" : isLight(d) ? "light" : d.kind];
  return isOpenCover(d) ? <BlindsOpen className="h-4 w-4" /> : <Icon className="h-4 w-4" />;
}

// "Socket 1" → "1", "USB 1" stays: the short name beside a small switch
const shortLabel = (label: string) => label.replace(/^(socket|outlet|switch|relay|channel|output)\s+/i, "") || label;

// The switches a card shows as large buttons: outlets, and whatever has several
export function bigSwitches(d: Device) {
  const switches = powerSwitchesOf(d);
  return d.online && !d.media && (d.kind === "plug" || switches.length > 1) ? switches : [];
}

// How a card reaches its device: from Tiberius's own pages (the defaults), or from a dashboard on a wall screen (its kiosk API)
export type CardAccess = {
  run: (d: Device, key: string, label: string, value?: boolean | number | string, valueLabel?: string) => Promise<boolean>;
  picture: (d: Device) => string;
  href: ((d: Device) => string) | null;
};

// One device as a card, by what it is: its one or two most used controls work in place, everything else is on its page
// (the whole card is a link there). Used on an integration's page and on dashboards.
export function DeviceCard({ integration, device: d, onChange, access, className }: {
  integration: IntegrationSummary; device: Device; onChange: (d: Device) => void; access?: CardAccess; className?: string;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [drag, setDrag] = useState<number | null>(null);   // where the slider is held now: the number follows it
  const run: CardAccess["run"] = access?.run ?? ((dev, key, label, value, valueLabel) => runControl(integration, dev, key, label, value, valueLabel));
  const href = access ? access.href?.(d) : deviceHref(integration.number, d.id);
  const switches = powerSwitchesOf(d);
  const off = !d.online;
  // The device as it is now, for an answer that comes later
  const latest = useRef(d);
  useEffect(() => { latest.current = d; });

  async function press(c: DeviceControl) {
    setBusy(c.key);
    await run(d, c.key, c.label);
    setBusy(null);
  }
  // Turned at once on screen, then on the device; put back if the device refused
  async function toggle(c: Extract<DeviceControl, { type: "switch" }>, on: boolean) {
    onChange(withSwitch(d, c.key, on));
    if (!await run(d, c.key, c.label, on)) onChange(putBack(latest.current, d, c.key));
  }
  async function slide(c: NumberDef, value: number) {
    onChange({ ...d, controls: d.controls.map(x => x.key === c.key ? { ...c, value } : x) });
    if (!await run(d, c.key, c.label, value, shownValue(c, value))) onChange(putBack(latest.current, d, c.key));
  }

  // What the card shows on the right of the name, and below it
  const brightness = d.kind === "light" ? sliderOf(d, /bright/i) : undefined;
  const position = d.kind === "cover" ? sliderOf(d, /(:position|^percent_control(_\d)?)$/) : undefined;
  const temperature = d.kind === "sensor" ? reading(d, /temperature/i) : undefined;
  const humidity = d.kind === "sensor" ? reading(d, /humidity/i) : undefined;
  const own = statesOf(d);
  const state = own.find(r => attentionOf(r)) ?? own[0] ?? tracked(d)[0];
  const climate = temperature && !own.length;   // measures only: the temperature is what it says
  const buttons = d.kind === "remote" || d.kind === "vacuum" ? firstButtons(d) : [];
  const percent = (c: NumberDef, value = drag ?? c.value) => value === null ? "—" : `${Math.round((value - c.min) / ((c.max - c.min) || 1) * 100)} %`;
  const media = d.online ? d.media : undefined;
  // A long state goes under the name: beside it, it would leave the name no room
  const long = !!state && state.value.length > 10;
  const switchable = switches.length === 1 || !!position || !!temperature;
  const stateBelow = d.online && !media && long && !switchable && d.kind !== "camera";
  const sub = !d.online ? summaryOf(d)
    : stateBelow ? state!.value
    : media ? [media.title, media.artist].filter(Boolean).join(" · ") || mediaStateText(media)
    : d.kind === "sensor" && (battery(d) || (temperature && !climate)) ? [...(climate ? [] : [temperature?.value, humidity?.value]), battery(d) && `Battery ${battery(d)!.value}`].filter(Boolean).join(" · ")
    : brightness ? percent(brightness)
    : position && state ? state.value
    : summaryOf(d);

  // Large buttons fill the card and say what is on: no line or icon repeats it. A lone one says the watts too: its card is
  // often half as wide, and the name needs the line
  const tiles = bigSwitches(d).length > 0, lone = switches.length === 1;
  const watts = d.power === undefined ? null : formatPower(d.power);

  const title = tiles ? <Fit>{d.name}</Fit> : d.name;

  let right: React.ReactNode = null;
  if (off) right = null;
  else if (tiles) right = <span className="flex items-center gap-1.5">{watts && !lone && <span className="text-sm font-semibold tabular-nums">{watts}</span>}<ViaChip device={d} small /></span>;
  else if (media) right = <MediaButtons media={{ ...media, supports: media.supports.filter(k => k !== "previous") }} run={(key, value, valueLabel) => sendMedia(d, key, value, valueLabel, run, f => onChange(f(latest.current)))} size="h-8 w-8" bigSize="h-9 w-9" />;
  else if (switches.length === 1) right = <Switch checked={switches[0].on} onCheckedChange={v => toggle(switches[0], v)} aria-label={`${d.name}: ${switches[0].label}`} />;
  else if (position) right = <Big value={shownValue(position, drag ?? position.value).replace(" %", "%")} unit="open" />;
  else if (climate) right = <Big value={temperature.value} unit={humidity?.value} />;
  else if (state && !stateBelow && d.kind !== "camera") right = <span className={cn("text-base font-semibold", attentionOf(state) ? "text-warning" : attentionOf(state) === false ? "text-success" : "")}>{state.value}</span>;

  return (
    <div className={cn("ui-card relative flex min-w-0 flex-col overflow-hidden rounded-xl border border-edge bg-card shadow-xs transition-colors", href && "hover:bg-accent/40", off && "opacity-75", className)}>
      {d.live && <CameraPicture url={access?.picture(d) ?? `/api/management/integrations/${integration.id}/snapshot?device=${encodeURIComponent(d.id)}`} device={d} />}
      <div className={cn("flex min-w-0 flex-col gap-2 px-3 py-2.5", tiles && "flex-1 pb-3")}>
        <div className={cn("flex items-center gap-2.5", tiles && "@container")}>
          {d.media?.artwork && !off ? <MediaArt media={d.media} className="w-10 rounded-md" />
            : !d.live && !tiles && <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-brand"><DeviceIcon device={d} /></span>}
          <span className="min-w-0 flex-1">
            {/* The whole card opens the device; its controls sit above that link */}
            {href ? <Link href={href} className={cn("leading-snug font-medium after:absolute after:inset-0 after:rounded-xl", tiles ? "block" : "line-clamp-3 wrap-break-word")}>{title}</Link> : <span className={cn("leading-snug font-medium", tiles ? "block" : "line-clamp-3 wrap-break-word")}>{title}</span>}
            {!tiles && <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
              <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", off ? "bg-destructive" : "bg-success")} />
              <span className={cn("line-clamp-2 max-w-[calc(100%-0.875rem)] min-w-0 wrap-break-word", off && "text-destructive", stateBelow && cn("font-medium", attentionOf(state!) ? "text-warning" : attentionOf(state!) === false ? "text-success" : "text-foreground"))}>{sub}</span>
              {d.live && state && <span className={cn("shrink-0 font-medium", attentionOf(state) && "text-warning")}>· {state.label} {state.value}</span>}
              <ViaChip device={d} />
            </span>}
          </span>
          {right && <span className="relative z-10 shrink-0 text-right">{right}</span>}
        </div>

        {tiles && (
          <div className="relative z-10 grid flex-1 auto-rows-fr gap-2" style={{ gridTemplateColumns: `repeat(${switches.length > 4 ? Math.min(4, Math.ceil(switches.length / 2)) : switches.length}, minmax(0, 1fr))` }}>
            {switches.map(c => <SwitchTile key={c.key} control={c} device={d} name={switches.length > 1 ? shortLabel(c.label) : undefined} watts={lone ? watts : null} onToggle={on => toggle(c, on)} />)}
          </div>
        )}
        {!off && (brightness ?? position) && <CardSlider control={(brightness ?? position)!} name={d.name} drag={drag} setDrag={setDrag} onCommit={v => slide((brightness ?? position)!, v)} />}
        {!off && buttons.length > 0 && (
          <div className={cn("relative z-10 gap-1.5", d.kind === "vacuum" ? "grid grid-cols-4" : "flex flex-wrap")}>
            {buttons.map(c => {
              const { Icon, word } = d.kind === "vacuum" ? pressLook(d.kind, c) : { Icon: undefined, word: c.label };
              return <Button key={c.key} size="sm" variant="outline" className={cn("h-7 flex-auto text-xs", d.kind === "vacuum" ? "min-w-0 px-1 max-md:px-1" : "px-2.5 max-md:px-2.5")} aria-label={c.label} loading={busy === c.key} disabled={!!busy} onClick={() => press(c)}>{Icon && <Icon aria-hidden className="mr-1 h-3.5 w-3.5 shrink-0" />}{word}</Button>;
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// One outlet (or one of several switches) as a button: the wall socket itself, lit while it is on. What is in it follows its size
function SwitchTile({ control: c, device: d, name, watts, onToggle }: { control: Extract<DeviceControl, { type: "switch" }>; device: Device; name?: string; watts: string | null; onToggle: (on: boolean) => void }) {
  const Icon = KIND_ICONS[isLight(d, c.label) ? "light" : d.kind];
  return (
    <button type="button" role="switch" aria-checked={c.on} aria-label={`${d.name}: ${c.label}`} onClick={() => onToggle(!c.on)}
      className={cn("min-h-18 min-w-0 rounded-xl border transition-colors [container-type:size] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40",
        c.on ? "border-primary bg-primary text-primary-foreground shadow-[0_0_1rem_color-mix(in_oklch,var(--color-primary)_50%,transparent)]" : "border-edge bg-muted/50 text-muted-foreground hover:bg-muted")}>
      <span className="flex h-full flex-col items-center justify-center gap-[4cqh] px-1">
        {d.kind === "plug" ? <Socket on={c.on} /> : <Icon aria-hidden className="h-[min(46cqh,60cqw)] w-auto shrink-0" />}
        <span className="flex max-w-full flex-wrap items-baseline justify-center gap-x-1.5 text-[clamp(0.75rem,min(17cqh,24cqw),1.125rem)] leading-tight">
          {name && <span className="min-w-0 text-center wrap-break-word font-semibold">{name}</span>}
          <span className="shrink-0">{c.on ? "On" : "Off"}</span>
          {watts && <span className="shrink-0 font-semibold tabular-nums">{watts}</span>}
        </span>
      </span>
    </button>
  );
}

// The face of a wall socket (three flat pins)
function Socket({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 48 48" fill="currentColor" aria-hidden className={cn("h-[min(56cqh,72cqw)] w-auto shrink-0 rounded-[22%]", on ? "bg-white text-[color-mix(in_oklch,var(--color-primary)_55%,black)]" : "bg-foreground/10")}>
      <rect x="20.5" y="9" width="7" height="13" rx="1.6" /><rect x="8" y="28" width="13" height="7" rx="1.6" /><rect x="27" y="28" width="13" height="7" rx="1.6" />
    </svg>
  );
}

function Big({ value, unit }: { value: string; unit?: string }) {
  return <span className="whitespace-nowrap"><span className="text-lg font-bold tabular-nums">{value}</span>{unit && <span className="text-xs text-muted-foreground"> {unit}</span>}</span>;
}

// A bar to drag (brightness, position): sent once when released
function CardSlider({ control: c, name, drag, setDrag, onCommit }: { control: NumberDef; name: string; drag: number | null; setDrag: (v: number | null) => void; onCommit: (v: number) => void }) {
  const commit = () => {
    if (drag === null) return;
    const v = drag;
    setDrag(null);
    if (v !== c.value) onCommit(v);
  };
  return (
    <Range
      aria-label={`${name}: ${c.label}`}
      min={c.min} max={c.max} step={c.step}
      value={drag ?? c.value ?? c.min}
      onChange={e => setDrag(Number(e.target.value))}
      onPointerUp={commit} onPointerCancel={() => setDrag(null)} onKeyUp={commit} onBlur={commit}
      className="relative z-10 w-full"
    />
  );
}

// A camera's picture on its card, fetched again every 10 s (the device page plays it live); it fills the card's free height
function CameraPicture({ url: base, device }: { url: string; device: Device }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!device.online) return;
    let gone = false;
    let current: string | null = null, missed = 0;
    const load = async () => {
      const res = await fetch(`${base}&t=${Date.now()}`, { cache: "no-store" }).catch(() => null);
      if (gone) return;
      if (!res?.ok) { const why = await pictureError(res); if (!gone && (++missed > 1 || !current)) setError(why); return; }   // one missed picture keeps the last
      const next = URL.createObjectURL(await res.blob());
      if (current) URL.revokeObjectURL(current);
      current = next;
      missed = 0;
      setUrl(next);
      setError(null);
    };
    load();
    const timer = setInterval(load, 10_000);
    return () => { gone = true; clearInterval(timer); if (current) URL.revokeObjectURL(current); };
  }, [base, device.online]);
  // A camera picture through Tiberius; not a logo or icon, so no BrandMark
  // eslint-disable-next-line @next/next/no-img-element
  return url && !error ? <img src={url} alt={`Picture from ${device.name}`} className="aspect-video min-h-0 w-full flex-1 bg-muted object-cover" /> : <div className="flex aspect-video min-h-0 w-full flex-1 items-center justify-center overflow-hidden bg-muted p-3 text-center text-xs text-muted-foreground">{device.online && error}</div>;
}
