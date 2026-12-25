"use client";

import "react-grid-layout/css/styles.css";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { GridLayout, useContainerWidth, type Layout as GridItems } from "react-grid-layout";
import { createScaledStrategy } from "react-grid-layout/core";
import { toast } from "sonner";
import { ChevronLeft, Plus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDateTime } from "@/components/DateTimeProvider";
import { deviceHref, runControl } from "@/components/integrations/device-ui";
import type { PeopleNow } from "@/lib/dashboards/people";
import { titleOf, withPeople, type DeviceMap } from "@/lib/dashboards/entities";
import { noticesOf } from "@/lib/dashboards/notices";
import { buttonSize, commonSize, COLS, MAX_CARDS, MAX_PAGES, entityKey, freePlace, graphRefs, isEmpty, newCard, refKey, type Card, type Draft, type EntityRef, type Layout } from "@/lib/dashboards/types";
import { merge, type Named } from "@/lib/dashboards/merge";
import type { Series } from "@/lib/dashboards/samples";
import type { Area } from "@/lib/location/area-types";
import type { Zone } from "@/lib/location/zone-types";
import type { IntegrationDevices } from "@/lib/integrations/types";
import { cn } from "@/lib/utils";
import { appendSamples, useLive } from "@/lib/live-client";
import { AiChat, CHAT_AND_PAGE, CHAT_SIDE, ChatSheet, useAiChat } from "@/components/ai/AiChat";
import type { Said } from "@/lib/ai-chat/types";
import type { AiChoice } from "@/lib/integrations/types";
import { pageWrapper } from "@/lib/ui-conventions";
import { DashContext, type Dash } from "./context";
import { DashCard } from "./cards";
import { AddCards } from "./AddCards";
import { CardTools } from "./CardTools";
import { DeleteDashboard } from "./DeleteDashboard";
import { DashboardLinks } from "./DashboardLinks";
import type { Addresses } from "@/lib/dashboards/access";
import { PageBar } from "./PageBar";
import { DRAWN, floatingBar, gridMetrics, useRem } from "./grid";
import { useAutosave } from "./use-autosave";
import { useVideos } from "./use-videos";
import { useWeather } from "./use-weather";

const uid = () => Math.random().toString(36).slice(2, 10);
// The chosen card: framed, with a corner to take hold of
const CHOSEN = "outline-2 [outline-style:solid] outline-primary [&>.react-resizable-handle]:translate-1/3 [&>.react-resizable-handle]:rounded-md [&>.react-resizable-handle]:bg-primary [&>.react-resizable-handle]:ring-2 [&>.react-resizable-handle]:ring-background [&>.react-resizable-handle]:after:border-primary-foreground!";
// A header button is only its icon when the header (narrower with the chat open) has no room for the words
const HEAD = "@max-5xl:h-9 @max-5xl:w-9 @max-5xl:px-0";

// What the chat on the Dashboards page and in a dashboard is for (read out by screen readers)
const DASHBOARD_HINT = "Say what the dashboard should show";

