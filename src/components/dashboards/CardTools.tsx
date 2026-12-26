"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { AlignCenter, AlignLeft, ArrowDown, ArrowUp, Bell, Check, Clock, Copy, Cpu, Ellipsis, Gauge, GripVertical, ImageUp, LayoutGrid, Map as MapIcon, Minus, Palette, Pencil, Plus, Sparkles, Thermometer, Trash2, UsersRound, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Segmented } from "@/components/ui/segmented";
import { NumberStepper } from "@/components/ui/number-stepper";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ALERT_RULES } from "@/lib/integrations/state";
import { resolve } from "@/lib/dashboards/entities";
import { graphOf, inStyle, partsFor, stylesOf, TYPE_ONLY, withEntity } from "@/lib/dashboards/styles";
import { alignOf, COLORS, COLS, MAX_BADGES, MAX_ROWS, entityKey, restyle, ruleOf, savedRule, type Card, type Draft, type EntityRef, type Part } from "@/lib/dashboards/types";
import type { Area } from "@/lib/location/area-types";
import { cn } from "@/lib/utils";
import { useDash } from "./context";
import { useHeld, useRem } from "./grid";
import type { Filter } from "@/lib/dashboards/find";
import { EntityChooser } from "./EntityChooser";
import { GaugeColours } from "./GaugeColours";
import { CardIcon, ICONS, likelyIcons } from "./icons";
import { Preview, Previews } from "./Preview";

const any: Filter = () => true;
const numeric: Filter = o => o.numeric;
const measured: Filter = o => o.kind === "reading" && o.numeric;

const PART_LABELS: Record<Part, string> = { toggle: "Switch", slider: "Slider", buttons: "Buttons", presets: "Presets 25 · 50 · 75 %", graph: "Graph" };

type Panel = "type" | "device" | "devices" | "scene" | "look" | "name" | "text" | "options" | "current" | "alert";
type Change = (c: Card) => void;

interface Box { left: number; top: number; width: number; height: number }
interface Places { card: Box; grid: Box; parts: (Box & { key: string })[]; screen: { w: number; h: number } }
const boxOf = (e: Element): Box => { const { left, top, width, height } = e.getBoundingClientRect(); return { left, top, width, height }; };

// Where the card and its parts are on the screen, followed while the card is chosen (it moves when it or another card
// changes size, and when the page scrolls)
function usePlaces(grid: React.RefObject<HTMLDivElement | null>, id: string) {
  const [places, setPlaces] = useState<Places | null>(null);
  useEffect(() => {
    let frame = 0, before = "";
    const look = () => {
      const card = grid.current?.querySelector(`[data-card="${id}"]`);
      if (card && grid.current) {
        const parts = [...card.querySelectorAll<HTMLElement>("[data-part]")].map(e => ({ key: e.dataset.part!, ...boxOf(e) })).filter(p => p.width > 0 && p.height > 0);
        const next = { card: boxOf(card), grid: boxOf(grid.current), parts, screen: { w: document.documentElement.clientWidth, h: window.innerHeight } };
        const now = JSON.stringify(next);
        if (now !== before) { before = now; setPlaces(next); }
      }
      frame = requestAnimationFrame(look);
    };
    look();
    return () => cancelAnimationFrame(frame);
  }, [grid, id]);
  return places;
}

