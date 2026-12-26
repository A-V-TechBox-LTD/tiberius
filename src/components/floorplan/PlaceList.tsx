"use client";

import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { GripVertical, Palette, Search } from "lucide-react";
import { CardIcon } from "@/components/dashboards/icons";
import { useHeld } from "@/components/dashboards/grid";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { resolve, type DeviceMap } from "@/lib/dashboards/entities";
import { rowsOf, searchRows, wanted, WANTS } from "@/lib/dashboards/find";
import { entityKey, type EntityRef } from "@/lib/dashboards/types";
import { placesOf, type Placed } from "@/lib/floorplan/types";
import { DEVICE_KINDS } from "@/lib/integrations/types";
import type { Area } from "@/lib/location/area-types";
import { cn } from "@/lib/utils";

export type Thing = Pick<Placed, "entity" | "sceneId">;
const keyOf = (t: Thing) => t.sceneId ? `scene:${t.sceneId}` : entityKey(t.entity!);
interface Row { key: string; thing: Thing; name: string; about: string; icon: React.ReactNode }
const any = () => true;
const SCENES = "scenes";

// Everything that can be on the floorplan, what isn't yet first. A row is dragged onto the plan (with a finger, by its
// handle) or pressed; one that is there already is shown on it.
// onDrop: let go at this point of the screen; onPick: pressed
export function PlaceList({ devices, areas, scenes, items, full, onDrop, onPick, onFind }: {
  devices: DeviceMap; areas: Area[]; scenes: { id: number; name: string }[]; items: Placed[]; full: boolean;
  onDrop: (t: Thing, x: number, y: number) => void; onPick: (t: Thing) => void; onFind: (id: string) => void;
}) {
  const [query, setQuery] = useState(""), [area, setArea] = useState("all"), [kind, setKind] = useState("all");
  const [held, setHeld] = useState<{ row: Row; x: number; y: number; moved: boolean } | null>(null);
  const words = query.trim();

  const all = useMemo(() => rowsOf(devices, any).filter(x => !x.entry.device.person), [devices]);
  const areaOf = useMemo(() => new Map(areas.flatMap(a => a.devices.map(k => [k, a] as const))), [areas]);
  const kinds = useMemo(() => WANTS.filter(w => all.some(x => wanted(x, w))), [all]);
  const rows = useMemo((): Row[] => {
    const want = WANTS.find(w => w.key === kind);
    const found = kind === SCENES ? [] : searchRows(all.filter(x => (area === "all" || (areaOf.get(x.key)?.id ?? "none").toString() === area) && (!want || wanted(x, want))), areas, words);
    const list = found.flatMap(x => {
      const ref: EntityRef = { integrationId: x.entry.integration.id, deviceId: x.entry.device.id };
      return placesOf(ref, resolve(ref, devices)).map(entity => {
        const r = resolve(entity, devices);
        return { key: entityKey(entity), thing: { entity }, name: r.name, about: [areaOf.get(x.key)?.name, DEVICE_KINDS[x.entry.device.kind]].filter(Boolean).join(" · "), icon: <CardIcon resolved={r} className="h-4 w-4" /> };
      });
    });
    const runs = (kind === "all" || kind === SCENES) && area === "all" ? scenes.filter(s => words.toLowerCase().split(/\s+/).every(w => `${s.name} scene`.toLowerCase().includes(w))) : [];
    return [...list, ...runs.map(s => ({ key: `scene:${s.id}`, thing: { sceneId: s.id }, name: s.name, about: "Scene", icon: <Palette className="h-4 w-4" /> }))];
  }, [all, areas, areaOf, devices, scenes, words, area, kind]);
  const there = useMemo(() => new Map(items.map(i => [keyOf(i), i.id])), [items]);
  const free = rows.filter(r => !there.has(r.key)), on = rows.filter(r => there.has(r.key));

  useHeld(!!held, e => setHeld(h => h && { ...h, x: e.clientX, y: e.clientY, moved: h.moved || Math.hypot(e.clientX - h.x, e.clientY - h.y) > 5 }), () => {
    if (held?.moved) onDrop(held.row.thing, held.x, held.y);
    setHeld(null);
  }, () => setHeld(null));

  const hold = (row: Row) => (e: React.PointerEvent) => {
    if (e.button || full) return;
    e.stopPropagation();
    if (e.pointerType === "mouse") e.preventDefault();   // no text is selected on the way
    setHeld({ row, x: e.clientX, y: e.clientY, moved: false });
  };
  const line = (row: Row, id?: string) => (
    <button key={row.key} type="button" disabled={!id && full} onClick={() => id ? onFind(id) : onPick(row.thing)}
      onPointerDown={id ? undefined : e => { if (e.pointerType === "mouse") hold(row)(e); }}
      className={cn("flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left text-sm transition-colors outline-none [contain-intrinsic-size:auto_3rem] [content-visibility:auto] hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:opacity-50", !id && "cursor-grab", held?.moved && held.row.key === row.key && "opacity-40")}>
      {!id && <span onPointerDown={hold(row)} className="-my-1.5 flex shrink-0 touch-none items-center self-stretch text-muted-foreground/60 max-lg:hidden"><GripVertical aria-hidden className="h-4 w-4" /></span>}
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-brand">{row.icon}</span>
      <span className="min-w-0 flex-1"><span className="block leading-snug font-medium wrap-break-word">{row.name}</span><span className="block text-xs text-muted-foreground wrap-break-word">{row.about}</span></span>
    </button>
  );
  const heading = "px-1.5 pt-3 pb-1 text-xs font-semibold text-muted-foreground";

  return (
    <div className="flex min-h-0 flex-col gap-2 lg:h-full">
      <label className="relative block shrink-0">
        <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search devices" aria-label="Search devices" className="pl-8" />
      </label>
      <div className="grid shrink-0 grid-cols-2 gap-2">
        <Select value={area} onValueChange={setArea}>
          <SelectTrigger aria-label="Area"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">All areas</SelectItem>{areas.map(a => <SelectItem key={a.id} value={String(a.id)}>{a.name}</SelectItem>)}{all.some(x => !areaOf.has(x.key)) && areas.length > 0 && <SelectItem value="none">No area</SelectItem>}</SelectContent>
        </Select>
        <Select value={kind} onValueChange={setKind}>
          <SelectTrigger aria-label="Kind"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">All kinds</SelectItem>{kinds.map(w => <SelectItem key={w.key} value={w.key}>{w.name}</SelectItem>)}{scenes.length > 0 && <SelectItem value={SCENES}>Scenes</SelectItem>}</SelectContent>
        </Select>
      </div>
      <div className="min-h-0 flex-1 overscroll-contain lg:overflow-y-auto">
        {free.length > 0 && <><h2 className={heading}>Not on the floorplan · {free.length}</h2>{free.map(r => line(r))}</>}
        {on.length > 0 && <><h2 className={heading}>On the floorplan · {on.length}</h2>{on.map(r => line(r, there.get(r.key)))}</>}
        {!rows.length && <p className="px-2 py-6 text-center text-sm text-muted-foreground">{all.length ? "Nothing matches" : "No devices yet. Add an integration first."}</p>}
      </div>
      {held?.moved && createPortal(
        <span aria-hidden className="pointer-events-none fixed z-50 flex -translate-x-4 -translate-y-1/2 items-center gap-2 rounded-full bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground shadow-xl" style={{ left: held.x, top: held.y }}>{held.row.icon}{held.row.name}</span>, document.body)}
    </div>
  );
}