// One dashboard, with the AI chat on the left when one is connected: Add cards in the header opens AddCards; cards are moved and resized on a fine
// grid (they don't act while arranging) and the chosen one is changed where it stands (CardTools). Page buttons along
// the bottom. Every change is saved on its own a moment later.
export function DashboardEditor({ initial, said, ais }: { initial: { id: number; name: string; number: number; addresses: Addresses; layout: Layout; updatedAt: string | null; version: string }; said: Said[]; ais: AiChoice[] }) {
  const router = useRouter();
  const { formatTime } = useDateTime();
  const [name, setName] = useState(initial.name);
  const [layout, setLayout] = useState<Layout>(initial.layout);
  const [pageId, setPageId] = useState(initial.layout.pages[0].id);
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  // Open when there is a talk to go on with, or nothing on the pages yet
  const [chatOpen, setChatOpen] = useState(ais.length > 0 && said.length > 0);
  const [chatSheet, setChatSheet] = useState(false);
  const [all, setDevices] = useState<DeviceMap>({});   // without people: those come with the context
  const [context, setContext] = useState<{ scenes: { id: number; name: string }[]; zones: Zone[]; people: PeopleNow }>({ scenes: [], zones: [], people: { devices: {}, onMap: [] } });
  const devices = useMemo(() => withPeople(all, context.people.devices), [all, context.people.devices]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [series, setSeries] = useState<Record<string, Series>>({});
  const [phone, setPhone] = useState(false);
  // On a phone the chosen card stays chosen when its sheet is closed: it can then be dragged
  const [sheet, setSheet] = useState(true);
  // With a finger only the chosen card is dragged, so that the page still scrolls on the others
  const [touch, setTouch] = useState(false);
  const dragging = useRef(false);
  const [moving, setMoving] = useState(false);
  const grid = useRef<HTMLDivElement>(null);
  const [wantsWeather, setWantsWeather] = useState(false);   // the gallery shows a forecast card
  const askWeather = useCallback(() => setWantsWeather(true), []);

  useEffect(() => {
    const m = matchMedia("(max-width: 63.999rem)");
    const on = () => setPhone(m.matches);
    const start = () => { on(); setTouch(matchMedia("(pointer: coarse)").matches); };
    start();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);

  // Every device (the chooser and the cards' preview), the scenes and zones, the areas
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
  // Changes as they happen (the device hub, over the live stream), and each minute's graph values
  useLive("devices", m => setDevices(all => {
    const next = { ...all };
    for (const device of m.devices) next[`${m.integration.id}:${device.id}`] = { integration: m.integration, device };
    return next;
  }));
  useLive("samples", m => setSeries(all => appendSamples(all, m.rows)));
  const hasWeather = wantsWeather || layout.pages.some(p => p.cards.some(c => c.type === "weather"));
  const weather = useWeather("/api/management/dashboards/weather", hasWeather);
  const graphKey = layout.pages.flatMap(p => p.cards.flatMap(c => graphRefs(c).map(r => `${entityKey(r)}@${c.hours ?? 24}`))).sort().join(",");
  useEffect(() => {
    const items = [...new Map(layout.pages.flatMap(p => p.cards.flatMap(c => graphRefs(c).map(ref => [`${entityKey(ref)}@${c.hours ?? 24}`, { ref, hours: c.hours ?? 24 }] as const)))).values()];
    // The server takes 60 at a time
    for (let n = 0; n < items.length; n += 60) {
      fetch("/api/management/dashboards/history", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: items.slice(n, n + 60) }) })
        .then(r => r.json()).then(j => j.series && setSeries(all => ({ ...all, ...j.series }))).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- graphKey says when the graphs' entities change
  }, [graphKey]);

  const saved = useAutosave(initial, name, layout);

  // The AI's pages (or the ones before them, on Undo), saved like any change; the first page that changed is shown. What
  // was changed by hand since the AI was asked (or, on Undo, since it answered) stays
  const current = useRef<Named>({ name, layout });
  useEffect(() => { current.current = { name, layout }; });
  const asked = useRef<{ base: Named; before: Named | null } | null>(null);   // while the AI answers: what it works on
  const answers = useRef(new WeakMap<Layout, Named>());   // what each answer made of the pages before it
  const showPages = useCallback((d: Named) => {
    const mine = current.current, now = asked.current;
    let next: Named;
    if (now) {
      next = merge(now.base, mine, d);
      now.before ??= mine;
      now.base = d;
      answers.current.set(now.before.layout, next);
    } else {
      const after = answers.current.get(d.layout);
      next = after ? merge(after, mine, d) : d;
    }
    current.current = next;
    const was = new Map(mine.layout.pages.map(p => [p.id, JSON.stringify(p)])), changed = next.layout.pages.filter(p => was.get(p.id) !== JSON.stringify(p));
    if (changed.length && !changed.some(p => p.id === pageId)) setPageId(changed[0].id);
    setName(next.name);
    setLayout(next.layout);
    setSelected(null);
  }, [pageId]);
  const narrow = () => matchMedia("(max-width: 63.999rem)").matches;
  const chat = useAiChat({ url: `/api/management/dashboards/${initial.id}`, said, ais, now: () => ({ name, layout }), onResult: showPages });
  const answering = chat.status !== null;
  useLayoutEffect(() => { asked.current = answering ? { base: current.current, before: null } : null; }, [answering]);

  const page = layout.pages.find(p => p.id === pageId) ?? layout.pages[0];
  const card = page.cards.find(c => c.id === selected) ?? null;
  const setCards = useCallback((f: (cards: Card[]) => Card[]) => setLayout(l => ({ ...l, pages: l.pages.map(p => p.id === page.id ? { ...p, cards: f(p.cards) } : p) })), [page.id]);

  function add(drafts: Draft[]) {
    const added: Card[] = [];
    for (const d of drafts.slice(0, MAX_CARDS - page.cards.length)) added.push(newCard(d, uid(), [...page.cards, ...added]));
    if (added.length < drafts.length) toast.error(`A page holds ${MAX_CARDS} cards: ${drafts.length - added.length} left out`);
    setCards(cards => [...cards, ...added]);
    setAdding(false);
    // A list, graph or picture that has nothing to show yet asks for it
    setSelected(added.find(isEmpty)?.id ?? null);
    setSheet(true);
    requestAnimationFrame(() => requestAnimationFrame(() => grid.current?.querySelector(`[data-card="${added[0]?.id}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" })));
  }

  const videos = useVideos(page.cards);
  const dash: Dash = useMemo(() => ({
    devices,
    setDevice: (t, change) => setDevices(d => { const k = refKey(t as EntityRef); return d[k] ? { ...d, [k]: { ...d[k], device: change(d[k].device) } } : d; }),
    run: async (t, key, label, value, valueLabel) => {
      const e = devices[refKey(t as EntityRef)];
      return e ? runControl(e.integration, e.device, key, label, value, valueLabel) : false;
    },
    runScene: async () => {},
    scenes: context.scenes,
    camera: t => {
      const q = `?device=${encodeURIComponent(t.deviceId)}`;
      return { live: `/api/management/integrations/${t.integrationId}/live${q}`, picture: `/api/management/integrations/${t.integrationId}/snapshot${q}` };
    },
    touch: t => `/api/management/integrations/${t.integrationId}/screen?device=${encodeURIComponent(t.deviceId)}`,
    vacuumMap: t => `/api/management/integrations/${t.integrationId}/map?device=${encodeURIComponent(t.deviceId)}`,
    songs: t => `/api/management/integrations/${t.integrationId}/songs?`,
    image: id => `/api/management/dashboards/${initial.id}/images/${id}`,
    videos, series, weather, zones: context.zones, onMap: context.people.onMap, editing: true,
    href: t => deviceHref(devices[refKey(t)]?.integration.number ?? 0, t.deviceId),
  }), [devices, context, videos, series, weather, initial.id]);

  const { width, containerRef, mounted } = useContainerWidth({ measureBeforeMount: true });
  const rem = useRem();
  const wide = rem * (DRAWN + 1), scale = width / wide;   // 1: the padding on both sides
  const strategy = useMemo(() => createScaledStrategy(scale), [scale]);
  // The scaled grid takes its scaled height on the page, also while a card is dragged below the others
  const [gridHeight, setGridHeight] = useState<number | null>(null);
  const reduced = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const seen = new ResizeObserver(([e]) => setGridHeight(e.contentRect.height));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  const m = gridMetrics(rem * DRAWN, rem);
  const items: GridItems = page.cards.map(c => ({ i: c.id, x: c.x, y: c.y, w: c.w, h: c.h, minW: 1, minH: 1, maxW: COLS }));
  const onLayoutChange = (next: GridItems) => {
    const changed = next.some(n => { const c = page.cards.find(x => x.id === n.i); return c && (c.x !== n.x || c.y !== n.y || c.w !== n.w || c.h !== n.h); });
    if (changed) setCards(cards => cards.map(c => { const n = next.find(x => x.i === c.id); return n ? { ...c, x: n.x, y: n.y, w: n.w, h: n.h } : c; }));
  };

  const notices = Object.fromEntries(layout.pages.map(p => [p.id, noticesOf(p, devices)]));
  const cardCount = layout.pages.reduce((n, p) => n + p.cards.length, 0);

  // Onto the card as it is by then: it may have been moved or renamed meanwhile
  async function uploadImage(id: string, file: File) {
    const body = new FormData();
    body.set("file", file);
    const res = await fetch(`/api/management/dashboards/${initial.id}/images`, { method: "POST", body }).catch(() => null);
    const j = await res?.json().catch(() => null);
    if (!res?.ok) { toast.error(j?.error ?? "Couldn't upload the picture"); return; }
    setCards(cards => cards.map(c => c.id === id ? { ...c, imageId: j.id as number } : c));
  }

  const status = saved.state === "saving" ? "Saving…" : saved.state === "error" ? "Not saved" : saved.at ? `Saved ${formatTime(saved.at)}` : "Saved";
  return (
    <DashContext.Provider value={dash}>
    <div className={CHAT_AND_PAGE}>
      {chatOpen && <AiChat chat={chat} className={CHAT_SIDE} />}
      <div className={cn(pageWrapper, "flex flex-col pb-0! max-md:min-h-[calc(100dvh-8.5rem-env(safe-area-inset-top))]")}>
      {/* One line: back, the name (edit in place), saved, totals; Local, Public, Open, Delete and Add cards on the right */}
      <div className="@container mb-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button asChild variant="outline" size="icon" className="h-9 w-9 shrink-0 max-md:hidden"><Link href="/user/management/dashboards" aria-label="Back to Dashboards"><ChevronLeft className="h-4 w-4" /></Link></Button>
        <input value={name} maxLength={100} onChange={e => setName(e.target.value)} aria-label="Dashboard name"
          className="ui-page-title min-w-0 max-w-full flex-1 basis-40 rounded-md bg-transparent text-xl font-semibold tracking-tight outline-none hover:bg-accent/50 focus:bg-accent/50 md:flex-none md:text-2xl [field-sizing:content]" />
        <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", saved.state === "error" ? "bg-destructive/15 text-destructive" : "bg-success/15 text-success")}>{status}</span>
        <span className="text-sm text-muted-foreground @max-4xl:hidden">{layout.pages.length} page{layout.pages.length === 1 ? "" : "s"} · {cardCount} card{cardCount === 1 ? "" : "s"}</span>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {ais.length > 0 && <Button variant="outline" onClick={() => narrow() ? setChatSheet(true) : setChatOpen(o => !o)} aria-label="AI" aria-pressed={chatOpen} title="AI" className={cn(HEAD, chatOpen && "lg:bg-accent")}><Sparkles className="h-4 w-4 text-brand @5xl:mr-1.5" /><span className="@max-5xl:hidden">AI</span></Button>}
          <DashboardLinks name={name} number={initial.number} addresses={initial.addresses} className={HEAD} label="@max-5xl:hidden" openClassName="max-md:h-9 max-md:w-9" />
          <DeleteDashboard className="max-md:h-9 max-md:w-9" id={initial.id} name={name} onDeleted={() => router.push("/user/management/dashboards")} />
          <Button onClick={() => { setSelected(null); setAdding(true); }} disabled={page.cards.length >= MAX_CARDS} title={page.cards.length >= MAX_CARDS ? `A page holds ${MAX_CARDS} cards` : undefined} aria-label="Add cards" className="@max-md:h-9 @max-md:w-9 @max-md:px-0"><Plus className="h-4 w-4 @md:mr-1.5" /><span className="@max-md:hidden">Add cards</span></Button>
        </div>
      </div>
      </div>

      {/* Each press starts afresh: a drag whose end was never reported must not keep the cards from being chosen */}
      <div ref={grid} className="relative flex flex-1 flex-col" onPointerDownCapture={e => { dragging.current = false; setMoving(false); setTouch(e.pointerType === "touch"); }}
        onPointerUp={e => { if (phone && grid.current?.contains(e.target as Element) && !(e.target as Element).closest("[data-card]")) setSelected(null); }}>
          <div ref={containerRef} className="relative flex-1 rounded-xl border border-dashed border-edge bg-muted/20 [&_.react-resizable-handle]:h-[min(1.25rem,50%)] [&_.react-resizable-handle]:w-[min(1.25rem,40%)]">
            {mounted && width > 0 && (
              <div style={{ height: gridHeight === null ? undefined : gridHeight * scale }}><div ref={reduced} className="relative origin-top-left" style={{ width: wide, transform: `scale(${scale})` }}>
              <GridLayout width={wide} positionStrategy={strategy} style={{ minHeight: `${50 / scale}dvh` }} layout={items} onLayoutChange={onLayoutChange} className="[&_.react-grid-placeholder]:rounded-xl [&_.react-grid-placeholder]:bg-primary!"
                gridConfig={{ cols: COLS, rowHeight: m.row - m.gap, margin: [m.gap, m.gap], containerPadding: [m.gap, m.gap] }}
                dragConfig={{ enabled: true, threshold: 6, cancel: "[data-fixed]" }} resizeConfig={{ enabled: true, handles: ["se"] }}
                onDragStart={() => { dragging.current = true; setMoving(true); }} onDragStop={() => { setMoving(false); setTimeout(() => { dragging.current = false; }, 0); }}
                onResizeStart={() => { dragging.current = true; setMoving(true); }} onResizeStop={() => { setMoving(false); setTimeout(() => { dragging.current = false; }, 0); }}>
                {page.cards.map(c => (
                  <div key={c.id} data-card={c.id} data-fixed={touch && selected !== c.id ? "" : undefined} className={cn("cursor-grab rounded-xl outline-offset-2", selected === c.id ? CHOSEN : "hover:outline-2 hover:outline-primary/50 hover:[outline-style:solid]")}
                    // Not onClick: on a touch screen the grid takes the tap for the start of a drag, and no click follows
                    onPointerUp={() => { if (!dragging.current) { setSelected(c.id); setSheet(true); } }}
                    tabIndex={0} role="button" aria-label={`Card: ${titleOf(c, dash.devices)}`} aria-pressed={selected === c.id}
                    onKeyDown={e => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setSelected(c.id); setSheet(true); } }}>
                    <div inert className="h-full">
                      <DashCard card={c} />
                    </div>
                  </div>
                ))}
              </GridLayout>
              </div></div>
            )}
            {!page.cards.length && <p className="pointer-events-none absolute inset-0 grid place-items-center p-4 text-center text-sm text-muted-foreground">No cards on this page yet</p>}
          </div>
          {card && !moving && (sheet || !phone) && (
            <CardTools key={card.id} card={card} grid={grid} areas={areas} phone={phone} full={page.cards.length >= MAX_CARDS} uploadImage={file => uploadImage(card.id, file)}
              onChange={c => setCards(cards => cards.map(x => x.id === c.id ? c : x))}
              onDuplicate={() => { const c = { ...card, id: uid(), ...freePlace(page.cards, card.w, card.h) }; setCards(cards => [...cards, c]); setSelected(c.id); }}
              onClose={() => phone ? setSheet(false) : setSelected(null)}
              onRemove={() => { setCards(cards => cards.filter(x => x.id !== card.id)); setSelected(null); }} />
          )}
      </div>
          {/* Always at the bottom of the page's panel (on a phone over the tab bar), however long the page is */}
          <div className={cn(floatingBar, "pointer-events-none z-20 flex justify-center")}>
            <PageBar pages={layout.pages} current={page.id} onSelect={id => { setPageId(id); setSelected(null); }} notices={notices}
              edit={{
                full: layout.pages.length >= MAX_PAGES,
                hidden: layout.bar === false,
                onHide: hide => setLayout(l => ({ ...l, bar: hide ? false : undefined })),
                onSize: (id, size) => setLayout(l => ({ ...l, pages: l.pages.map(p => id === null || p.id === id ? { ...p, ...buttonSize(p), ...size } : p) })),
                onAdd: name => { const p = { ...commonSize(layout.pages), id: uid(), name, cards: [] }; setLayout(l => ({ ...l, pages: [...l.pages, p] })); setPageId(p.id); setSelected(null); },
                onRename: (id, name) => setLayout(l => ({ ...l, pages: l.pages.map(p => p.id === id ? { ...p, name } : p) })),
                onMove: (id, to) => setLayout(l => { const pages = l.pages.filter(p => p.id !== id); pages.splice(to, 0, l.pages.find(p => p.id === id)!); return { ...l, pages }; }),
                onDelete: id => { const rest = layout.pages.filter(p => p.id !== id); setLayout({ ...layout, pages: rest }); if (id === page.id) { setPageId(rest[0].id); setSelected(null); } },
              }} />
          </div>

      </div>
    </div>
      <ChatSheet open={chatSheet} onOpenChange={setChatSheet} chat={chat} hint={DASHBOARD_HINT} />
      <AddCards open={adding} onOpenChange={setAdding} areas={areas} onAdd={add} onWeather={askWeather} />

    </DashContext.Provider>
  );
}
