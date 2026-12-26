"use client";

import dynamic from "next/dynamic";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { CameraOff, Droplets, Minus, Plus, Search, Speaker, Wind } from "lucide-react";
import { wmo } from "@/components/dashboards/weather-icons";
import { Range } from "@/components/ui/range";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem } from "@/components/ui/select";
import { SelectTrigger as PlayerTrigger } from "@radix-ui/react-select";
import { SongSearch } from "@/components/integrations/SongSearch";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { useDateTime } from "@/components/DateTimeProvider";
import { DeviceCard, bigSwitches } from "@/components/integrations/DeviceCard";
import { CameraView } from "@/components/integrations/CameraView";
import { ScreenView } from "@/components/integrations/ScreenView";
import { VacuumMap } from "@/components/integrations/VacuumMap";
import { MediaArt, MediaButtons, MediaProgress, MediaVolume } from "@/components/integrations/MediaPlayer";
import { MEDIA_LABELS, PLAY_FOUND, mediaStateText, mediaTitle, sendMedia, startSong } from "@/lib/integrations/media";
import { colorOf, entityAlerting, numberShown, resolve, splitNumber, type Resolved } from "@/lib/dashboards/entities";
import { alignOf, entityKey, graphRefs, planOf, refKey, refsOf, ruleOf, type Card, type EntityRef, type OnMap, type Part } from "@/lib/dashboards/types";
import { buttonsOf, presetsOf, sliderOf, switchOf, type NumberDef } from "@/lib/dashboards/styles";
import { attentionOf, powerSwitchesOf } from "@/lib/integrations/state";
import { pressLook } from "@/components/integrations/press-icons";
import type { Song } from "@/lib/integrations/types";
import type { AlertRule } from "@/lib/integrations/state";
import { formatWeekday } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import { Plan } from "@/components/floorplan/Plan";
import { CardIcon } from "./icons";
import { GaugeArc, LineChart } from "./charts";
import { Fit, FitList, FitRow, Scaled } from "./Fit";
import { setNumber, setSwitch, useDash, type Dash } from "./context";

const MapView = dynamic(() => import("./MapView").then(m => m.MapView), { ssr: false, loading: () => <div className="h-full w-full bg-muted" /> });

// Loaded when first opened; it draws cards itself
const PlanMenu = dynamic(() => import("@/components/floorplan/PlanMenu").then(m => m.PlanMenu), { ssr: false });

const NOBODY: OnMap[] = [];

// The card's frame: sizes inside follow its own size (container query units), so a card reads the same in the
// editor and on a wall screen of any size. A colour tints it lightly; text keeps the text colours.
// Each card sets one font size from its width and height, so that its content fills it, and everything inside is in em.
// Parts that a small card has no room for are left out (the @container variants), never cut off.
function Shell({ color, className, children }: { color?: string | null; className?: string; children: React.ReactNode }) {
  return (
    <div
      className={cn("ui-card relative flex h-full [container-type:size] min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-edge bg-card shadow-xs", className)}
      style={color ? { background: `color-mix(in oklch, ${color} 16%, var(--color-card))` } : undefined}
    >
      {children}
    </div>
  );
}

// A switch the size of its card: small ones keep room for the name
const SWITCH = "[zoom:0.7] [@container(min-width:11rem)]:[zoom:1] [@container(min-width:20rem)_and_(min-height:6rem)]:[zoom:1.4]";
// In a list the rows share the height, so the switch follows how tall the card is for its number of lines
const LIST_SWITCH = [
  [3, "[zoom:0.7] [@container(min-width:11rem)_and_(min-height:6rem)]:[zoom:1] [@container(min-width:20rem)_and_(min-height:9rem)]:[zoom:1.4]"],
  [5, "[zoom:0.7] [@container(min-width:11rem)_and_(min-height:9rem)]:[zoom:1] [@container(min-width:20rem)_and_(min-height:14rem)]:[zoom:1.4]"],
  [8, "[zoom:0.7] [@container(min-width:11rem)_and_(min-height:14rem)]:[zoom:1] [@container(min-width:20rem)_and_(min-height:22rem)]:[zoom:1.4]"],
  [Infinity, "[zoom:0.7] [@container(min-width:11rem)_and_(min-height:22rem)]:[zoom:1] [@container(min-width:20rem)_and_(min-height:36rem)]:[zoom:1.4]"],
] as const;

const pad = "p-[clamp(0.1875rem,min(4cqi,7cqh),0.875rem)]";

function IconBubble({ card, r, color, className, onPress, label }: { card: Card; r: Resolved; color: string | null; className?: string; onPress?: () => void; label?: string }) {
  const Tag = onPress ? "button" : "span";
  return (
    <Tag {...(onPress ? { type: "button" as const, onClick: onPress, "aria-label": label, "data-touch": true } : {})}
      className={cn("flex aspect-square w-[min(2.4em,84cqh,84cqi)] shrink-0 items-center justify-center rounded-full", className)}
      style={{ background: color ?? "var(--color-muted)", color: color ? "white" : "var(--color-muted-foreground)" }}>
      <CardIcon icon={card.icon} resolved={r} className="h-1/2 w-1/2" />
    </Tag>
  );
}

const target = (ref: EntityRef) => ({ integrationId: ref.integrationId, deviceId: ref.deviceId });
const shown = (c: NumberDef, v: number | null) => { const n = numberShown(c, v); return n === null ? "—" : `${n}${c.unit ? ` ${c.unit}` : ""}`; };

// drag: where it is held now, for the number beside it too
function Slider({ c, dash, ref_, name, drag, setDrag }: { c: NumberDef; dash: Dash; ref_: EntityRef; name: string; drag: number | null; setDrag: (v: number | null) => void }) {
  const commit = () => {
    if (drag === null) return;
    const v = drag;
    setDrag(null);
    if (v !== c.value) setNumber(dash, target(ref_), c, v, shown(c, v));
  };
  return (
    <Range aria-label={`${name}: ${c.label}`} min={c.min} max={c.max} step={c.step} value={drag ?? c.value ?? c.min}
      onChange={e => setDrag(Number(e.target.value))} onPointerUp={commit} onPointerCancel={() => setDrag(null)} onKeyUp={commit} onBlur={commit}
      className="w-full [--range:max(1.6em,1.125rem,min(1.5rem,22cqh))]" />
  );
}

// A tile too low for a slider or buttons under the name has the first of them beside it
const LOW = "[@container(max-height:3.25rem)]:flex-row [@container(max-height:3.25rem)]:items-center";
// How tall each part is in the tile's text size, with its gap
const PART_EM: Record<Exclude<Part, "toggle">, number> = { slider: 2, buttons: 2.3, presets: 2.3, graph: 4.4 };
// A part after the first is left out where the tile, at its smallest text, has no room for it (rem, class)
const LEFT_OUT = [
  [4, "[@container(max-height:4rem)]:hidden"], [5, "[@container(max-height:5rem)]:hidden"], [6, "[@container(max-height:6rem)]:hidden"],
  [7, "[@container(max-height:7rem)]:hidden"], [8, "[@container(max-height:8rem)]:hidden"], [Infinity, "[@container(max-height:9rem)]:hidden"],
] as const;

