"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { WifiOff } from "lucide-react";
import type { PeopleNow } from "@/lib/dashboards/people";
import { withPeople, type DeviceMap } from "@/lib/dashboards/entities";
import { noticesOf } from "@/lib/dashboards/notices";
import { MAX_VIDEOS_WALL, graphRefs, refKey, COLS, type EntityRef, type Layout, type OnMap } from "@/lib/dashboards/types";
import type { Series } from "@/lib/dashboards/samples";
import type { SavedPlan } from "@/lib/floorplan/types";
import type { Zone } from "@/lib/location/zone-types";
import type { Device } from "@/lib/integrations/types";
import { DashContext, type Dash } from "./context";
import { DashCard } from "./cards";
import { PageBar } from "./PageBar";
import { DRAWN, PHONE, floatingBar, gridMetrics, phoneHeight, phoneSpan, readingOrder, rowsOf, useRem } from "./grid";
import { DateTimeProvider } from "@/components/DateTimeProvider";
import type { DateTimePrefs } from "@/lib/datetime";
import { appendSamples, type LiveSamples } from "@/lib/live-client";
import { cn } from "@/lib/utils";
import { useVideos } from "./use-videos";
import { useWeather } from "./use-weather";

export interface KioskState { version: string; name: string; layout: Layout; plans: SavedPlan[] | null; devices: DeviceMap; scenes: { id: number; name: string }[]; zones: Zone[]; onMap: OnMap[]; prefs: DateTimePrefs; failed: Record<number, string> }   // failed: the integrations not answering now

const SETTLE_MS = 11_000;        // a cloud device has told its new state by then
const STATE_MS = 60_000;         // what no event tells (the scenes' names, the zones, removed devices), and all of it when the stream doesn't get through
const GRAPHS_MS = 3600_000;      // a graph's points thinned again
// Where the cards are reaches to the screen's edges and the page buttons (as much as the screen's own padding and gap below), so
// that scrolling doesn't cut the cards' shadows along their sides
const AREA = "min-h-0 flex-1 -mx-[clamp(0.5rem,1.5vw,1.25rem)] -mt-[clamp(0.5rem,1.5vw,1.25rem)] -mb-[clamp(0.5rem,1.5vh,1rem)] px-[clamp(0.5rem,1.5vw,1.25rem)] pt-[clamp(0.5rem,1.5vw,1.25rem)] pb-[clamp(0.5rem,1.5vh,1rem)]";
const SILENT_MS = 45_000;        // the stream pings every 15 s

// Sent to Tiberius; why it wasn't done, in words
async function send(url: string, body: object, ms: number, otherwise: string): Promise<{ json: { failed?: string[] } | null; error: string | null }> {
  let late = false;
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) })
    .catch(err => { late = (err as Error).name === "TimeoutError"; return null; });
  const json = await res?.json().catch(() => null);
  return { json, error: res?.ok ? null : json?.error ?? (res || late ? otherwise : "No connection to Tiberius") };
}

