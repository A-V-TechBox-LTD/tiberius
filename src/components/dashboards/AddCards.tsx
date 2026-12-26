"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, ChevronLeft, Clock, House, LayoutGrid, Search, Sparkles, Unplug, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DeviceIcon } from "@/components/integrations/DeviceCard";
import { PROVIDER_ICONS } from "@/lib/integrations/icons";
import { areaIcon, type Area } from "@/lib/location/area-types";
import { resolve, type EntityOption } from "@/lib/dashboards/entities";
import { modelText, rowsOf, searchRows, valueText, wanted, WANTS, type Row } from "@/lib/dashboards/find";
import { galleryOf } from "@/lib/dashboards/styles";
import { entityKey, type Draft } from "@/lib/dashboards/types";
import { cn } from "@/lib/utils";
import { useDash } from "./context";
import { ICONS } from "./icons";
import { Preview, Previews } from "./Preview";

const every = () => true;
const LIST = "List of devices";
const EXTRA = ["scenes", "people", "other"];   // kinds that are not devices

interface Offer { key: string; label: string; draft: Draft; short?: string }   // short: its name here, under the device's own
interface Found { x: Row; first: EntityOption[] }   // first: its values that were asked for
interface Choice { key: string; name: string; Icon: React.ElementType; count?: number }

const ofScene = (s: { id: number; name: string }): Offer => ({ key: `scene:${s.id}`, label: s.name, draft: { type: "button", action: "scene", sceneId: s.id } });

// Adding cards: the menus beside the search narrow the devices (what to see, area, integration); then, from left to right,
// the devices and everything the chosen one can show as finished cards with its values now. Press as many as wanted, from any device, and add them together. On a phone the
// device's cards follow the list of devices.
export function AddCards({ open, onOpenChange, areas, onAdd, onWeather }: { open: boolean; onOpenChange: (o: boolean) => void; areas: Area[]; onAdd: (d: Draft[]) => void; onWeather: () => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[calc(100dvh-4rem)] max-w-[min(90rem,calc(100vw-4rem))] flex-col gap-0 overflow-hidden p-0! max-md:h-[88dvh] max-md:max-w-none">
        <Chooser areas={areas} onAdd={onAdd} onWeather={onWeather} />
      </DialogContent>
    </Dialog>
  );
}