// The chosen card is changed on the page itself: its panel opens right by it (on a phone, a sheet) with every type the
// card can be, drawn with its own values; one press changes it. Below them what is on the card, and the buttons for what
// it shows, its look, name and alert, copy and remove. On the card, each part has a handle and a remove button. Every
// change shows at once and is saved by the editor.
export function CardTools({ card, grid, areas, phone, full, uploadImage, onChange, onDuplicate, onRemove, onClose }: {
  card: Card; grid: React.RefObject<HTMLDivElement | null>; areas: Area[]; phone: boolean; full: boolean;   // full: the page takes no more cards
  uploadImage: (file: File) => Promise<void>; onChange: Change; onDuplicate: () => void; onRemove: () => void; onClose: () => void;
}) {
  const { devices, scenes } = useDash();
  const places = usePlaces(grid, card.id);
  const rem = useRem();
  const set = (patch: Partial<Card>) => onChange({ ...card, ...patch });
  const listed = card.type === "entities" || card.type === "history";
  const scene = card.type === "button" && card.action === "scene";
  const single = !listed && !scene && !["picture", "floorplan", "map", "weather", "clock", "text"].includes(card.type);
  const r = resolve(card.entity, devices);
  const styles = single ? stylesOf(card.entity, devices) : [];

  const options: Partial<Record<Card["type"], [string, React.ElementType]>> = {
    gauge: ["Colours", Gauge], map: ["People", UsersRound], clock: ["Shows", Clock], weather: ["Days", Clock], picture: ["Picture", ImageUp], floorplan: ["Floorplan", MapIcon], history: ["Time", Clock],
    ...(card.type === "sensor" && card.graph !== false ? { sensor: ["Time", Clock] } : {}), ...(card.parts?.includes("graph") ? { tile: ["Time", Clock] } : {}),
  };
  const option = options[card.type];
  const items: [Panel, string, React.ElementType][] = [
    ...(styles.length > 1 ? [["type", "Card type", LayoutGrid] as [Panel, string, React.ElementType]] : []),
    ...(single ? [["device", `Shows: ${r.control?.label ?? r.reading?.label ?? r.entry?.device.name ?? "nothing"}`, Cpu] as [Panel, string, React.ElementType]] : []),
    ...(listed ? [["devices", card.type === "history" ? "Values" : "Devices", Cpu] as [Panel, string, React.ElementType]] : []),
    ...(scene ? [["scene", "Scene", Sparkles] as [Panel, string, React.ElementType]] : []),
    ...(card.type === "text" ? [["text", "Text", Pencil] as [Panel, string, React.ElementType]] : []),
    ...(option ? [["options", ...option] as [Panel, string, React.ElementType]] : []),
    ...(card.type === "thermostat" ? [["current", "Measured", Thermometer] as [Panel, string, React.ElementType]] : []),
    ["look", "Look", Palette],
    ...(card.type === "text" ? [] : [["name", "Name", Pencil] as [Panel, string, React.ElementType]]),
    ...(["clock", "text", "map", "weather"].includes(card.type) || scene || r.entry?.device.person ? [] : [["alert", "Alert", Bell] as [Panel, string, React.ElementType]]),
  ];
  const [asked, setPanel] = useState<Panel | null>(null);
  const home = items[0][0], panel = items.some(([p]) => p === asked) ? asked! : home;
  const title = items.find(([p]) => p === panel)![1];

  // Pressed elsewhere, or Esc: done with the card (a list opened from the panel closes by itself first)
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    if (phone) return;
    const mine = (t: EventTarget | null) => t instanceof Element && !!t.closest("[data-card-tools], [data-card], [data-radix-popper-content-wrapper], [role=listbox]");
    const away = (e: PointerEvent) => { if (!mine(e.target)) close.current(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) close.current(); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [phone]);

  // What can be on the card, together
  const parts = card.parts ?? [];
  const can = card.type === "tile" ? partsFor(card.entity, devices).filter(p => p !== "toggle" || !card.look) : [];
  const setParts = (next: Part[]) => onChange(restyle(card, { parts: next, graphOf: next.includes("graph") && card.entity ? card.graphOf ?? graphOf(card.entity, r) ?? undefined : undefined }));
  const remove = (key: string) => card.type === "tile" ? setParts(parts.filter(p => p !== key)) : set(key === "graph" ? { graph: false } : { volume: false });
  const onCard: { label: string; on: boolean; toggle: () => void }[] = [
    ...can.map(p => ({ label: PART_LABELS[p], on: parts.includes(p), toggle: () => parts.includes(p) ? remove(p) : setParts([...parts, p]) })),
    ...(card.type === "media" ? [{ label: "Volume", on: card.volume !== false, toggle: () => set({ volume: card.volume === false }) }] : []),
  ];

  if (!places) return null;
  // Parts too low for a handle and a button of their own are only changed in the panel
  const cramped = phone || places.parts.some(p => p.height < rem * 1.25);
  const { card: at, grid: area } = places;

  const content = (
    <div className="flex min-h-0 flex-col gap-3">
      <PanelContent key={panel} panel={panel} card={card} areas={areas} scenes={scenes} uploadImage={uploadImage} onChange={onChange} onDone={() => setPanel(null)} />
      {panel === "type" && onCard.length > 0 && (
        <div role="group" aria-label="On the card" className="flex flex-wrap items-center gap-1.5 text-sm">
          <span className="mr-1 text-muted-foreground">On the card</span>
          {onCard.map(o => (
            <button key={o.label} type="button" aria-pressed={o.on} onClick={o.toggle} className={cn("flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition-colors", o.on ? "border-primary bg-primary/15" : "border-dashed border-edge text-muted-foreground hover:bg-accent")}>
              {o.on ? <Check aria-hidden className="h-3.5 w-3.5 text-brand" /> : <Plus aria-hidden className="h-3.5 w-3.5" />}{o.label}
            </button>
          ))}
        </div>
      )}
      <div role="toolbar" aria-label="Change the card" className="flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
        {items.filter(([key]) => key !== panel || key !== home).map(([key, label, Icon]) => (
          <button key={key} type="button" aria-pressed={panel === key} onClick={() => setPanel(panel === key ? null : key)}
            className={cn("flex min-h-8 max-w-full items-center gap-1.5 rounded-full border px-3 py-1 text-left text-sm font-medium transition-colors", panel === key ? "border-transparent bg-primary text-primary-foreground" : "border-edge bg-card hover:bg-accent")}>
            <Icon aria-hidden className="h-4 w-4 shrink-0" /><span className="min-w-0 wrap-break-word">{label}</span>
          </button>
        ))}
        <span className="ml-auto flex gap-1.5">
          <Button variant="outline" size="icon" className="h-8 w-8" onClick={onDuplicate} disabled={full} aria-label="Duplicate" title={full ? "The page is full" : "Duplicate"}><Copy className="h-4 w-4" /></Button>
          <Button variant="outline" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" onClick={onRemove} aria-label="Remove" title="Remove"><Trash2 className="h-4 w-4" /></Button>
        </span>
      </div>
    </div>
  );

  return (
    <div data-card-tools className="pointer-events-none absolute inset-0 z-20">
      {!cramped && places.parts.map(p => (
        <PartFrame key={p.key} box={{ ...p, left: p.left - area.left, top: p.top - area.top }} label={PART_LABELS[p.key as Part] ?? "Volume"}
          order={card.type === "tile" && p.key !== "toggle" ? places.parts.filter(o => o.key !== "toggle") : []} name={p.key}
          onOrder={keys => setParts([...parts.filter(o => o === "toggle"), ...keys as Part[]])} onRemove={() => remove(p.key)} />
      ))}
      {phone ? (
        <Dialog open onOpenChange={onClose}>
          <DialogContent data-card-tools>
            <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription className="sr-only">Card settings</DialogDescription></DialogHeader>
            {content}
          </DialogContent>
        </Dialog>
      ) : (
        <Beside at={at} screen={places.screen} label={title} className={panel === "type" ? ["w-[34rem]", "w-[34rem]", "w-[34rem]", "w-[40rem]", "w-[48rem]"][typeColumns(styles.length) - 1] : panel === "device" || panel === "devices" || panel === "current" ? "w-[34rem]" : "w-[30rem]"}>
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold leading-tight">{title}</h2>
            <button type="button" aria-label="Close" onClick={onClose} className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"><X className="h-4 w-4" /></button>
          </div>
          {content}
        </Beside>
      )}
    </div>
  );
}