// "Partly open · 40 %", "On · 64 W"; a meter's watts also when its own switch is off
function tileState(r: Resolved, slider: NumberDef | null) {
  if (r.entry && !r.online) return "Offline";
  if (r.control || r.reading || !r.entry) return r.state;
  const d = r.entry.device;
  if (d.kind === "cover" && slider?.value != null && slider.value > slider.min && slider.value < slider.max) return `${r.state} · ${shown(slider, slider.value)}`;
  return r.on !== null && d.power ? `${r.state} · ${Math.round(d.power * 10) / 10} W` : r.state;
}

function TileCard({ card, dash }: { card: Card; dash: Dash }) {
  const r = resolve(card.entity, dash.devices);
  const color = colorOf(card, r);
  const name = card.name || r.name;
  const sw = switchOf(r), slider = sliderOf(r), buttons = buttonsOf(r), presets = presetsOf(slider);
  const [drag, setDrag] = useState<number | null>(null);
  const level = drag ?? slider?.value ?? null;
  const has: Record<Part, boolean> = { toggle: !!sw, slider: !!slider, buttons: buttons.length > 0, presets: presets.length > 0, graph: !!card.graphOf };
  // An offline device has nothing to press; the editor still shows what the card has
  const parts = (card.parts ?? []).filter(p => has[p] && (r.online || dash.editing || p === "graph"));
  const under = parts.filter((p): p is Exclude<Part, "toggle"> => p !== "toggle");
  const ref = card.entity!;
  const center = alignOf(card) === "center", extra = under.length > 0;
  const toggle = parts.includes("toggle") && sw && r.online ? () => setSwitch(dash, target(ref), sw, !sw.on) : undefined;
  const state = drag !== null && slider ? shown(slider, drag) : tileState(r, slider);
  const stateClass = cn(r.attention && "font-medium text-warning", r.entry && !r.online && "text-destructive");
  const head = card.look === "window" ? 4.2 : card.look === "value" ? 3.6 : 2.4;
  const tall = (n: number) => under.slice(0, n).reduce((sum, p) => sum + PART_EM[p], head);
  const units = tall(under.length), hours = card.hours ?? 24;
  const row = "flex min-w-0 shrink-0 gap-[0.4em] [&>*]:min-w-0 [&>*]:flex-1";

  const part = (p: Exclude<Part, "toggle">) => {
    if (p === "slider") return <Slider c={slider!} dash={dash} ref_={ref} name={name} drag={drag} setDrag={setDrag} />;
    if (p === "graph") return <LineChart className="w-full flex-1 text-left" hours={hours} series={[{ name, unit: slider?.unit ?? r.unit, points: dash.series[`${entityKey(card.graphOf!)}@${hours}`] ?? [], color: color ?? undefined }]} />;
    if (p === "presets") return presets.map(x => (
      <PressButton key={x.label} label={x.label} onPress={() => setNumber(dash, target(ref), slider!, x.value, shown(slider!, x.value))} />
    ));
    const looks = buttons.map(b => pressLook(r.entry?.device.kind, b));
    const all = buttons.map((b, n) => <PressButton key={b.key} label={b.label} {...looks[n]} row={looks.every(l => l.Icon)} onPress={() => dash.run(target(ref), b.key, b.label)} />);
    return looks.every(l => l.Icon) ? <FitRow className="flex gap-[0.4em] [&>*]:min-w-0 [&>*]:flex-1">{all}</FitRow> : all;
  };
  const switchControl = parts.includes("toggle") && sw && (
    <Switch data-part="toggle" checked={sw.on} disabled={!r.online} onCheckedChange={toggle} aria-label={`${name}: ${sw.label}`}
      className={cn(SWITCH, "[@container(max-width:6.5rem)]:hidden [@container(max-height:1.75rem)]:hidden", center && !card.look && "[@container(max-aspect-ratio:3/2)_and_(max-height:6.5rem)]:hidden")} />
  );

  // Centred on a card that isn't much wider than tall: the icon above the name. Otherwise side by side. The icon also
  // switches, so a card too small for the switch still works; the smallest cards are the icon alone.
  return (
    <Shell color={color}>
      <div style={{ "--wide": `${Math.min(30, 78 / units).toFixed(1)}cqh`, "--tall": `${Math.min(12, 78 / (units + (card.look ? 0 : 2.3))).toFixed(1)}cqh` } as React.CSSProperties}
        className={cn("flex min-h-0 flex-1 flex-col justify-center gap-[0.4em] text-[clamp(0.625rem,min(6.4cqi,var(--wide)),1.75rem)]", pad, extra && !card.look && LOW,
          center && !card.look && "[@container(max-aspect-ratio:3/2)]:text-[clamp(0.625rem,min(9.5cqi,var(--tall)),1.75rem)]")}>
        {card.look === "window" ? (
          <>
            <BlindWindow open={slider && level !== null ? (level - slider.min) / (slider.max - slider.min) : r.attention ? 1 : 0} />
            <div className="flex min-w-0 shrink-0 items-center justify-between gap-[0.6em] leading-tight [@container(max-height:3rem)]:hidden">
              <Fit className="font-semibold">{name}</Fit>
              <span className={cn("shrink-0 tabular-nums text-muted-foreground", stateClass)}>{r.online && slider ? shown(slider, level) : state}</span>
            </div>
          </>
        ) : card.look === "value" ? (
          <div className={cn("flex min-w-0 shrink-0 flex-col gap-[0.2em] leading-tight", center && "items-center text-center")}>
            <Fit className="text-muted-foreground [@container(max-height:2.5rem)]:hidden">{name}</Fit>
            <Fit className={cn("text-[2em] leading-none font-bold tabular-nums", stateClass)}>{r.online && slider ? shown(slider, level) : state}</Fit>
          </div>
        ) : (
          <div className={cn("flex min-w-0 items-center gap-[0.6em]", extra && "[@container(max-height:3.25rem)]:max-w-1/2 [@container(max-height:3.25rem)]:shrink-0", center && "justify-center [@container(max-aspect-ratio:3/2)]:flex-col [@container(max-aspect-ratio:3/2)]:gap-[0.35em] [@container(max-aspect-ratio:3/2)]:text-center")}>
            <IconBubble card={card} r={r} color={color} onPress={toggle} label={sw ? `${name}: ${sw.label}` : undefined} />
            <span className={cn("min-w-0 max-w-full leading-tight", extra && "[@container(max-height:3.25rem)_and_(max-width:12rem)]:hidden", "[@container(max-width:4.5rem)]:hidden [@container(max-height:1.75rem)]:hidden", !center && "flex-1", center && "[@container(max-aspect-ratio:3/2)_and_(max-height:4rem)]:hidden")}>
              <Fit className="font-semibold">{name}</Fit>
              <Fit className={cn("text-[0.85em] text-muted-foreground", stateClass)}>{state}</Fit>
            </span>
            {switchControl}
          </div>
        )}
        {under.map((p, n) => (
          <div key={p} data-part={p} className={cn(p === "graph" ? "flex min-h-0 min-w-0 flex-1 flex-col" : cn(row, "[@container(max-height:3.25rem)]:flex-1"), n > 0 && LEFT_OUT.find(([rem]) => tall(n + 1) * 0.625 + 0.4 <= rem)![1])}>{part(p)}</div>
        ))}
      </div>
    </Shell>
  );
}