function Chooser({ areas, onAdd, onWeather }: { areas: Area[]; onAdd: (d: Draft[]) => void; onWeather: () => void }) {
  const { devices, scenes, plans } = useDash();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all"), [area, setArea] = useState("all"), [from, setFrom] = useState("all");
  const [device, setDevice] = useState<string | null>(null);   // the one whose cards are shown; on a wide screen the first until one is pressed
  const [chosen, setChosen] = useState<Offer[]>([]);
  const words = query.trim();

  const [people, all] = useMemo(() => {
    const rows = rowsOf(devices, every), person = (x: Row) => !!x.entry.device.person;
    return [rows.filter(person), rows.filter(x => !person(x))];
  }, [devices]);
  const areaOf = useMemo(() => new Map(areas.flatMap(a => a.devices.map(k => [k, String(a.id)] as const))), [areas]);
  // The devices of the chosen area and integration. A menu counts what choosing each would leave
  const inArea = useMemo(() => (x: Row, key: string) => key === "all" || (areaOf.get(x.key) ?? "none") === key, [areaOf]);
  const isFrom = (x: Row, key: string) => key === "all" || String(x.entry.integration.id) === key;
  const here = useMemo(() => all.filter(x => inArea(x, area) && isFrom(x, from)), [all, inArea, area, from]);
  const wants = useMemo(() => WANTS.map(w => ({ w, any: all.some(x => wanted(x, w)), found: here.flatMap((x): Found[] => { const first = wanted(x, w); return first ? [{ x, first }] : []; }) })).filter(g => g.any), [all, here]);
  const menus = useMemo(() => {
    const want = WANTS.find(w => w.key === kind), some = all.filter(x => !want || wanted(x, want));
    const count = (list: Omit<Choice, "count">[], is: (x: Row, key: string) => boolean, rows: Row[]): Choice[] => list.map(c => ({ ...c, count: rows.filter(x => is(x, c.key)).length }));
    const used = areas.filter(a => all.some(x => areaOf.get(x.key) === String(a.id)));
    return {
      areas: count([{ key: "all", name: "All areas", Icon: House }, ...used.map(a => ({ key: String(a.id), name: a.name, Icon: areaIcon(a.icon) as React.ElementType })), ...(used.length && all.some(x => !areaOf.has(x.key)) ? [{ key: "none", name: "No area", Icon: areaIcon("") as React.ElementType }] : [])], inArea, some.filter(x => isFrom(x, from))),
      from: count([{ key: "all", name: "All integrations", Icon: Unplug }, ...[...new Map(all.map(x => [x.entry.integration.id, x.entry.integration])).values()].sort((a, b) => a.name.localeCompare(b.name)).map(i => ({ key: String(i.id), name: i.name, Icon: PROVIDER_ICONS[i.provider] as React.ElementType }))], isFrom, some.filter(x => inArea(x, area))),
    };
  }, [all, areas, areaOf, inArea, kind, area, from]);

  const other = useMemo((): Offer[] => {
    const some = all.slice(0, 4).map(x => x.options[0].ref);
    return ([
      ...(plans?.length ? plans.map(p => [plans.length > 1 ? `Floorplan: ${p.name}` : "Floorplan", { type: "floorplan", planId: p.id }]) : [["Floorplan", { type: "floorplan" }]]), ["Clock and date", { type: "clock", show: "both", seconds: false }], ["Weather forecast", { type: "weather", days: 5 }],
      ["Heading", { type: "text", text: "Heading", size: "heading" }], ["Text", { type: "text", text: "A note", size: "text" }],
      [LIST, { type: "entities", entities: some }], ["Graph of several values", { type: "history", entities: [], hours: 24 }],
      ["Picture", { type: "picture", badges: [] }], ["Map of your zones", { type: "map" }],
    ] as [string, Draft][]).map(([label, draft]) => ({ key: draft.planId ? `floorplan:${draft.planId}` : label, label, draft, short: plans && plans.length > 1 ? plans.find(p => p.id === draft.planId)?.name : undefined }));
  }, [all, plans]);

  const who = useMemo((): Offer[] => people.length ? [
    { key: "who", label: "Who's home", draft: { type: "entities", name: "Who's home", entities: people.slice(0, 30).map(x => x.options[0].ref), alert: "never" } },
    ...people.map((x): Offer => ({ key: x.key, label: x.entry.device.name, draft: { type: "tile", entity: x.options[0].ref, parts: [], alert: "never" } })),
    { key: "people map", label: "Map with people", draft: { type: "map", people: true } },
  ] : [], [people]);

  // The chosen devices, or those of them the words find
  const list = useMemo((): Found[] => {
    if (EXTRA.includes(kind)) return [];
    const want = wants.find(g => g.w.key === kind), rows = want ? want.found : here.map(x => ({ x, first: [] }));
    if (words) return searchRows(rows.map(f => f.x), areas, words).map(x => x.found ? { x: all.find(a => a.key === x.key)!, first: x.options } : { x, first: rows.find(f => f.x.key === x.key)!.first });
    return kind === "power" ? [...rows].sort((a, b) => (b.x.entry.device.power ?? -1) - (a.x.entry.device.power ?? -1)) : rows;
  }, [words, all, areas, wants, here, kind]);
  const extras = useMemo(() => words ? kind !== "all" || area !== "all" || from !== "all" ? [] : [...who, ...other, ...scenes.map(ofScene)].filter(o => `${o.label}${who.includes(o) ? " people person" : ""}`.toLowerCase().includes(words.toLowerCase())) : kind === "scenes" ? scenes.map(ofScene) : kind === "people" ? who : kind === "other" ? other : [], [words, kind, area, from, who, other, scenes]);
  const askedWeather = extras.some(o => o.draft.type === "weather");
  useEffect(() => { if (askedWeather) onWeather(); }, [askedWeather, onWeather]);

  const pressed = list.find(f => f.x.key === device), shown = pressed ?? list[0];
  const groups = useMemo((): { title: string; offers: Offer[] }[] => {
    const own = shown ? galleryOf(shown.x.entry, shown.first, devices).map(g => ({ title: g.title, offers: g.cards.map(draft => { const label = resolve(draft.entity, devices).name, own = `${shown.x.entry.device.name} `; return { key: entityKey(draft.entity!), label, draft, short: !label.startsWith(own) ? undefined : draft.type === "button" ? own.trim() : label.slice(own.length) }; }) })) : [];
    return [...(extras.length && !pressed ? [{ title: own.length ? "Other cards" : "", offers: extras }] : []), ...own];
  }, [shown, pressed, extras, devices]);

  const toggle = (o: Offer) => setChosen(c => c.some(x => x.key === o.key) ? c.filter(x => x.key !== o.key) : [...c, o]);
  // A new list starts empty: its preview only shows what one looks like
  const add = () => onAdd(chosen.map(({ key, draft: d }) => key === LIST ? { ...d, entities: [] } : d));

  const kinds: Choice[] = [
    { key: "all", name: "All kinds", Icon: LayoutGrid, count: here.length },
    ...wants.map(({ w, found }) => ({ key: w.key, name: w.name, Icon: ICONS[w.icon] as React.ElementType, count: found.length })),
    ...(scenes.length ? [{ key: "scenes", name: "Scenes", Icon: Sparkles, count: scenes.length }] : []),
    ...(people.length ? [{ key: "people", name: "People", Icon: ICONS.users as React.ElementType, count: people.length }] : []),
    { key: "other", name: "Floorplan, clock, weather", Icon: Clock },
  ];
  const extra = EXTRA.includes(kind);
  const wide = !list.length;   // scenes, clock…: no device to choose first
  const picked = new Set(chosen.map(o => o.key));

  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border py-3 pr-14 pl-5 max-lg:pr-4 max-lg:pl-4 max-md:pt-6">
        <DialogTitle className="mr-2 shrink-0 max-md:sr-only">Add cards</DialogTitle>
        <DialogDescription className="sr-only">Choose what to see, then the device, then the cards to put on the page.</DialogDescription>
        <label className="relative block min-w-0 flex-1 max-lg:mr-10">
          <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" value={query} onChange={e => { setQuery(e.target.value); setDevice(null); if (extra) setKind("all"); }} placeholder="Name, brand, room…" aria-label="Search devices and values" className="pl-8" />
        </label>
        <div className={cn("flex min-w-0 gap-2 max-lg:basis-full", pressed && "max-lg:hidden")}>
          <Menu label="Kind" value={kind} choices={kinds} onChange={k => { setKind(k); setDevice(null); if (EXTRA.includes(k)) { setQuery(""); setArea("all"); setFrom("all"); } }} />
          {menus.areas.length > 1 && <Menu label="Area" value={area} choices={menus.areas} disabled={extra} onChange={k => { setArea(k); setDevice(null); }} />}
          {menus.from.length > 2 && <Menu label="Integration" value={from} choices={menus.from} disabled={extra} onChange={k => { setFrom(k); setDevice(null); }} />}
        </div>
      </div>

      <div className={cn("grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)]", !wide && "lg:grid-cols-[20rem_minmax(0,1fr)]")}>
        {!wide && (
          <div role="group" aria-label="Devices" className={cn("min-h-0 overflow-y-auto overscroll-contain border-border p-2.5 lg:border-r", pressed && "max-lg:hidden")}>
            {list.map(f => {
              const { x, first } = f, on = f === shown;
              return (
                <button key={x.key} type="button" aria-pressed={on} onClick={() => setDevice(x.key)}
                  className={cn("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors [contain-intrinsic-size:auto_3.25rem] [content-visibility:auto]", on ? "hover:bg-accent lg:bg-primary/15" : "hover:bg-accent")}>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-brand"><DeviceIcon device={x.entry.device} /></span>
                  <span className="min-w-0 flex-1 wrap-break-word"><span className="font-medium">{x.entry.device.name}</span><span className="block text-xs text-muted-foreground">{modelText(x.entry)}</span></span>
                  <span className={cn("max-w-[45%] shrink-0 text-right wrap-break-word tabular-nums", !x.entry.device.online ? "text-destructive" : first.length ? "font-semibold" : "text-muted-foreground")}>{valueText(x.entry, first, devices)}</span>
                </button>
              );
            })}
            {extras.length > 0 && <div className="lg:hidden"><Gallery groups={[{ title: "Other cards", offers: extras }]} picked={picked} onPick={toggle} /></div>}
          </div>
        )}

        <div className={cn("flex min-h-0 flex-col", !pressed && !wide && "max-lg:hidden")}>
          {shown && (
            <div className="flex shrink-0 items-center gap-2 px-4 pt-3">
              <Button variant="outline" size="icon" className="h-9 w-9 shrink-0 lg:hidden" onClick={() => setDevice(null)} aria-label="Back to the devices"><ChevronLeft className="h-4 w-4" /></Button>
              <p className="min-w-0 wrap-break-word"><span className="font-semibold">{shown.x.entry.device.name}</span> <span className="text-sm text-muted-foreground">{modelText(shown.x.entry)}</span></p>
            </div>
          )}
          <div key={`${kind}|${words}|${shown?.x.key}`} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pt-3">
            <Gallery groups={groups} picked={picked} onPick={toggle} />
            {!groups.length && <p className="py-6 text-center text-sm text-muted-foreground">{words ? "Nothing matches" : all.length ? "No devices here" : "No devices yet"}</p>}
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-3 border-t border-border px-4 py-3">
        <div aria-label="Chosen cards" className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto [scrollbar-width:none]">
          {chosen.map(o => (
            <button key={o.key} type="button" onClick={() => toggle(o)} aria-label={`Leave out ${o.label}`} className="flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-edge bg-card pr-2 pl-3 text-sm transition-colors hover:bg-accent">
              {o.label}<X aria-hidden className="h-3.5 w-3.5 text-muted-foreground" />
            </button>
          ))}
          {!chosen.length && <span className="text-sm text-muted-foreground">Press the cards you want</span>}
        </div>
        <Button onClick={add} disabled={!chosen.length} className="shrink-0">{chosen.length > 1 ? `Add ${chosen.length} cards` : "Add card"}</Button>
      </div>
    </>
  );
}

