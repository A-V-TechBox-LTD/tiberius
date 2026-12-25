"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { DeviceIcon } from "@/components/integrations/DeviceCard";
import type { Area } from "@/lib/location/area-types";
import { resolve, type DeviceMap, type EntityOption } from "@/lib/dashboards/entities";
import { modelText, rowsOf, searchRows, type Filter, type Row } from "@/lib/dashboards/find";
import { entityKey, refKey, type EntityRef } from "@/lib/dashboards/types";
import { listTitle } from "@/lib/ui-conventions";
import { cn } from "@/lib/utils";
import { GroupBySelect, groupRows, useGroupBy } from "./GroupBy";

const line = "flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition-colors hover:bg-accent max-md:min-h-11";

// What an entity says now
function Value({ entity, devices }: { entity: EntityRef; devices: DeviceMap }) {
  const r = resolve(entity, devices);
  if (r.control?.type === "button") return null;
  return <span className={cn("max-w-[45%] shrink-0 text-right wrap-break-word text-muted-foreground", !r.online ? "text-destructive" : r.attention ? "text-warning" : r.on && "text-success")}>{r.online ? r.state : "Offline"}</span>;
}

const ROWS = 60;

// A device's entities in parts, as on its page
function parts(options: EntityOption[], devices: DeviceMap) {
  const diagnostic = (o: EntityOption) => resolve(o.ref, devices).reading?.group === "diagnostic";
  return [
    { title: "Controls", items: options.filter(o => o.kind !== "device" && o.kind !== "reading") },
    { title: "Sensors", items: options.filter(o => o.kind === "reading" && !diagnostic(o)) },
    { title: "Diagnostic", items: options.filter(o => o.kind === "reading" && diagnostic(o)) },
  ].filter(p => p.items.length);
}