// A window with its blind as far down as it is now
function BlindWindow({ open }: { open: number }) {
  return (
    <div aria-hidden className="relative min-h-0 flex-1 overflow-hidden rounded-[0.5em] border border-edge bg-gradient-to-b from-sky-300 to-sky-100">
      <span className="absolute inset-y-0 left-1/2 w-[0.2em] -translate-x-1/2 bg-white/80" />
      <span className="absolute inset-x-0 top-0 bg-[repeating-linear-gradient(to_bottom,var(--color-zinc-400)_0_0.5em,var(--color-zinc-500)_0.5em_0.6em)] blind-in" style={{ height: `${Math.round((1 - open) * 100)}%` }} />
    </div>
  );
}

// Its name fitted. Buttons that all have an icon (`row`) share one text size (FitRow), and have only the icon where the
// words don't fit
function PressButton({ label, word = label, Icon, row, onPress }: { label: string; word?: string; Icon?: React.ElementType; row?: boolean; onPress: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" aria-label={label} disabled={busy} onClick={async () => { setBusy(true); await onPress(); setBusy(false); }}
      className={cn("flex h-[1.9em] items-center justify-center rounded-[0.5em] border border-edge bg-background/60 px-[0.3em] leading-none transition-colors hover:bg-accent disabled:cursor-default", busy && "opacity-60")}>
      {/* The icon goes with the word's size, so that on a small card both still fit */}
      <span className={cn("flex min-w-0 max-w-full items-center gap-[0.35em]", row ? "text-[length:var(--fit,0.85em)] group-data-tight/fit:text-[0.85em]" : "text-[0.85em]")}>
        {Icon && <Icon aria-hidden className="h-[1.1em] w-[1.1em] shrink-0" />}
        {row ? <span data-text className="min-w-0 truncate font-medium group-data-tight/fit:hidden">{word}</span> : <Fit className="font-medium">{word}</Fit>}
      </span>
    </button>
  );
}

function ButtonCard({ card, dash }: { card: Card; dash: Dash }) {
  const [busy, setBusy] = useState(false);
  const scene = card.action === "scene" ? dash.scenes.find(s => s.id === card.sceneId) : undefined;
  const r = resolve(card.action === "scene" ? undefined : card.entity, dash.devices);
  const color = card.action === "scene" ? (card.color && card.color !== "state" ? colorOf(card, r) : null) : colorOf(card, r);
  const name = card.name || (card.action === "scene" ? scene?.name ?? (card.sceneId ? "Not found" : "Choose a scene") : r.name);
  const switches = r.control?.type === "switch" ? [r.control] : !r.control && !r.reading && r.entry ? powerSwitchesOf(r.entry.device) : [];

  async function press() {
    if (dash.editing || busy) return;
    setBusy(true);
    if (card.action === "scene" && card.sceneId) await dash.runScene(card.sceneId);
    else if (card.action === "press" && card.entity && r.control?.type === "button") await dash.run(target(card.entity), r.control.key, r.control.label);
    else if (card.action === "toggle" && card.entity && switches.length) {
      const on = !switches.some(s => s.on);
      for (const s of switches) await setSwitch(dash, target(card.entity), s, on);
    }
    setBusy(false);
  }
  return (
    <Shell color={color}>
      <button type="button" data-touch onClick={press} disabled={card.action === "none"} aria-label={name}
        className={cn("flex min-h-0 flex-1 flex-col items-center justify-center gap-[0.35em] text-center text-[clamp(0.625rem,min(11cqi,14cqh),3rem)] leading-tight transition-opacity disabled:cursor-default [@container(min-aspect-ratio:2/1)]:flex-row [@container(min-aspect-ratio:2/1)]:gap-[0.6em] [@container(min-aspect-ratio:2/1)]:text-left [@container(min-aspect-ratio:2/1)]:text-[clamp(0.625rem,min(8cqi,28cqh),3rem)]", pad, busy && "opacity-60")}>
        <span className="flex aspect-square w-[min(3em,84cqh,84cqi)] shrink-0 items-center justify-center rounded-full"
          style={{ background: color ?? "var(--color-muted)", color: color ? "white" : "var(--color-muted-foreground)" }}>
          {card.action === "scene" && !card.icon ? <SparkleIcon /> : <CardIcon icon={card.icon} resolved={r} className="h-1/2 w-1/2" />}
        </span>
        <span className="min-w-0 max-w-full [@container(max-width:3rem)]:hidden [@container(max-height:1.75rem)]:hidden [@container(max-aspect-ratio:2/1)_and_(max-height:3.5rem)]:hidden">
          <Fit className="font-semibold">{name}</Fit>
          {card.action !== "scene" && <Fit className={cn("text-[0.8em] text-muted-foreground [@container(max-aspect-ratio:2/1)_and_(max-height:4.5rem)]:hidden", r.attention && "text-warning")}>{r.entry && !r.online ? "Offline" : r.state}</Fit>}
        </span>
      </button>
    </Shell>
  );
}
function SparkleIcon() { return <CardIcon icon="sparkles" resolved={resolve(undefined, {})} className="h-1/2 w-1/2" />; }

function EntitiesCard({ card, dash }: { card: Card; dash: Dash }) {
  const list = card.entities ?? [];
  const lines = list.length + (card.name ? 1 : 0);
  const switchSize = LIST_SWITCH.find(([most]) => lines <= most)![1];
  // The rows share the card's height; more than fit scroll
  return (
    <Shell>
      <FitList className={cn("flex min-h-0 flex-1 flex-col overflow-y-auto [scrollbar-width:thin]", pad)} fontSize={`clamp(0.5625rem, min(6cqi, ${(46 / Math.max(lines, 1)).toFixed(1)}cqh), 1.375rem)`}>
        {card.name && <p data-text className={cn("shrink-0 py-[0.15em] text-[1.1em] leading-tight font-semibold", alignOf(card) === "center" && "text-center")}>{card.name}</p>}
        {!list.length && <p className="text-sm text-muted-foreground">Choose devices for this list</p>}
        {list.map(ref => {
          const r = resolve(ref, dash.devices);
          const sw = switchOf(r);
          const color = colorOf({ color: "state" }, r);
          const alert = entityAlerting(ref, ruleOf(card), dash.devices);
          return (
            <div key={entityKey(ref)} className="flex min-h-[1.6em] flex-[1_0_auto] items-center gap-[0.6em] py-[0.1em] leading-tight">
              <span style={{ color: color ?? "var(--color-muted-foreground)" }}><CardIcon resolved={r} className="h-[1.2em] w-[1.2em]" /></span>
              <span data-text className="min-w-0 flex-1">{card.name && r.entry && r.name.startsWith(`${card.name} `) && r.entry.device.name === card.name ? r.name.slice(card.name.length + 1) : r.name}</span>
              {sw && r.online
                ? <Switch checked={sw.on} onCheckedChange={v => setSwitch(dash, target(ref), sw, v)} aria-label={`${r.name}: ${sw.label}`} className={switchSize} />
                : <span data-text className={cn("min-w-0 shrink-0 text-right tabular-nums text-muted-foreground", r.entry?.device.person ? cn("max-w-3/5", r.state.length < 18 && "whitespace-nowrap") : "max-w-2/5", (alert || r.attention) && "font-medium text-warning", r.entry && !r.online && "text-destructive")}>{r.entry && !r.online ? "Offline" : r.state}</span>}
            </div>
          );
        })}
      </FitList>
    </Shell>
  );
}