// One part of the card: a dashed frame, its handle (drag, or the arrow keys, to change the order) and its remove button
function PartFrame({ box, name, label, order, onOrder, onRemove }: { box: Box; name: string; label: string; order: (Box & { key: string })[]; onOrder: (keys: string[]) => void; onRemove: () => void }) {
  const [held, setHeld] = useState(false);
  const keys = order.map(o => o.key), n = keys.indexOf(name);
  const move = (to: number) => {
    if (to < 0 || to >= keys.length || to === n) return;
    const next = keys.filter(k => k !== name);
    next.splice(to, 0, name);
    onOrder(next);
  };
  useHeld(held, e => {
    // Past the middle of the part above or below: the two change places
    const before = order[n - 1], after = order[n + 1];
    if (before && e.clientY < before.top + before.height / 2) move(n - 1);
    else if (after && e.clientY > after.top + after.height / 2) move(n + 1);
  }, () => setHeld(false));
  return (
    <div className="absolute" style={{ left: box.left, top: box.top, width: box.width, height: box.height }}>
      <span aria-hidden className={cn("absolute -inset-x-1 -inset-y-0.5 rounded-lg border border-dashed border-primary/70", held && "bg-primary/15")} />
      {order.length > 1 && (
        <button type="button" aria-label={`Move ${label}`} title="Drag to change the order"
          onPointerDown={() => setHeld(true)}
          onKeyDown={e => { const d = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0; if (d) { e.preventDefault(); move(n + d); } }}
          className="pointer-events-auto absolute top-1/2 left-0 flex h-6 w-5 -translate-x-1/2 -translate-y-1/2 cursor-ns-resize touch-none items-center justify-center rounded-md bg-primary text-primary-foreground shadow">
          <GripVertical aria-hidden className="h-3.5 w-3.5" />
        </button>
      )}
      <button type="button" aria-label={`Remove ${label}`} title="Remove" onClick={onRemove}
        className="pointer-events-auto absolute top-1/2 right-0 flex h-5 w-5 translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-destructive text-white shadow after:absolute after:-inset-2">
        <Minus aria-hidden className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

// A panel by the card: under it, else over it, else beside it; always whole in the window
function Beside({ at, screen, label, className, children }: { at: Box; screen: { w: number; h: number }; label: string; className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => {
      const w = el.offsetWidth, h = el.offsetHeight, edge = parseFloat(getComputedStyle(document.documentElement).fontSize) / 2, gap = edge * 2;
      const clamp = (v: number, max: number) => Math.max(edge, Math.min(v, max - edge));
      const right = at.left + at.width + gap, leftOf = at.left - gap - w;
      const below = at.top + at.height + gap, above = at.top - gap - h;
      const line = below + h + edge <= screen.h ? below : above >= edge ? above : null;
      const beside = right + w + edge <= screen.w ? right : leftOf >= edge ? leftOf : null;
      el.style.left = `${line === null && beside !== null ? beside : clamp(at.left, screen.w - w)}px`;
      el.style.top = `${line ?? (beside !== null ? clamp(at.top, screen.h - h) : clamp(below, screen.h - h))}px`;
      el.style.visibility = "visible";
    };
    place();
    const seen = new ResizeObserver(place);
    seen.observe(el);
    return () => seen.disconnect();
  }, [at, screen]);
  return createPortal(
    <div ref={ref} role="dialog" aria-label={label} data-card-tools style={{ visibility: "hidden" }}
      className={cn("ui-dialog fixed z-40 max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain rounded-xl border border-edge bg-popover p-4 text-popover-foreground shadow-xl", className)}>
      {children}
    </div>, document.body);
}

const round = "h-7 rounded-full border border-edge px-2.5 text-xs transition-colors hover:bg-accent";
const chosenRound = "border-primary bg-primary/10 font-medium";

function Choice({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-pressed={on} onClick={onClick} className={cn("w-full rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-accent", on && "bg-primary/15 font-medium")}>{children}</button>;
}

function PanelContent({ panel, card, areas, scenes, uploadImage, onChange, onDone }: {
  panel: Panel; card: Card; areas: Area[]; scenes: { id: number; name: string }[]; uploadImage: (file: File) => Promise<void>; onChange: Change; onDone: () => void;
}) {
  const { devices } = useDash();
  const set = (patch: Partial<Card>) => onChange({ ...card, ...patch });
  const enter = (e: React.KeyboardEvent) => { if (e.key === "Enter") onDone(); };

  if (panel === "device") return <EntityChooser devices={devices} areas={areas} filter={any} chosen={card.entity ? [card.entity] : []}
    onPick={r => { onChange(restyle(card, withEntity(card, r, devices))); onDone(); }} />;
  if (panel === "current") return <EntityChooser devices={devices} areas={areas} filter={measured} chosen={card.current ? [card.current] : []} onPick={r => { set({ current: r }); onDone(); }} />;
  if (panel === "devices") return <ListPanel card={card} areas={areas} set={set} />;
  if (panel === "scene") return <div className="flex flex-col">{scenes.map(s => <Choice key={s.id} on={card.sceneId === s.id} onClick={() => { set({ sceneId: s.id }); onDone(); }}>{s.name}</Choice>)}</div>;
  if (panel === "alert") return (
    <div className="flex flex-col">
      <p className="px-3 pb-1 text-xs text-muted-foreground">Counts on the page&apos;s button</p>
      {ALERT_RULES.map(a => <Choice key={a.value} on={ruleOf(card) === a.value} onClick={() => { set({ alert: savedRule(a.value) }); onDone(); }}>{a.label}</Choice>)}
    </div>
  );
  if (panel === "name") return <Input autoFocus aria-label="Name" value={card.name ?? ""} maxLength={100} onKeyDown={enter} onChange={e => set({ name: e.target.value || undefined })}
    placeholder={card.entity ? resolve(card.entity, devices).name : card.action === "scene" ? scenes.find(s => s.id === card.sceneId)?.name : "No title"} />;
  if (panel === "text") return card.size === "text"
    ? <Textarea autoFocus aria-label="Text" rows={4} maxLength={2000} value={card.text ?? ""} onChange={e => set({ text: e.target.value })} />
    : <Input autoFocus aria-label="Heading" maxLength={200} value={card.text ?? ""} onKeyDown={enter} onChange={e => set({ text: e.target.value })} />;
  if (panel === "type") return <TypePanel card={card} onChange={onChange} />;
  if (panel === "look") return <LookPanel card={card} onChange={onChange} />;
  return <OptionsPanel card={card} areas={areas} set={set} uploadImage={uploadImage} />;
}

// All types in one line, or two when there are many; fewer in a line where a picture would be narrower than 8rem (a tablet)
const typeColumns = (n: number) => n > 5 ? Math.ceil(n / 2) : n;

// Every type the card can be, each drawn with what the card shows now
function TypePanel({ card, onChange }: { card: Card; onChange: Change }) {
  const { devices } = useDash();
  const styles = stylesOf(card.entity, devices);
  const drafts = styles.map((s): Draft => ({ name: card.name, icon: card.icon, color: card.color, ...s.draft }));
  return (
    <Previews drafts={drafts}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(max(8rem,(100%-(var(--types)-1)*0.75rem)/var(--types)),1fr))]" style={{ "--types": typeColumns(styles.length) } as React.CSSProperties}>
        {styles.map((s, n) => {
          const on = inStyle(card, s);
          return (
            <div key={s.label}>
              <Preview draft={drafts[n]} label={s.label} chosen={on} onPick={() => { if (!on) onChange(restyle(card, { ...TYPE_ONLY, ...s.draft })); }} className="h-28" />
              <p className={cn("mt-1 text-center text-xs", on ? "font-semibold text-brand" : "text-muted-foreground")}>{s.label}</p>
            </div>
          );
        })}
      </div>
    </Previews>
  );
}