// What a card shows, chosen beside the card: devices grouped as the person likes (GroupBy.tsx), each with its state now; one that offers more than itself opens in place. multi: several, ticked one by one
export function EntityChooser({ devices, areas, filter, chosen, multi, onPick }: {
  devices: DeviceMap; areas: Area[]; filter: Filter; chosen: EntityRef[]; multi?: boolean; onPick: (r: EntityRef) => void;
}) {
  const [query, setQuery] = useState("");
  const [by, setBy] = useGroupBy();
  const [open, setOpen] = useState<string | null>(chosen[0] && !multi ? refKey(chosen[0]) : null);
  const search = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState({ view: "", most: ROWS });
  const picked = new Set(chosen.map(entityKey));

  // With a mouse, ready to type (on a phone the keyboard would cover the list); the current choice in view
  useEffect(() => {
    if (matchMedia("(pointer: fine)").matches) search.current?.focus({ preventScroll: true });
    const box = list.current, row = box?.querySelector<HTMLElement>("[data-open]");
    if (!box || !row) return;
    // Again once the rows around it have their real heights (rows out of view only have an estimate)
    let left = 4, frame = 0;
    const place = () => { box.scrollTop = row.offsetTop - box.clientHeight / 4; if (--left) frame = requestAnimationFrame(place); };
    place();
    return () => cancelAnimationFrame(frame);
  }, []);

  // Opened near the bottom of the list: its entities scroll into view
  function toggle(key: string, row: HTMLElement) {
    setOpen(open === key ? null : key);
    if (open !== key) requestAnimationFrame(() => {
      const box = list.current;
      if (box && row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTo({ top: row.offsetTop - (row.parentElement?.firstElementChild?.clientHeight ?? 0), behavior: "smooth" });
    });
  }

  // A network client only when the card shows it already (chosen: a new list each time)
  const kept = chosen.map(refKey).join(" ");
  const all = useMemo(() => rowsOf(devices, filter, kept.split(" ")), [devices, filter, kept]);
  const groups = groupRows(searchRows(all, areas, query), areas, by);

  // By entity there can be thousands of rows: as many as fit a few screens (and the current choice), the next ones when
  // the end comes into view
  const entityRows = (items: Row[]) => items.flatMap(x => x.options.map(o => ({ x, o })));
  const limits = new Map<string, number>();
  let more = false;
  if (by === "entity") {
    const lists = groups.map(g => ({ key: g.key, rows: entityRows(g.rows) })), flat = lists.flatMap(l => l.rows);
    const chosenAt = query ? -1 : flat.findIndex(({ o }) => picked.has(entityKey(o.ref)));
    let room = Math.max(drawn.view === query ? drawn.most : ROWS, chosenAt + ROWS / 2);
    more = flat.length > room;
    for (const l of lists) { const n = Math.min(l.rows.length, Math.max(0, room)); limits.set(l.key, n); room -= l.rows.length; }
  }
  const most = [...limits.values()].reduce((a, n) => a + n, 0);
  useEffect(() => {
    if (!more || !end.current) return;
    const seen = new IntersectionObserver(e => { if (e.some(x => x.isIntersecting)) setDrawn({ view: query, most: most + ROWS }); });
    seen.observe(end.current);
    return () => seen.disconnect();
  }, [more, most, query]);

  const entity = (o: EntityOption, label: string) => {
    const on = picked.has(entityKey(o.ref));
    return (
      <button key={entityKey(o.ref)} type="button" onClick={() => onPick(o.ref)} aria-pressed={on} className={cn(line, "border-t border-border pl-[3.375rem]", on && "bg-primary/15")}>
        <span className="min-w-0 flex-1 wrap-break-word">{label}</span>
        <Value entity={o.ref} devices={devices} />
        {on && <Check aria-hidden className="h-4 w-4 shrink-0 text-brand" />}
      </button>
    );
  };

  return (
    <div className="flex max-h-[min(34rem,calc(100dvh-10rem))] min-h-0 flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative block min-w-48 flex-1">
          <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input ref={search} type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Name, brand, room, watts…" aria-label="Search devices and values" className="pl-8" />
      </label>
      <GroupBySelect value={by} onChange={setBy} />
      </div>
      <div ref={list} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-xl border border-edge">
        {groups.filter(g => by !== "entity" || limits.get(g.key)).map(({ key, name, Icon, rows: items }) => (
          <section key={key} aria-label={name}>
            <h3 className={cn(listTitle, "sticky top-0 z-10")}><Icon className="h-3.5 w-3.5 shrink-0 text-brand" /><span className="min-w-0 wrap-break-word">{name}</span></h3>
            {by === "entity" ? entityRows(items).slice(0, limits.get(key)).map(({ x, o }, n) => {
              const on = picked.has(entityKey(o.ref));
              return (
                <button key={entityKey(o.ref)} type="button" onClick={() => onPick(o.ref)} aria-pressed={on} data-open={on || undefined} className={cn(line, "[contain-intrinsic-size:auto_2.75rem] [content-visibility:auto]", n > 0 && "border-t border-border", on && "bg-primary/15")}>
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-brand"><DeviceIcon device={x.entry.device} /></span>
                  <span className="min-w-0 flex-1 wrap-break-word"><span className="font-medium">{x.entry.device.name}</span> <span className="text-muted-foreground">{o.label}</span></span>
                  <Value entity={o.ref} devices={devices} />
                  {on && <Check aria-hidden className="h-4 w-4 shrink-0 text-brand" />}
                </button>
              );
            }) : items.map((x, n) => {
              const { device } = x.entry, single = x.options.length === 1 && !x.found, first = x.options[0];
              const shown = !single && (x.found || open === x.key), mine = x.options.some(o => picked.has(entityKey(o.ref)));
              return (
                <div key={x.key} data-open={shown || (single && mine) || undefined} className={cn(n > 0 && "border-t border-border")}>
                  <button type="button" onClick={e => single ? onPick(first.ref) : toggle(x.key, e.currentTarget.parentElement!)}
                    {...(single ? { "aria-pressed": mine } : { "aria-expanded": shown })} className={cn(line, mine && "bg-primary/10")}>
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-brand"><DeviceIcon device={device} /></span>
                    <span className="min-w-0 flex-1 wrap-break-word"><span className="font-medium">{device.name}</span><span className="block text-xs text-muted-foreground">{modelText(x.entry)}</span></span>
                    <Value entity={single ? first.ref : { integrationId: x.entry.integration.id, deviceId: device.id }} devices={devices} />
                    {!single ? <ChevronDown aria-hidden className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", shown && "rotate-180")} /> : mine && <Check aria-hidden className="h-4 w-4 shrink-0 text-brand" />}
                  </button>
                  {shown && (
                    <div className="bg-muted/30">
                      {first.kind === "device" && entity(first, "Whole device")}
                      {parts(x.options, devices).map(p => (
                        <div key={p.title}>
                          <p className="border-t border-border pt-2 pb-1 pl-[3.375rem] text-xs font-semibold text-brand">{p.title}</p>
                          {p.items.map(o => entity(o, o.label))}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        ))}
        {more && <div ref={end} className="h-px" />}
        {!groups.length && <p className="px-4 py-6 text-center text-sm text-muted-foreground">{all.length ? "Nothing matches" : "No device has something for this card"}</p>}
      </div>
    </div>
  );
}