// A dashboard on a wall screen, opened by its number: full screen from the first tap, the screen kept awake, the pages'
// buttons along the bottom with a red count where something wants attention. Device changes arrive over the screen's
// event stream as they happen (nothing is polled from here); each (re)connection reads the whole state once.
// The grid fills the screen; on a phone the cards stack in one column.
// `embedded`: the same inside a page of the app (Home), as wide as the page and as long as it needs.
export function Kiosk({ token, initial, embedded }: { token: string; initial: KioskState; embedded?: boolean }) {
  const router = useRouter();
  const base = `/api/kiosk/${token}`;
  const [state, setState] = useState<KioskState>(initial);
  const [pageId, setPageId] = useState(initial.layout.pages[0].id);
  const [offline, setOffline] = useState(false);
  const [series, setSeries] = useState<Record<string, Series>>({});
  const busy = useRef(0), due = useRef(false);   // due: to be read once no control is being sent
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const read = useRef<() => Promise<void>>(async () => {});
  const load = useCallback(() => read.current(), []);
  useEffect(() => {
    read.current = async () => {
      clearTimeout(timer.current);
      if (busy.current) { due.current = true; return; }
      due.current = false;
      const res = await fetch(base, { cache: "no-store", signal: AbortSignal.timeout(20_000) }).catch(() => null);
      // The dashboard was deleted, or the sign-in is over: the page sees what is there now
      if (res?.status === 404 || res?.status === 401) { if (embedded) router.refresh(); else location.reload(); return; }
      const json = res?.ok ? await res.json().catch(() => null) as KioskState | null : null;
      setOffline(!json);
      if (!json) { clearTimeout(timer.current); timer.current = setTimeout(load, 5_000); }
      // Tiberius was updated: the page is opened again, else this screen would go on with the old one (once for each version)
      else if (!embedded && json.version && json.version !== initial.version && sessionStorage.getItem("reloaded") !== json.version) { sessionStorage.setItem("reloaded", json.version); location.reload(); }
      else if (busy.current) due.current = true;
      else setState(json);
    };
  }, [base, load, embedded, router, initial.version]);
  // A control was sent: what waited is read now, and once more when the device has had time to change. One that took the
  // command without doing it would else keep showing what was pressed
  const done = useCallback(() => {
    if (--busy.current) return;
    if (due.current) load();
    clearTimeout(timer.current);
    timer.current = setTimeout(load, SETTLE_MS);
  }, [load]);
  useEffect(() => {
    const t = setInterval(load, STATE_MS);
    return () => { clearInterval(t); clearTimeout(timer.current); };
  }, [load]);

  const cards = useMemo(() => state.layout.pages.flatMap(p => p.cards), [state.layout]);
  const hasGraphs = cards.some(c => graphRefs(c).length > 0);
  const hasWeather = cards.some(c => c.type === "weather");
  const loadGraphs = useCallback(async () => {
    const j = await fetch(`${base}/history`, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null);
    if (j) setSeries(j.series);
  }, [base]);

  useEffect(() => {
    if (!hasGraphs) return;
    const t = setInterval(loadGraphs, GRAPHS_MS);
    return () => clearInterval(t);
  }, [hasGraphs, loadGraphs]);

  // The event stream: on each connection the whole state (and the graphs) once, then only changes. A new layout
  // (the dashboard was edited) opens a new stream for its devices
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    let source: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let closed = false, heard = Date.now();
    const open = () => {
      source = new EventSource(`${base}/events`);
      for (const type of ["hello", "devices", "samples", "people", "layout", "answering", "ping"]) source.addEventListener(type, () => { heard = Date.now(); });
      source.addEventListener("hello", () => { setOffline(false); load(); if (hasGraphs) loadGraphs(); });
      source.addEventListener("devices", e => {
        const { devices } = JSON.parse((e as MessageEvent).data) as { devices: DeviceMap };
        setState(s => ({ ...s, devices: { ...s.devices, ...devices } }));
      });
      source.addEventListener("people", e => {
        const now = JSON.parse((e as MessageEvent).data) as PeopleNow;
        setState(s => ({ ...s, onMap: now.onMap, devices: withPeople(s.devices, now.devices) }));
      });
      source.addEventListener("answering", e => {
        const { id, name, failed } = JSON.parse((e as MessageEvent).data) as { id: number; name: string; failed: boolean };
        setState(s => { const { [id]: _was, ...others } = s.failed; void _was; return { ...s, failed: failed ? { ...others, [id]: name } : others }; });
      });
      source.addEventListener("samples", e => {
        const { rows } = JSON.parse((e as MessageEvent).data) as LiveSamples;
        setSeries(all => appendSamples(all, rows));
      });
      source.addEventListener("layout", () => setGeneration(n => n + 1));
      source.onerror = () => {
        setOffline(true);
        if (source?.readyState === EventSource.CLOSED) load();   // still a dashboard?
        // Closed for good (an HTTP error: the link was removed, or a proxy's 502 during an update): opened again later
        if (!closed && source?.readyState === EventSource.CLOSED) retry = setTimeout(open, 10_000);
      };
    };
    open();
    // A connection that died without a word (Wi-Fi lost, the screen asleep) is opened again
    const silent = setInterval(() => {
      if (Date.now() - heard < SILENT_MS || source?.readyState === EventSource.CLOSED) return;
      heard = Date.now();
      setOffline(true);
      source?.close();
      open();
    }, SILENT_MS / 3);
    // Shown again (a wall display stops a page that isn't in front) or back on the network: everything is read at once, and
    // the stream is opened again when it has missed a ping
    const back = () => {
      if (document.visibilityState !== "visible") return;
      load();
      if (Date.now() - heard < SILENT_MS / 2) return;
      heard = Date.now();
      clearTimeout(retry);
      source?.close();
      open();
    };
    document.addEventListener("visibilitychange", back);
    document.addEventListener("resume", back);
    window.addEventListener("online", back);
    return () => {
      closed = true; clearInterval(silent); clearTimeout(retry); source?.close();
      document.removeEventListener("visibilitychange", back); document.removeEventListener("resume", back); window.removeEventListener("online", back);
    };
  }, [base, load, loadGraphs, hasGraphs, generation]);

  const weather = useWeather(`${base}/weather`, hasWeather);
  const page = state.layout.pages.find(p => p.id === pageId) ?? state.layout.pages[0];
  const videos = useVideos(page.cards, MAX_VIDEOS_WALL);

  // Full screen and an awake screen: browsers allow both only after a tap
  useEffect(() => {
    if (embedded) return;
    let lock: { released: boolean; release(): Promise<void> } | null = null, asking = false, over = false;
    const nav = navigator as Navigator & { wakeLock?: { request(type: "screen"): Promise<{ released: boolean; release(): Promise<void> }> } };
    // One at a time: the browser lets it go when the page is hidden
    const awake = async () => {
      if (document.visibilityState !== "visible" || !nav.wakeLock || asking || (lock && !lock.released)) return;
      asking = true;
      lock = await nav.wakeLock.request("screen").catch(() => null);
      asking = false;
      if (over) lock?.release().catch(() => {});
    };
    const first = () => {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
      awake();
    };
    awake();
    document.addEventListener("pointerdown", first);
    document.addEventListener("visibilitychange", awake);
    return () => { over = true; document.removeEventListener("pointerdown", first); document.removeEventListener("visibilitychange", awake); lock?.release().catch(() => {}); };
  }, [embedded]);

  const dash: Dash = useMemo(() => ({
    devices: state.devices,
    setDevice: (t, change: (d: Device) => Device) => setState(s => {
      const key = refKey(t as EntityRef), e = s.devices[key];
      return e ? { ...s, devices: { ...s.devices, [key]: { ...e, device: change(e.device) } } } : s;
    }),
    run: async (t, key, _label, value, valueLabel) => {
      busy.current++;
      const { error } = await send(`${base}/action`, { ...t, key, value, valueLabel }, 30_000, "The device didn't respond");
      done();
      if (error) toast.error(error, { duration: 8000 });
      return !error;
    },
    runScene: async id => {
      busy.current++;
      const { json, error } = await send(`${base}/scene`, { sceneId: id }, 90_000, "The scene didn't run");
      due.current = true;
      done();
      if (error) toast.error(error, { duration: 8000 });
      else if (json?.failed?.length) toast.error(`Not all done: ${json.failed.join("; ")}`, { duration: 10000 });
      else toast.success(`${state.scenes.find(s => s.id === id)?.name ?? "Scene"} done`);
    },
    scenes: state.scenes,
    camera: t => {
      const q = `?device=${encodeURIComponent(`${t.integrationId}:${t.deviceId}`)}`;
      return { live: `${base}/live${q}`, picture: `${base}/snapshot${q}` };
    },
    touch: t => `${base}/screen?device=${encodeURIComponent(`${t.integrationId}:${t.deviceId}`)}`,
    vacuumMap: t => `${base}/map?device=${encodeURIComponent(`${t.integrationId}:${t.deviceId}`)}`,
    songs: t => `${base}/songs?device=${encodeURIComponent(`${t.integrationId}:${t.deviceId}`)}&`,
    image: id => `${base}/image/${id}`, planImage: (_plan, id) => `${base}/image/${id}`, plans: state.plans,
    videos, series, weather, zones: state.zones, onMap: state.onMap, editing: false, href: null,
  }), [state, base, videos, series, weather, done]);

  // Without page buttons: a finger across the page, not starting on something that is itself dragged
  const from = useRef<{ x: number; y: number } | null>(null);
  const swipe = state.layout.bar === false && state.layout.pages.length > 1 ? {
    style: { touchAction: "pan-y pinch-zoom" },
    onPointerDown: (e: React.PointerEvent) => { from.current = (e.target as Element).closest("input,[popover],[role=dialog],[data-screen],.leaflet-container") ? null : { x: e.clientX, y: e.clientY }; },
    onPointerCancel: () => { from.current = null; },
    onPointerUp: (e: React.PointerEvent) => {
      const at = from.current, across = at ? e.clientX - at.x : 0;
      from.current = null;
      if (!at || Math.abs(across) < 60 || Math.abs(across) < 2 * Math.abs(e.clientY - at.y)) return;
      const n = state.layout.pages.findIndex(p => p.id === page.id) + (across < 0 ? 1 : -1);
      if (state.layout.pages[n]) setPageId(state.layout.pages[n].id);
    },
  } : {};

  const notAnswering = Object.values(state.failed);
  const notices = Object.fromEntries(state.layout.pages.map(p => [p.id, noticesOf(p, state.devices, state.plans)]));

  // The page looks as in the editor, enlarged or reduced as a whole, never stretched: as wide as the screen, a bit smaller
  // when it is too long for it, and one much longer than the screen scrolls
  const area = useRef<HTMLDivElement>(null);
  const rem = useRem();
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const r = new ResizeObserver(() => {
      const s = getComputedStyle(el), room = (...sides: string[]) => sides.reduce((sum, v) => sum + parseFloat(v), 0);
      setBox({ w: el.offsetWidth - room(s.paddingLeft, s.paddingRight), h: el.offsetHeight - room(s.paddingTop, s.paddingBottom) });
    });
    r.observe(el);
    return () => r.disconnect();
  }, []);
  const phone = !!box && box.w < rem * PHONE;
  const { gap, row } = gridMetrics(rem * DRAWN, rem);
  const rows = rowsOf(page.cards), height = Math.max(rows * row - gap, 0);
  const full = box ? box.w / (rem * DRAWN) : 1, whole = box && height && !embedded ? box.h / height : full;
  const scrolls = whole * 1.5 < full;
  const scale = scrolls ? full : Math.min(full, whole);

  return (
    <DateTimeProvider prefs={state.prefs}>
    <DashContext.Provider value={dash}>
      <div className={embedded ? "flex flex-col" : "ui-kiosk fixed inset-0 flex flex-col gap-[clamp(0.5rem,1.5vh,1rem)] bg-background p-[clamp(0.5rem,1.5vw,1.25rem)] pb-[max(env(safe-area-inset-bottom),clamp(0.5rem,1.5vh,1rem))]"}>
        <div ref={area} {...swipe} className={embedded ? undefined : cn(AREA, (phone || scrolls) && "overflow-y-auto")}>
          {box && (phone ? (
            <div className="grid grid-flow-dense grid-cols-4 items-start" style={{ gap }}>
              {readingOrder(page.cards).map(c => <div key={c.id} style={{ gridColumn: `span ${phoneSpan(c)}`, height: phoneHeight(c) && `${phoneHeight(c)}rem` }}><DashCard card={c} natural /></div>)}
            </div>
          ) : (
            <div className="mx-auto" style={{ width: rem * DRAWN * scale, height: height * scale }}>
              <div className="grid origin-top-left" style={{ width: rem * DRAWN, transform: `scale(${scale})`, gap, gridTemplateColumns: `repeat(${COLS}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, ${row - gap}px)` }}>
                {page.cards.map(c => (
                  <div key={c.id} className="min-h-0 min-w-0" style={{ gridColumn: `${c.x + 1} / span ${c.w}`, gridRow: `${c.y + 1} / span ${c.h}` }}><DashCard card={c} /></div>
                ))}
              </div>
            </div>
          ))}
          {!page.cards.length && <p className="pt-10 text-center text-muted-foreground">This page has no cards yet.</p>}
        </div>
        <div className={cn("flex shrink-0 items-center justify-center gap-3", embedded && cn(floatingBar, "pointer-events-none z-20 flex-wrap [&>*]:pointer-events-auto"))}>
          {state.layout.pages.length > 1 && state.layout.bar !== false && <PageBar pages={state.layout.pages} current={page.id} onSelect={setPageId} notices={notices} />}
          {offline && <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-destructive/15 px-3 py-1 text-sm font-medium text-destructive"><WifiOff className="h-4 w-4" />Reconnecting…</span>}
          {!offline && notAnswering.length > 0 && <span className="flex min-w-0 shrink-0 items-center gap-1.5 rounded-full bg-destructive/15 px-3 py-1 text-sm font-medium text-destructive"><WifiOff className="h-4 w-4 shrink-0" />{notAnswering.length === 1 ? `${notAnswering[0]} isn't answering` : `${notAnswering.length} integrations aren't answering`}</span>}
        </div>
      </div>
    </DashContext.Provider>
    </DateTimeProvider>
  );
}