// Icon, colour, size and where the content sits
function LookPanel({ card, onChange }: { card: Card; onChange: Change }) {
  const { devices } = useDash();
  const [more, setMore] = useState(false);
  const set = (patch: Partial<Card>) => onChange({ ...card, ...patch });
  const r = resolve(card.entity, devices);
  const iconed = ["tile", "button", "sensor", "media"].includes(card.type) && card.look === undefined;
  const coloured = ["tile", "button", "sensor", "gauge", "thermostat"].includes(card.type);
  const aligned = ["tile", "sensor", "entities", "history", "media", "weather", "clock", "text"].includes(card.type);
  const likely = [...new Set([...(card.icon ? [card.icon] : []), ...likelyIcons(r)])].slice(0, 8);
  return (
    <div className="flex flex-col gap-4">
      {card.type === "text" && <div><Segmented value={card.size ?? "heading"} onChange={v => set({ size: v })} options={[{ value: "heading", label: "Heading" }, { value: "text", label: "Text" }]} /></div>}
      {iconed && (
        <div role="group" aria-label="Icon" className="flex flex-wrap items-center gap-1">
          <button type="button" aria-pressed={!card.icon} onClick={() => set({ icon: undefined })} className={cn(round, "flex h-8 items-center gap-1.5", !card.icon && chosenRound)}><CardIcon resolved={r} className="h-4 w-4" />Auto</button>
          {(more ? Object.keys(ICONS) : likely).map(key => {
            const Icon = ICONS[key];
            return Icon && (
              <button key={key} type="button" onClick={() => set({ icon: key })} aria-label={key} aria-pressed={card.icon === key}
                className={cn("flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-accent", card.icon === key && "bg-primary text-primary-foreground hover:bg-primary")}><Icon className="h-4 w-4" /></button>
            );
          })}
          {!more && <button type="button" aria-label="All icons" title="All icons" onClick={() => setMore(true)} className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent"><Ellipsis className="h-4 w-4" /></button>}
        </div>
      )}
      {coloured && (
        <div role="group" aria-label="Colour" className="flex flex-wrap items-center gap-1.5">
          <button type="button" aria-pressed={card.color === undefined || card.color === "state"} title="On, open, alert or offline" onClick={() => set({ color: "state" })} className={cn(round, (card.color === undefined || card.color === "state") && chosenRound)}>From state</button>
          <button type="button" aria-pressed={card.color === ""} onClick={() => set({ color: "" })} className={cn(round, card.color === "" && chosenRound)}>None</button>
          {Object.entries(COLORS).map(([key, c]) => (
            <button key={key} type="button" onClick={() => set({ color: key as Card["color"] })} aria-label={key} title={key} aria-pressed={card.color === key}
              className={cn("h-6 w-6 rounded-full ring-offset-2 ring-offset-popover", card.color === key && "ring-2 ring-foreground")} style={{ background: c }} />
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span className="flex items-center gap-2">Width<NumberStepper label="Width" value={card.w} min={1} max={COLS} onChange={w => set({ w, x: Math.min(card.x, COLS - w) })} /></span>
        <span className="flex items-center gap-2">Height<NumberStepper label="Height" value={card.h} min={1} max={MAX_ROWS} onChange={h => set({ h })} /></span>
        {aligned && (
          <div className="ui-tabs inline-flex rounded-lg border border-edge bg-muted/40 p-0.5">
            {([["left", "Left", AlignLeft], ["center", "Centered", AlignCenter]] as const).map(([value, label, Icon]) => (
              <button key={value} type="button" onClick={() => set({ align: value })} aria-label={label} title={label} aria-pressed={alignOf(card) === value} data-state={alignOf(card) === value ? "active" : "inactive"}
                className={cn("ui-tab flex h-[1.625rem] w-7 items-center justify-center rounded-md transition-colors", alignOf(card) === value ? "bg-background shadow-sm ring-1 ring-inset ring-highlight" : "text-muted-foreground hover:text-foreground")}>
                <Icon className="h-4 w-4" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// Several devices or values: the ones on the card in their order, over the list to tick them in
function ListPanel({ card, areas, set }: { card: Card; areas: Area[]; set: (p: Partial<Card>) => void }) {
  const { devices } = useDash();
  const list = card.entities ?? [];
  const save = (entities: EntityRef[]) => set({ entities });
  const move = (n: number, d: number) => { const l = [...list]; [l[n], l[n + d]] = [l[n + d], l[n]]; save(l); };
  const button = "flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30 max-md:h-9 max-md:w-9";
  return (
    <div className="flex flex-col gap-3">
      {list.length > 0 && (
        <div className="max-h-48 shrink-0 overflow-y-auto rounded-xl border border-edge">
          {list.map((r, n) => (
            <div key={entityKey(r)} className={cn("flex items-center py-0.5 pr-1 pl-3 text-sm", n > 0 && "border-t border-border")}>
              <span className="min-w-0 flex-1 wrap-break-word">{resolve(r, devices).name}</span>
              <button type="button" className={button} disabled={n === 0} onClick={() => move(n, -1)} aria-label="Move up"><ArrowUp className="h-3.5 w-3.5" /></button>
              <button type="button" className={button} disabled={n === list.length - 1} onClick={() => move(n, 1)} aria-label="Move down"><ArrowDown className="h-3.5 w-3.5" /></button>
              <button type="button" className={button} onClick={() => save(list.filter((_, i) => i !== n))} aria-label="Remove"><X className="h-3.5 w-3.5" /></button>
            </div>
          ))}
        </div>
      )}
      <EntityChooser devices={devices} areas={areas} multi filter={card.type === "history" ? numeric : any} chosen={list}
        onPick={r => save(list.some(x => entityKey(x) === entityKey(r)) ? list.filter(x => entityKey(x) !== entityKey(r)) : [...list, r].slice(0, 30))} />
    </div>
  );
}

const HOURS = [[1, "1 hour"], [6, "6 hours"], [12, "12 hours"], [24, "24 hours"], [48, "2 days"], [168, "7 days"]] as const;
const line = "flex items-center justify-between gap-3 text-sm";

// What only its type has: the time a graph shows, a gauge's colours and range, a clock's parts, the forecast's days, a picture, a map's people
function OptionsPanel({ card, areas, set, uploadImage }: { card: Card; areas: Area[]; set: (p: Partial<Card>) => void; uploadImage: (file: File) => Promise<void> }) {
  if (card.type === "clock") return (
    <div className="flex flex-col gap-3">
      <div><Segmented value={card.show ?? "both"} onChange={v => set({ show: v })} options={[{ value: "time", label: "Time" }, { value: "date", label: "Date" }, { value: "both", label: "Both" }]} /></div>
      {card.show !== "date" && <label className={line}>Seconds<Switch checked={!!card.seconds} onCheckedChange={v => set({ seconds: v })} /></label>}
    </div>
  );
  if (card.type === "weather") return (
    <div className="flex flex-col">
      {[0, 3, 5, 7].map(d => <Choice key={d} on={(card.days ?? 5) === d} onClick={() => set({ days: d })}>{d ? `${d} days` : "Now only"}</Choice>)}
      <p className="px-3 pt-1 text-xs text-muted-foreground">At the Home zone, from Open-Meteo</p>
    </div>
  );
  if (card.type === "map") return (
    <div className="flex flex-col gap-1.5">
      <label className={line}>Show people<Switch checked={!!card.people} onCheckedChange={v => set({ people: v })} /></label>
      <p className="text-xs text-muted-foreground">Anyone looking at this dashboard sees where they are.</p>
    </div>
  );
  if (card.type === "gauge") return <GaugeColours card={card} set={set} />;
  if (card.type === "floorplan") return <Button asChild variant="outline" className="self-start"><Link href="/configuration/floorplan"><Pencil className="mr-1.5 h-4 w-4" />Edit the floorplan</Link></Button>;
  if (card.type === "picture") return <PicturePanel card={card} areas={areas} set={set} uploadImage={uploadImage} />;
  return <div className="flex flex-col">{HOURS.map(([h, label]) => <Choice key={h} on={(card.hours ?? 24) === h} onClick={() => set({ hours: h })}>{label}</Choice>)}</div>;
}

function PicturePanel({ card, areas, set, uploadImage }: { card: Card; areas: Area[]; set: (p: Partial<Card>) => void; uploadImage: (file: File) => Promise<void> }) {
  const { devices, image } = useDash();
  const [sending, setSending] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const [placing, setPlacing] = useState<EntityRef | "choose" | null>(null);
  if (placing === "choose") return <EntityChooser devices={devices} areas={areas} filter={any} chosen={[]} onPick={setPlacing} />;
  const badges = card.badges ?? [];
  return (
    <div className="flex flex-col gap-3">
      <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={async e => {
        const f = e.target.files?.[0];
        e.target.value = "";
        if (!f) return;
        if (f.size > 5 * 1024 * 1024) { toast.error("The picture is larger than 5 MB"); return; }
        setSending(true);
        await uploadImage(f);
        setSending(false);
      }} />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-2">
        <Button variant="outline" loading={sending} onClick={() => file.current?.click()}><ImageUp className="mr-1.5 h-4 w-4" />{card.imageId ? "Replace picture" : "Upload picture"}</Button>
        {card.imageId && <Button variant="outline" disabled={badges.length >= MAX_BADGES} onClick={() => setPlacing("choose")}><Plus className="mr-1.5 h-4 w-4" />Place a device</Button>}
      </div>
      {card.imageId && (
        <>
          <div className="relative overflow-hidden rounded-lg border border-edge bg-muted">
            {/* An uploaded picture; not a logo or icon, so no BrandMark */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={image(card.imageId)} alt="" className={cn("w-full", placing && "cursor-crosshair")} onClick={e => {
              if (!placing) return;
              const b = e.currentTarget.getBoundingClientRect();
              const x = Math.round((e.clientX - b.left) / b.width * 1000) / 10, y = Math.round((e.clientY - b.top) / b.height * 1000) / 10;
              set({ badges: [...badges, { entity: placing, x, y }] });
              setPlacing(null);
            }} />
            {badges.map((b, n) => (
              <button key={n} type="button" title={`Remove ${resolve(b.entity, devices).name}`} aria-label={`Remove ${resolve(b.entity, devices).name}`} onClick={() => set({ badges: badges.filter((_, i) => i !== n) })}
                className="absolute flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-primary text-[0.625rem] font-bold text-primary-foreground ring-2 ring-background"
                style={{ left: `${b.x}%`, top: `${b.y}%` }}>{n + 1}</button>
            ))}
          </div>
          {placing && <Button variant="outline" onClick={() => { set({ badges: [...badges, { entity: placing, x: 50, y: 50 }] }); setPlacing(null); }}>Place it in the middle</Button>}
          {(placing || badges.length > 0) && <p className="text-xs text-muted-foreground">{placing ? `Tap the picture where ${resolve(placing, devices).name} goes` : "Tap a number to remove it"}</p>}
        </>
      )}
    </div>
  );
}