// The number as the device writes it ("1.2 kW"), where the graph and the gauge count in watts
const asWritten = (r: Resolved) => r.reading && r.number !== null ? splitNumber(r.state) : r;

function SensorCard({ card, dash }: { card: Card; dash: Dash }) {
  const r = resolve(card.entity, dash.devices);
  const color = colorOf(card, r);
  const off = !!r.entry && !r.online, now = asWritten(r);
  const hours = card.hours ?? 24;
  const graph = card.graph !== false;
  const points = card.entity ? dash.series[`${entityKey(card.entity)}@${hours}`] ?? [] : [];
  return (
    <Shell>
      <div className={cn("flex min-h-0 flex-1 flex-col justify-center gap-[0.25em]", pad, alignOf(card) === "center" && "items-center text-center",
        // The name and value fill a card without a graph (or too low for it: the graph is left out)
        graph ? "text-[clamp(0.625rem,min(6.5cqi,9cqh),1.75rem)] [@container(max-height:5rem)]:text-[clamp(0.625rem,min(9cqi,22cqh),2rem)]" : "text-[clamp(0.625rem,min(9cqi,22cqh),3rem)]")}>
        <div className="flex max-w-full items-center gap-[0.4em] leading-tight text-muted-foreground [@container(max-height:2.25rem)]:hidden">
          <span style={color ? { color } : undefined}><CardIcon icon={card.icon} resolved={r} className="h-[1.2em] w-[1.2em]" /></span>
          <Fit>{card.name || r.name}</Fit>
        </div>
        <Fit className="text-[2.3em] font-bold leading-none tabular-nums [@container(max-height:2.25rem)]:text-[min(60cqh,26cqi)]">
          {off ? <span className="text-destructive">Offline</span> : now.number === null || now.number === undefined ? r.state : now.number}{!off && now.number !== null && now.unit && <span className="ml-1 text-[0.45em] font-medium text-muted-foreground">{now.unit}</span>}
        </Fit>
        {graph && <div data-part="graph" className="flex min-h-0 w-full flex-1 flex-col [@container(max-height:5rem)]:hidden"><LineChart className="w-full flex-1 text-left" hours={hours} series={[{ name: card.name || r.name, unit: r.unit, points, color: color ?? undefined }]} /></div>}
      </div>
    </Shell>
  );
}

function HistoryCard({ card, dash }: { card: Card; dash: Dash }) {
  const hours = card.hours ?? 24;
  const series = (card.entities ?? []).map(ref => { const r = resolve(ref, dash.devices); return { name: r.name, unit: r.unit, points: dash.series[`${entityKey(ref)}@${hours}`] ?? [] }; });
  return (
    <Shell>
      <div className={cn("flex min-h-0 flex-1 flex-col gap-1", pad)}>
        <Fit className={cn("shrink-0 leading-tight text-[clamp(0.6875rem,min(4.5cqi,9cqh),1.25rem)] font-semibold", alignOf(card) === "center" && "text-center")}>{card.name || "History"}</Fit>
        {series.length ? <LineChart className="flex-1" hours={hours} series={series} /> : <p className="text-sm text-muted-foreground">Choose values for this graph</p>}
      </div>
    </Shell>
  );
}

function GaugeCard({ card, dash }: { card: Card; dash: Dash }) {
  const r = resolve(card.entity, dash.devices);
  const off = !!r.entry && !r.online, now = asWritten(r);
  return (
    <Shell>
      <div className={cn("flex min-h-0 flex-1 flex-col items-center justify-center", pad)}>
        <div className="relative w-[min(100%,132cqh)]">
          <GaugeArc value={off ? null : r.number} min={card.min ?? 0} max={card.max ?? 100} bands={card.bands} color={card.color && card.color !== "state" ? colorOf(card, r) : null} />
          <p className="absolute inset-x-0 bottom-0 text-center text-[min(17cqi,24cqh)] font-bold leading-none tabular-nums">
            {off ? <span className="text-[0.7em] text-destructive">Offline</span> : <>{now.number === null || now.number === undefined ? "—" : now.number}<span className="text-[0.5em] font-medium text-muted-foreground">{now.unit ? ` ${now.unit}` : ""}</span></>}
          </p>
        </div>
        <Fit className="w-full shrink-0 pt-[0.2em] text-center text-[clamp(0.625rem,min(8cqi,13cqh),1.75rem)] leading-tight text-muted-foreground [@container(max-height:3rem)]:hidden">{card.name || r.name}</Fit>
      </div>
    </Shell>
  );
}