// One of the menus beside the search: what is chosen, with its icon (on a phone the menu's own name until something is); each choice with how many devices it leaves
function Menu({ label, value, choices, disabled, onChange }: { label: string; value: string; choices: Choice[]; disabled?: boolean; onChange: (key: string) => void }) {
  const now = choices.find(c => c.key === value) ?? choices[0];
  return (
    <Select value={now.key} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger aria-label={label} className={cn("min-w-0 gap-2 max-lg:w-auto max-lg:flex-auto max-md:gap-1 max-md:px-2 max-md:text-sm lg:w-auto lg:max-w-56", now.key !== "all" && "border-primary")}>
        <SelectValue><span className="flex min-w-0 items-center gap-2"><now.Icon aria-hidden className="h-4 w-4 shrink-0 text-brand max-md:hidden" /><span className="truncate max-md:hidden">{now.name}</span><span className="truncate md:hidden">{now.key === "all" ? label : now.name}</span></span></SelectValue>
      </SelectTrigger>
      <SelectContent align="end" className="max-h-(--radix-select-content-available-height)">
        {choices.map(({ key, name, Icon, count }) => (
          <SelectItem key={key} value={key} textValue={name} disabled={count === 0 && key !== now.key} className="*:last:min-w-0 *:last:flex-1">
            <span className="flex items-center gap-2.5"><Icon aria-hidden className="h-4 w-4 shrink-0 text-brand" /><span className="min-w-0 flex-1 truncate">{name}</span>{count !== undefined && <span className="pl-4 text-xs text-muted-foreground tabular-nums">{count}</span>}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function Gallery({ groups, picked, onPick }: { groups: { title: string; offers: Offer[] }[]; picked: Set<string>; onPick: (o: Offer) => void }) {
  return (
    <Previews drafts={groups.flatMap(g => g.offers.map(o => o.draft))}>
      <div className="space-y-4">
        {groups.map(g => (
          <section key={g.title} aria-label={g.title || "Cards"}>
            {g.title && <h3 className="mb-1.5 text-sm font-semibold">{g.title}</h3>}
            <div className="grid auto-rows-[8.5rem] grid-cols-[repeat(auto-fill,minmax(min(100%,13rem),1fr))] gap-3 max-md:grid-cols-2">
              {g.offers.map(o => (
                <div key={o.key} className="relative">
                  <Preview draft={o.short ? { ...o.draft, name: o.short } : o.draft} label={o.label} chosen={picked.has(o.key)} onPick={() => onPick(o)} className="h-full" />
                  {picked.has(o.key) && <span aria-hidden className="pointer-events-none absolute -top-2 -right-2 flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground shadow"><Check className="h-4 w-4" /></span>}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </Previews>
  );
}