function ThermostatCard({ card, dash }: { card: Card; dash: Dash }) {
  const r = resolve(card.entity, dash.devices);
  const now = card.current ? resolve(card.current, dash.devices) : null;
  const c = r.control?.type === "number" ? r.control : null;
  const [pending, setPending] = useState<number | null>(null);
  // Sent when the presses are over, whatever else changes on the dashboard meanwhile; at once when the page is left
  const latest = useRef({ dash, c, ref: card.entity }), waiting = useRef<number | null>(null);
  useEffect(() => { latest.current = { dash, c, ref: card.entity }; });
  const send = useCallback(() => {
    const { dash, c, ref } = latest.current, v = waiting.current;
    waiting.current = null;
    if (v !== null && c && ref) setNumber(dash, target(ref), c, v, shown(c, v));
  }, []);
  useEffect(() => {
    if (pending === null) return;
    waiting.current = pending;
    const t = setTimeout(() => { send(); setPending(null); }, 900);
    return () => clearTimeout(t);
  }, [pending, send]);
  useEffect(() => send, [send]);
  const value = pending ?? c?.value ?? null;
  const step = (dir: number) => c && setPending(Math.min(c.max, Math.max(c.min, (value ?? c.min) + dir * c.step)));
  const color = colorOf({ color: card.color ?? "" }, r) ?? "var(--color-primary)";
  return (
    <Shell>
      <div className={cn("flex min-h-0 flex-1 flex-col items-center justify-center gap-[0.2em] text-center text-[clamp(0.625rem,min(7cqi,11cqh),2rem)] leading-tight [@container(max-height:5rem)]:text-[clamp(0.5rem,min(8cqi,22cqh),2rem)]", pad)}>
        <Fit className="w-full shrink-0 font-semibold [@container(max-height:3rem)]:hidden">{card.name || r.entry?.device.name || r.name}</Fit>
        {c ? (
          <>
            <div className="flex w-full min-w-0 items-end justify-center gap-[0.3em]">
              <Button variant="outline" size="icon" className="h-[2.4em] w-[2.4em] shrink-0 rounded-full text-[1em]" disabled={!r.online} onClick={() => step(-1)} aria-label="Lower"><Minus className="h-1/2 w-1/2" /></Button>
              <div className="relative w-[min(60%,105cqh)] min-w-0 [@container(max-height:5rem)]:w-auto">
                <div className="[@container(max-height:5rem)]:hidden"><GaugeArc value={value === null ? null : numberShown(c, value)} min={numberShown(c, c.min) ?? 0} max={numberShown(c, c.max) ?? 100} color={color} /></div>
                <p className="absolute inset-x-0 bottom-0 whitespace-nowrap text-[1.7em] font-bold leading-none tabular-nums [@container(max-height:5rem)]:static">{value === null ? "—" : <>{splitNumber(shown(c, value)).number}<span className="text-[0.5em] font-medium text-muted-foreground"> {splitNumber(shown(c, value)).unit}</span></>}</p>
              </div>
              <Button variant="outline" size="icon" className="h-[2.4em] w-[2.4em] shrink-0 rounded-full text-[1em]" disabled={!r.online} onClick={() => step(1)} aria-label="Raise"><Plus className="h-1/2 w-1/2" /></Button>
            </div>
            {r.online ? now && <p className="shrink-0 text-[0.85em] text-muted-foreground [@container(max-height:4rem)]:hidden">Now {now.online ? now.state : "—"}</p> : <p className="shrink-0 text-[0.85em] text-destructive [@container(max-height:4rem)]:hidden">Offline</p>}
          </>
        ) : <p className="text-sm text-muted-foreground">Choose the target temperature (a number control)</p>}
      </div>
    </Shell>
  );
}

// Why a card with its device chosen has nothing to show
const missing = (card: Card, r: Resolved, otherwise: string) => !card.entity ? null : !r.entry ? "Not found" : !r.online ? "Offline" : otherwise;

function CameraCard({ card, dash }: { card: Card; dash: Dash }) {
  const r = resolve(card.entity, dash.devices);
  const urls = card.entity && r.entry?.device.live ? dash.camera(target(card.entity)) : null;
  const motion = r.entry?.device.readings.find(x => x.track && attentionOf(x) && /\d|detected|motion|person/i.test(x.value));
  return (
    <Shell className="bg-muted">
      {urls ? dash.still ? <StillPicture src={urls.picture} /> : r.entry?.device.screen ? (
        <ScreenView name={card.name || r.name} picture={urls.picture} touch={dash.touch(target(card.entity!))} power={r.entry.device.controls.filter(c => c.key === "ui:on" || c.key === "ui:off")}
          onPower={c => dash.run(target(card.entity!), c.key, c.label)} className="h-full" />
      ) : !dash.videos.playing.includes(card.id) ? <Pictures src={urls.picture} name={card.name || r.name} onPlay={() => dash.videos.play(card.id)} /> : <CameraView sharper={r.entry?.device.liveLarge} mp4={r.entry?.device.live === "mp4"} live={urls.live} picture={urls.picture} name={card.name || r.name} className="h-full rounded-none object-cover" /> : <div className="flex h-full items-center justify-center text-sm text-muted-foreground">{missing(card, r, "No live picture") ?? "Choose a camera"}</div>}
      <div className={cn("pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-black/60 to-transparent px-[0.7em] pb-[0.4em] pt-[1.5em] text-[clamp(0.625rem,min(4cqi,10cqh),1.25rem)] leading-tight text-white [@container(max-height:3rem)]:hidden", r.entry?.device.screen && "pr-12")}>
        <Fit className="font-semibold">{card.name || r.name}</Fit>
        {motion && <span className="shrink-0 rounded-full bg-warning px-[0.6em] py-[0.1em] text-[0.85em] font-medium text-black">{motion.label}: {motion.value}</span>}
      </div>
    </Shell>
  );
}

// A camera whose video doesn't play now (useVideos): its picture every few seconds; pressed, its video plays
function Pictures({ src, name, onPlay }: { src: string; name: string; onPlay: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let gone = false, held: string | null = null, missed = 0, timer: ReturnType<typeof setTimeout> | undefined;
    const next = async () => {
      const res = await fetch(`${src}&t=${Date.now()}`, { cache: "no-store", signal: AbortSignal.timeout(20_000) }).catch(() => null);
      const blob = res?.ok ? await res.blob().catch(() => null) : null;
      if (gone) return;
      if (blob) {
        if (held) URL.revokeObjectURL(held);
        held = URL.createObjectURL(blob);
        missed = 0;
        setUrl(held);
      } else missed++;
      setFailed(missed > 1 || (missed > 0 && !held));   // one missed picture keeps the last
      timer = setTimeout(next, 5_000);
    };
    next();
    return () => { gone = true; clearTimeout(timer); if (held) URL.revokeObjectURL(held); };
  }, [src]);
  return (
    <button type="button" onClick={onPlay} aria-label={`Play the video of ${name}`} className="flex h-full w-full items-center justify-center">
      {/* A camera picture through Tiberius; not a logo or icon, so no BrandMark */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && !failed ? <img src={url} alt="" className="h-full w-full object-cover" /> : failed && <CameraOff aria-hidden className="h-1/4 w-1/4 text-muted-foreground" />}
    </button>
  );
}

// One picture, for the small previews in the editor: a video each would open a stream for every camera
function StillPicture({ src }: { src: string }) {
  const [ok, setOk] = useState(true);
  // A camera picture through Tiberius; not a logo or icon, so no BrandMark
  // eslint-disable-next-line @next/next/no-img-element
  return ok ? <img src={src} alt="" onError={() => setOk(false)} className="h-full w-full object-cover" /> : <CameraOff aria-hidden className="m-auto h-1/4 w-1/4 text-muted-foreground" />;
}

// A vacuum's map with its rooms, and its state
function VacuumMapCard({ card, dash }: { card: Card; dash: Dash }) {
  const r = resolve(card.entity, dash.devices);
  const src = card.entity && r.entry?.device.map ? dash.vacuumMap(target(card.entity)) : null;
  const state = r.entry?.device.readings.find(x => x.key === "state");
  return (
    <Shell>
      <div className={cn(pad, "flex h-full min-h-0 flex-col gap-1")}>
        <div className="flex min-w-0 shrink-0 items-baseline gap-2 py-[0.1em] [@container(max-height:5rem)]:hidden">
          <Fit className="flex-1 text-[clamp(0.8125rem,4cqi,1.25rem)] font-semibold">{card.name || r.name}</Fit>
          {state && <Fit className="max-w-1/2 shrink-0 text-[clamp(0.75rem,3.5cqi,1rem)] text-muted-foreground">{state.value}</Fit>}
        </div>
        {src ? <VacuumMap src={src} name={r.name} className="flex-1" />
          : <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">{missing(card, r, "No map yet") ?? "Choose a vacuum"}</div>}
        </div>
      </Shell>
  );
}

// Home Assistant's media control: the artwork behind, what plays, its buttons and place in the song, where it plays and
// Spotify's search; volume when the card is tall enough (and the card's setting allows)
const TOOL = "flex h-[clamp(1.75rem,13cqh,2.75rem)] px-[0.7em]";
const LOW_TOOL = "hidden h-[clamp(1.25rem,min(11cqi,30cqh),3rem)] px-[0.5em] [@container(max-height:7rem)_and_(min-width:11rem)]:flex";   // too low for the first line: beside the buttons
function MediaCard({ card, dash }: { card: Card; dash: Dash }) {
  const [searching, setSearching] = useState(false);
  const r = resolve(card.entity, dash.devices);
  const d = r.entry?.device;
  const m = d?.online ? d.media : undefined;
  if (!card.entity || !d) return <Shell><p className={cn("m-auto text-center text-xs text-muted-foreground", pad)}>{card.entity ? "Not found" : "Choose a media player"}</p></Shell>;
  const t = target(card.entity);
  const run = (key: Parameters<typeof sendMedia>[1], value?: boolean | number | string, valueLabel?: string) =>
    sendMedia(d, key, value, valueLabel, (_d, k, label, v, vl) => dash.run(t, k, label, v, vl), change => dash.setDevice(t, change));
  const art = !!m?.artwork;
  const center = alignOf(card) === "center";
  const disabled = !m;
  const sources = m?.supports.includes("source") ? m.sources ?? [] : [], now = sources.find(s => s.value === m?.source);
  const searches = !!m?.supports.length && r.entry!.integration.provider === "spotify", tools = searches || sources.length > 0;
  const tool = cn("shrink-0 items-center justify-center rounded-full border transition-colors", art ? "border-white/25 bg-black/35 text-white hover:bg-black/60" : "border-edge bg-card text-foreground hover:bg-accent");
  const search = (size: string) => searches && <button type="button" aria-label="Search a song to play" title="Search a song to play" onClick={() => setSearching(true)} className={cn(tool, size, "aspect-square p-0!")}><Search aria-hidden className="h-1/2 w-1/2" /></button>;
  // Where it plays: its name when there is room for it
  const player = (size: string) => sources.length > 0 && (
    <Select value={m!.source ?? ""} onValueChange={v => run("source", v, sources.find(s => s.value === v)?.label)}>
      <PlayerTrigger aria-label={`${MEDIA_LABELS.source}: ${now?.label ?? "not chosen"}`} title={MEDIA_LABELS.source} className={cn(tool, "min-w-0", size)}>
        <span className="flex min-w-0 items-center gap-[0.4em] text-[clamp(0.6875rem,min(3.4cqi,7cqh),1rem)] font-medium"><Speaker aria-hidden className="h-[1.25em] w-[1.25em] shrink-0" /><span className="max-w-[34cqi] truncate [@container(max-width:18rem)_or_(max-height:7rem)]:hidden">{now?.label ?? "Choose a player"}</span></span>
      </PlayerTrigger>
      <SelectContent>{sources.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
    </Select>
  );
  // Shown as playing at once, put back when Spotify refused
  async function play(s: Song) {
    setSearching(false);
    const before = d!;
    dash.setDevice(t, now => startSong(now, s));
    if (!await dash.run(t, PLAY_FOUND, "Play", s.play, [s.title, s.by].filter(Boolean).join(" · ").slice(0, 100))) dash.setDevice(t, now => now.media?.title === s.title ? before : now);
  }
  return (
    // On artwork the page may be light, but what stands on it is always over dark
    <Shell className={cn(art && "text-white [--color-brand:var(--brand-dark,#73a3e2)] [--color-muted-foreground:rgb(255_255_255/0.8)]")}>
      <Dialog open={searching} onOpenChange={setSearching}>
        <DialogContent className="flex h-[min(36rem,80dvh)] flex-col gap-3">
          <DialogTitle>Search Spotify</DialogTitle>
          <DialogDescription className="sr-only">Press something you find to play it.</DialogDescription>
          <SongSearch open url={dash.songs(t)} onPick={play} />
        </DialogContent>
      </Dialog>
      {art && (
        <>
          <MediaArt media={m} className="absolute inset-0 h-full w-full rounded-none" />
          <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/55 to-black/30" />
        </>
      )}
      <div className={cn("relative flex min-h-0 flex-1 flex-col justify-center gap-[clamp(0.125rem,3cqh,0.75rem)]", pad, center && "items-center text-center")}>
        <div className={cn("flex max-w-full shrink-0 items-center gap-1.5 text-[clamp(0.625rem,min(4cqi,8cqh),1.125rem)] [@container(max-height:7rem)]:hidden", (tools || !center) && "w-full", art ? "text-white/80" : "text-muted-foreground")}>
          <CardIcon icon={card.icon} resolved={r} className="h-[1.1em] w-[1.1em] shrink-0" />
          <Fit>{card.name || d.name}</Fit>
          <span className="shrink-0">· {m ? mediaStateText(m) : "Offline"}</span>
          {tools && <span className="ml-auto flex min-w-0 shrink-0 items-center gap-[0.4em] pl-[0.4em]">{search(TOOL)}{player(TOOL)}</span>}
        </div>
        <div className="flex min-h-0 w-full flex-1 flex-col justify-center [@container(max-height:3.5rem)]:hidden">
          <Fit className="py-[0.1em] text-[clamp(0.6875rem,min(7cqi,12cqh),2.5rem)] font-bold leading-tight">{mediaTitle(m)}</Fit>
          {m?.artist && <Fit className={cn("text-[clamp(0.625rem,min(5cqi,8cqh),1.75rem)] leading-tight [@container(max-height:6rem)]:hidden", art ? "text-white/80" : "text-muted-foreground")}>{m.artist}</Fit>}
        </div>
        {m && (
          <>
            <div className="flex w-full shrink-0 items-center justify-center gap-[2cqi]">
              {tools && search(LOW_TOOL)}
              <MediaButtons media={m} run={run} disabled={disabled} extra size="h-[clamp(1.25rem,min(11cqi,16cqh),3.5rem)] w-[clamp(1.25rem,min(11cqi,16cqh),3.5rem)]" bigSize="h-[clamp(1.5rem,min(14cqi,20cqh),4.5rem)] w-[clamp(1.5rem,min(14cqi,20cqh),4.5rem)]" />
              {tools && player(LOW_TOOL)}
            </div>
            <MediaProgress media={m} run={run} disabled={disabled} className={cn("w-full shrink-0 [@container(max-height:8rem)]:hidden", art && "text-white/80")} />
            {card.volume !== false && (
              <div data-part="volume" className="hidden w-full shrink-0 [@container(min-height:13rem)]:block">
                <MediaVolume media={m} run={run} disabled={disabled} className={cn(art && "[&_span]:text-white/80")} />
              </div>
            )}
          </>
        )}
      </div>
    </Shell>
  );
}

// The picture keeps its proportions inside the card, and the badges sit where they were placed on it
function PictureCard({ card, dash }: { card: Card; dash: Dash }) {
  const [ratio, setRatio] = useState<number | null>(null);
  // A picture already in the browser's cache may have loaded before the page could listen
  const measure = (img: HTMLImageElement | null) => { if (img?.complete && img.naturalWidth) setRatio(img.naturalWidth / img.naturalHeight); };
  return (
    <Shell className="items-center justify-center bg-muted">
      {card.imageId ? (
        <div className="relative" style={ratio ? { aspectRatio: ratio, width: `min(100cqw, calc(100cqh * ${ratio}))` } : { width: "100%", height: "100%" }}>
          {/* An uploaded picture; not a logo or icon, so no BrandMark */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img ref={measure} src={dash.image(card.imageId)} alt={card.name || "Picture"} className="h-full w-full object-contain"
            onLoad={e => measure(e.currentTarget)} />
          {(card.badges ?? []).map((b, n) => <Badge key={n} at={b} dash={dash} rule={ruleOf(card)} />)}
        </div>
      ) : <div className="flex h-full items-center justify-center text-sm text-muted-foreground">Upload a picture</div>}
    </Shell>
  );
}

// An entity placed on a picture: its icon in its state's colour and its state; a switch turns on or off when tapped
function Badge({ at, dash, rule }: { at: { entity: EntityRef; x: number; y: number }; dash: Dash; rule: AlertRule }) {
  const r = resolve(at.entity, dash.devices);
  const sw = switchOf(r);
  const color = colorOf({ color: "state" }, r);
  const alert = entityAlerting(at.entity, rule, dash.devices);
  return (
    <button type="button" data-touch disabled={!sw || !r.online} onClick={() => sw && setSwitch(dash, target(at.entity), sw, !sw.on)}
      title={r.name} aria-label={`${r.name}: ${r.entry && !r.online ? "Offline" : r.state}`}
      className={cn("absolute flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-full border border-edge bg-card/90 px-2 py-0.5 text-[clamp(0.6875rem,2.5cqi,0.9375rem)] shadow-sm backdrop-blur disabled:cursor-default", alert && "ring-2 ring-warning")}
      style={{ left: `${at.x}%`, top: `${at.y}%` }}>
      <span style={{ color: color ?? "var(--color-muted-foreground)" }}><CardIcon resolved={r} className="h-[1.1em] w-[1.1em]" /></span>
      <span className="whitespace-nowrap tabular-nums">{r.entry && !r.online ? "Offline" : r.state}</span>
    </button>
  );
}

// A floorplan (Management → Floorplans): a press works as on its own page
function FloorplanCard({ card, dash, natural }: { card: Card; dash: Dash; natural?: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const shown = planOf(card, dash.plans);
  if (!dash.plans) return <Shell><div className="h-full animate-pulse bg-muted/50" /></Shell>;
  if (!shown?.imageId) return <Shell className={natural ? "h-40" : undefined}><p className={cn("m-auto text-center text-xs text-muted-foreground", pad)}>{shown ? `Add a picture to ${shown.name} in Management → Floorplans` : card.planId ? "This floorplan was deleted" : "Add your floorplan in Management → Floorplans"}</p></Shell>;
  const plan = <Plan plan={shown} dash={dash} fit={natural ? "width" : "box"} open={open} onOpen={setOpen} panel={item => <PlanMenu item={item} onClose={() => setOpen(null)} />} />;
  // Its name only when it was given one: a plan is known by its look
  const name = card.name && <span className="pointer-events-none absolute bottom-2 left-2 max-w-[calc(100%-1rem)] truncate rounded-full bg-black/60 px-2 py-0.5 text-xs font-semibold text-white">{card.name}</span>;
  return natural ? <div className="relative">{plan}{name}</div> : <Shell className={shown.drawn || shown.home ? "bg-[#12151b]" : undefined /* what is around a home in 3D: draw-home.ts */}>{plan}{name}</Shell>;
}

function WeatherCard({ card, dash }: { card: Card; dash: Dash }) {
  const { prefs } = useDateTime();
  const w = dash.weather;
  if (!w) return <Shell><div className="h-full animate-pulse bg-muted/50" /></Shell>;
  if (!w.data) return <Shell><p className={cn("m-auto text-center text-xs text-muted-foreground", pad)}>{w.error ?? "Add Weather in Integrations to see the forecast."}</p></Shell>;
  const now = wmo(w.data.now.code, w.data.now.day);
  const days = w.data.days.slice(0, card.days ?? 5);
  const center = alignOf(card) === "center";
  return (
    <Shell>
      <div className={cn("flex min-h-0 flex-1 flex-col justify-evenly gap-[0.3em] leading-tight", pad,
        // The days are left out when the card is too low for them; now then fills it
        days.length ? "text-[clamp(0.625rem,min(4.4cqi,8.6cqh),2rem)] [@container(max-height:6rem)]:text-[clamp(0.625rem,min(4.8cqi,30cqh),2rem)]" : "text-[clamp(0.625rem,min(4.8cqi,24cqh),3rem)]")}>
        <div className={cn("flex items-center gap-[0.8em]", center && "justify-center")}>
          <now.Icon className="h-[2.8em] w-[2.8em] shrink-0 text-brand" aria-hidden />
          <p className="text-[2.6em] font-bold leading-none tabular-nums">{Math.round(w.data.now.temperature)}°</p>
          <div className="min-w-0 [@container(max-width:8rem)]:hidden">
            <Fit className="font-semibold">{card.name || now.label}</Fit>
            <p className="flex gap-x-[0.8em] whitespace-nowrap text-[0.85em] text-muted-foreground">
              <span className="flex items-center gap-1"><Droplets className="h-[1em] w-[1em]" aria-hidden />{w.data.now.humidity} %</span>
              <span className="flex items-center gap-1"><Wind className="h-[1em] w-[1em]" aria-hidden />{Math.round(w.data.now.wind)} km/h</span>
            </p>
          </div>
        </div>
        {days.length > 0 && (
          <div className="grid gap-1 [@container(max-height:6rem)]:hidden" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
            {days.map(d => {
              const x = wmo(d.code);
              return (
                <div key={d.date} className="flex min-w-0 flex-col items-center gap-[0.15em] text-center" title={x.label}>
                  <Fit className="w-full text-[0.85em] text-muted-foreground">{formatWeekday(`${d.date}T12:00:00Z`, { ...prefs, timezone: "UTC" }).slice(0, 3)}</Fit>
                  <x.Icon className="h-[1.7em] w-[1.7em]" aria-label={x.label} />
                  <span className="font-medium tabular-nums">{Math.round(d.max)}°</span>
                  <span className="text-[0.85em] tabular-nums text-muted-foreground">{Math.round(d.min)}°</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Shell>
  );
}

function ClockCard({ card }: { card: Card }) {
  const { formatClock, formatWeekday, formatDate } = useDateTime();
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);
  const show = card.show ?? "both";
  const clock = now ? formatClock(now, card.seconds) : null;
  const date = now ? `${formatWeekday(now)} ${formatDate(now)}` : "\u00a0";
  // As large as the card allows: by how many characters there are across it, and the lines down it
  const time = (clock?.time.length ?? 5) * 0.56 + (clock?.suffix ? 0.75 : 0);
  const timeSize = `min(${(92 / time).toFixed(1)}cqi, ${show === "both" || card.name ? 56 : 84}cqh)`;
  const dateSize = `min(${(92 / (date.length * 0.54)).toFixed(1)}cqi, ${show === "date" ? 60 : 19}cqh)`;
  return (
    <Shell>
      <div className={cn("flex min-h-0 flex-1 flex-col justify-center whitespace-nowrap", pad, alignOf(card) === "center" && "items-center text-center")}>
        {card.name && <Fit className="text-[clamp(0.625rem,min(5cqi,12cqh),1.5rem)] leading-tight text-muted-foreground [@container(max-height:4rem)]:hidden">{card.name}</Fit>}
        {show !== "date" && <p className="font-bold leading-none tracking-tight tabular-nums" style={{ fontSize: timeSize }}>{clock?.time ?? "\u00a0"}{clock?.suffix && <span className="ml-1 text-[0.3em] font-semibold text-muted-foreground">{clock.suffix}</span>}</p>}
        {show !== "time" && <p className={cn("leading-tight", show === "date" ? "font-semibold" : "text-muted-foreground")} style={{ fontSize: dateSize }}>{date}</p>}
      </div>
    </Shell>
  );
}

// A heading sits on the page itself (no frame); text is a card
function TextCard({ card }: { card: Card }) {
  if (card.size !== "text") {
    return (
      <div className={cn("flex h-full min-w-0 items-center px-1 [container-type:size]", alignOf(card) === "center" && "justify-center")}>
        <h2 className="min-w-0 font-bold leading-tight tracking-tight" style={{ fontSize: `clamp(0.625rem, min(${(96 / Math.max((card.text ?? "").length * 0.56, 1)).toFixed(1)}cqi, 70cqh), 3rem)` }}><Fit>{card.text}</Fit></h2>
      </div>
    );
  }
  return (
    <Shell>
      <div className={cn("flex min-h-0 flex-1 flex-col justify-center overflow-hidden", pad, alignOf(card) === "center" && "text-center")}>
        <p className="whitespace-pre-wrap text-[clamp(0.625rem,min(5cqi,20cqh),1.375rem)] leading-snug">{card.text}</p>
      </div>
    </Shell>
  );
}

// `natural`: as tall as its content (a phone, whose page scrolls), instead of scaled into the card's size
function DeviceTile({ card, dash, natural }: { card: Card; dash: Dash; natural?: boolean }) {
  const entry = card.entity ? dash.devices[refKey(card.entity)] : undefined;
  if (!entry || !card.entity) return <Shell><p className={cn("m-auto text-center text-xs text-muted-foreground", pad)}>{card.entity ? "Not found" : "Choose a device"}</p></Shell>;
  const t = target(card.entity);
  const device = (
    <DeviceCard
      className={cn("h-full justify-center", dash.editing && "[&_a]:pointer-events-none")}
      integration={entry.integration} device={card.name ? { ...entry.device, name: card.name } : entry.device}
      onChange={d => dash.setDevice(t, () => ({ ...d, name: entry.device.name }))}
      access={{ run: (_d, key, label, value, valueLabel) => dash.run(t, key, label, value, valueLabel), picture: () => dash.camera(t).picture, href: dash.href ? () => dash.href!(t) : null }}
    />
  );
  return natural ? device : <Scaled half={bigSwitches(entry.device).length === 1}>{device}</Scaled>;
}

type Drawn = { card: Card; natural?: boolean; dash: Dash };

// Whether a card looks the same with the dashboard as it is now: its own devices and graphs, and what its type shows
function unchanged(a: Drawn, b: Drawn) {
  if (a.card !== b.card || a.natural !== b.natural) return false;
  const was = a.dash, now = b.dash, c = b.card;
  return was.editing === now.editing && was.still === now.still && was.scenes === now.scenes
    && (c.type !== "weather" || was.weather === now.weather) && (c.type !== "map" || (was.zones === now.zones && (!c.people || was.onMap === now.onMap)))
    && (c.type !== "camera" || was.videos.playing.includes(c.id) === now.videos.playing.includes(c.id))
    && (c.type !== "floorplan" || was.plans === now.plans)
    && refsOf(c, now.plans).every(r => was.devices[refKey(r)] === now.devices[refKey(r)])
    && graphRefs(c).every(r => { const key = `${entityKey(r)}@${c.hours ?? 24}`; return was.series[key] === now.series[key]; });
}

export function DashCard(props: { card: Card; natural?: boolean }) {
  return <CardOf {...props} dash={useDash()} />;
}

// Drawn again only when the card or what it shows changes, not with everything around it
const CardOf = memo(function CardOf({ card, natural, dash }: Drawn) {
  switch (card.type) {
    case "tile": return <TileCard card={card} dash={dash} />;
    case "device": return <DeviceTile card={card} dash={dash} natural={natural} />;
    case "button": return <ButtonCard card={card} dash={dash} />;
    case "entities": return <EntitiesCard card={card} dash={dash} />;
    case "sensor": return <SensorCard card={card} dash={dash} />;
    case "history": return <HistoryCard card={card} dash={dash} />;
    case "gauge": return <GaugeCard card={card} dash={dash} />;
    case "thermostat": return <ThermostatCard card={card} dash={dash} />;
    case "camera": return <CameraCard card={card} dash={dash} />;
    case "vacuum": return <VacuumMapCard card={card} dash={dash} />;
    case "media": return <MediaCard card={card} dash={dash} />;
    case "picture": return <PictureCard card={card} dash={dash} />;
    case "floorplan": return <FloorplanCard card={card} dash={dash} natural={natural} />;
    case "map": return <Shell><MapView zones={dash.zones} people={card.people ? dash.onMap : NOBODY} interactive={!dash.editing} /></Shell>;
    case "weather": return <WeatherCard card={card} dash={dash} />;
    case "clock": return <ClockCard card={card} />;
    case "text": return <TextCard card={card} />;
  }
}, unchanged);
