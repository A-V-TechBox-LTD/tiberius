"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronDown, Power, RefreshCw, SearchX } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty-state";
import { RowsSkeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useDateTime } from "@/components/DateTimeProvider";
import { DevicesUnread, failed, powerSwitchesOf, putBack, runControl, switchesOf, toggle } from "@/components/integrations/device-ui";
import { NumberControl } from "@/components/integrations/NumberControl";
import { settingsOf, shownValue } from "@/lib/integrations/state";
import { EditAddressDevice } from "@/components/integrations/AddressDevice";
import { DEVICE_KINDS, type Device, type DeviceControl, type DeviceReport, type IntegrationDevices, type IntegrationSummary } from "@/lib/integrations/types";
import { ViaChip } from "@/components/integrations/StatusPill";
import { CameraView } from "@/components/integrations/CameraView";
import { ScreenView } from "@/components/integrations/ScreenView";
import { COMPACT, IntegrationActions } from "@/components/integrations/IntegrationActions";
import { EditMatterDevice } from "@/components/integrations/MatterDevice";
import { RemoveLearned } from "@/components/integrations/RemoveLearned";
import { VacuumMap } from "@/components/integrations/VacuumMap";
import { MediaPanel } from "@/components/integrations/MediaPlayer";
import { ForecastCard } from "@/components/integrations/ForecastCard";
import { SongSearch } from "@/components/integrations/SongSearch";
import { PLAY_FOUND, changesTrack, isMediaKey, sendMedia, startSong } from "@/lib/integrations/media";
import type { MediaKey, Song } from "@/lib/integrations/types";
import { AreaSelect } from "@/components/location/AreaSelect";
import { Pack, type PackCard } from "@/components/Pack";
import { cn } from "@/lib/utils";
import { pageTitle } from "@/lib/ui-conventions";
import { useLive } from "@/lib/live-client";
import { Pagination } from "@/components/ui/pagination";
import { DEFAULT_PAGE_SIZE, PAGE_SIZES, pageSizeFrom } from "@/lib/pagination";

interface DeviceEvent { id: number; text: string; userEmail: string | null; at: string }
interface Loaded { integration?: IntegrationSummary; device: Device | null; error?: string; events: DeviceEvent[]; total: number; readAt: string }

// The page of Activity shown, and how many entries a page holds (remembered on this device)
interface Shown { page: number; size: number }
const SIZE_KEY = "activity-page-size";
function firstPage(): Shown {
  try { return { page: 1, size: pageSizeFrom(localStorage.getItem(SIZE_KEY)) }; } catch { return { page: 1, size: DEFAULT_PAGE_SIZE }; }
}

async function fetchDevice(integrationId: number, deviceId: string, { page, size }: Shown): Promise<Loaded | null> {
  const res = await fetch(`/api/management/integrations/${integrationId}/devices/${encodeURIComponent(deviceId)}?page=${page}&size=${size}`, { cache: "no-store" }).catch(() => null);
  if (!res?.ok) return null;
  const json = await res.json() as Omit<Loaded, "readAt">;
  return { ...json, readAt: new Date().toISOString() };
}

const card = "ui-card rounded-xl border border-edge bg-card p-4 shadow-xs";
// Tiles share each row: the last ones grow, so a row never ends in a hole. Sliders take a wide tile
const tiles = "flex flex-wrap gap-2";
const tile = "flex min-w-0 flex-[1_1_7.5rem] flex-col rounded-lg bg-muted/50 px-3 py-2";
const label = "text-xs text-muted-foreground wrap-break-word";

// A change pushed for the device shown. The page may know more than the list (Tuya: a specification read only for
// the device's page): then its controls keep their shape and take the new states
function freshen(page: Device, live: Device): Device {
  const keys = new Set(live.controls.map(c => c.key));
  if (page.controls.every(c => keys.has(c.key))) return { ...live, report: page.report };
  const byKey = new Map(live.controls.map(c => [c.key, c]));
  const controls = page.controls.map((c): DeviceControl => {
    const l = byKey.get(c.key);
    if (!l || l.type !== c.type) return c;
    if (c.type === "switch" && l.type === "switch") return { ...c, on: l.on };
    if (c.type === "select" && l.type === "select") return { ...c, value: l.value };
    if (c.type === "number" && l.type === "number") return { ...c, value: l.value };
    return c;
  });
  const read = new Map(live.readings.map(r => [r.key, r]));
  return { ...live, controls, readings: page.readings.map(r => read.get(r.key) ?? r), report: page.report };
}

// On and off of a wall display's screen, shown with it
const SCREEN_KEYS = ["ui:on", "ui:off"];

// One device, read when the page opens and on Refresh; its changes then arrive as they happen (with its history).
// Its cards: what it does most (its switches, a cover's buttons, a camera's picture, its map); its other controls and
// sensors; diagnostics and history; what it is. Pack arranges them to fit the screen.
export function DevicePage({ integration, deviceId }: { integration: IntegrationSummary; deviceId: string }) {
  const { formatRecent } = useDateTime();
  const router = useRouter();
  // Back to the page the device was opened from (the list, an integration); straight from a link: to Devices
  const back = () => (window.history.length > 1 ? router.back() : router.push("/devices"));
  const [data, setData] = useState<Loaded | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [shown, setShown] = useState(firstPage);
  const latest = useRef(shown);   // an answer for a page no longer shown is dropped
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [learnName, setLearnName] = useState("");
  const [learning, setLearning] = useState(false);

  useEffect(() => {
    let live = true;
    fetchDevice(integration.id, deviceId, latest.current).then(d => { if (live) { setData(d); setLoaded(true); } });
    return () => { live = false; };
  }, [integration.id, deviceId]);

  useLive("devices", m => {
    if (m.integration.id !== integration.id) return;
    const live = m.devices.find(d => d.id === deviceId);
    if (!live) return;
    setData(x => x && { ...x, device: x.device ? freshen(x.device, live) : live, readAt: new Date().toISOString() });
    after(true);
  });
  useLive("connected", () => { reload(true); });

  // A read that fails keeps the device as it was; quiet: not asked for by the user, so it says nothing
  async function reload(quiet = false) {
    const asked = latest.current;
    const d = await fetchDevice(integration.id, deviceId, asked);
    if (!d) { if (!quiet) failed("Couldn't read the device"); return; }
    setData(x => {
      const kept = !d.device && d.error && x?.device ? { ...d, device: x.device, readAt: x.readAt } : d;
      return asked === latest.current || !x ? kept : { ...kept, events: x.events, total: x.total };
    });
    if (d.error && !quiet) failed(d.error);
  }

  async function refresh() {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  }

  // The integration as last read; with this as its only device, it is edited and removed here
  const summary = data?.integration ?? integration;
  function saved(g: IntegrationDevices) {
    if (g.devices.some(d => d.id === deviceId)) reload();
    else router.replace(`/integrations/${integration.number}`);   // it reaches another device now, or none
    router.refresh();
  }

  async function showPage(next: Shown) {
    latest.current = next;
    setShown(next);
    if (!await readEvents()) failed("Couldn't read the activity");
  }

  function resize(size: number) {
    try { localStorage.setItem(SIZE_KEY, String(size)); } catch {}
    showPage({ page: 1, size });
  }

  const device = data?.device ?? null;
  const change = (f: (d: Device) => Device) => setData(x => x?.device ? { ...x, device: f(x.device) } : x);
  const setDevice = (d: Device) => change(() => d);

  // A change made here is in the history at once: only the history is read back (the platform may still report the
  // old state for a moment, so the device itself is not)
  async function after(ok: boolean) {
    if (ok) await readEvents();
  }

  async function readEvents(): Promise<boolean> {
    const asked = latest.current;
    const res = await fetch(`/api/management/integrations/${integration.id}/devices/${encodeURIComponent(deviceId)}?only=events&page=${asked.page}&size=${asked.size}`, { cache: "no-store" }).catch(() => null);
    const json = res?.ok ? await res.json().catch(() => null) as { events: DeviceEvent[]; total: number } | null : null;
    if (json && asked === latest.current) setData(x => x && { ...x, events: json.events, total: json.total });
    return !!json;
  }

  async function flip(key: string, on: boolean) {
    if (!device) return;
    await after(await toggle({ integration, device }, key, on, change));
  }

  async function press(c: DeviceControl) {
    if (!device) return;
    setBusyKey(c.key);
    const ok = await runControl(integration, device, c.key, c.label);
    setBusyKey(null);
    if (ok) toast.success(`Sent ${c.label}`);
    await after(ok);
  }

  async function choose(c: Extract<DeviceControl, { type: "select" }>, value: string) {
    if (!device) return;
    const option = c.options.find(o => o.value === value);
    change(d => ({ ...d, controls: d.controls.map(x => x.key === c.key ? { ...c, value } : x) }));
    const ok = await runControl(integration, device, c.key, c.label, value, option?.label);
    if (!ok) change(d => putBack(d, device, c.key));
    await after(ok);
  }

  async function setNumber(c: Extract<DeviceControl, { type: "number" }>, value: number) {
    if (!device) return;
    change(d => ({ ...d, controls: d.controls.map(x => x.key === c.key ? { ...c, value } : x) }));
    const ok = await runControl(integration, device, c.key, c.label, value, shownValue(c, value));
    if (!ok) change(d => putBack(d, device, c.key));
    await after(ok);
  }

  // A media player: shown at once; after a new song or another output, read again a moment later for what plays now
  async function media(key: MediaKey, value?: boolean | number | string, valueLabel?: string) {
    if (!device) return;
    const ok = await sendMedia(device, key, value, valueLabel, (d, k, label, v, vl) => runControl(integration, d, k, label, v, vl), change);
    await after(ok);
    if (ok && changesTrack(key)) setTimeout(() => { reload(true).catch(() => {}); }, 1500);
  }

  // Chosen from the search: shown at once, and what plays is read a moment later (or put back when Spotify refused)
  async function playSong(s: Song) {
    if (!device) return;
    change(d => startSong(d, s));
    const ok = await runControl(integration, device, PLAY_FOUND, "Play", s.play, [s.title, s.by].filter(Boolean).join(" · ").slice(0, 100));
    if (!ok) { reload(true); return; }
    await after(ok);
    setTimeout(() => { reload(true).catch(() => {}); }, 2000);
  }

  // Broadlink: the remote's learned buttons, as they are saved now
  function withButtons(buttons: { key: string; name: string }[]): Device {
    return { ...device!, controls: buttons.map(b => ({ type: "button" as const, key: b.key, label: b.name })) };
  }

  async function commands(method: "POST" | "DELETE", name: string) {
    const res = await fetch(`/api/management/integrations/${integration.id}/commands`, {
      method, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ deviceId, name }),
    }).catch(() => null);
    const json = await res?.json().catch(() => null) as { buttons?: { key: string; name: string }[]; error?: string } | null;
    if (!res?.ok || !json?.buttons) { failed(json?.error ?? (method === "POST" ? "Couldn't learn the button" : "Couldn't remove the button")); return false; }
    setDevice(withButtons(json.buttons));
    return true;
  }

  async function learn() {
    setLearning(true);
    const ok = await commands("POST", learnName.trim());
    setLearning(false);
    if (ok) { toast.success(`Learned ${learnName.trim()}`); setLearnName(""); }
  }

  if (!loaded) return <RowsSkeleton rows={6} boxed />;
  if (!data) return <DevicesUnread onRetry={() => reload()} />;
  if (!device) {
    return (
      <EmptyState
        icon={SearchX}
        title={data.error ? "Couldn't read the device" : "Device not found"}
        description={data.error ?? `${integration.name} has no device with this id now.`}
        action={<Link href="/devices" className="text-sm text-brand hover:underline">Back to Devices</Link>}
      />
    );
  }

  // A camera's card is its live view and pan / tilt / zoom; its switches (lights, alerts…) are entities
  const camera = !!device.live;
  const player = device.media;
  const switches = camera || device.media ? [] : device.kind === "cover" ? powerSwitchesOf(device) : switchesOf(device);
  const moves = device.controls.filter(c => c.type === "button" && /^(ptz|preset):/.test(c.key));
  // The controls card: switches, a cover's open / stop / close and position, a light's brightness
  const coverButtons = device.controls.filter(c => c.type === "button" && /:(open|stop|close)$/.test(c.key));
  const mainSliders = player ? [] : device.controls.filter((c): c is Extract<DeviceControl, { type: "number" }> =>
    c.type === "number" && /(:position|:slat|:brightness|^percent_control(_\d)?)$/.test(c.key));
  const away = device.kind === "display" && device.online && !device.screen;   // its screen is only on its own API
  const main = away || switches.length > 0 || coverButtons.length > 0 || mainSliders.length > 0 || camera || !!player;
  // A media player's controls are its player card
  const settings = settingsOf(device);
  const otherControls = device.controls.filter(c => !settings.includes(c) && !switches.includes(c as never) && !coverButtons.includes(c) && !mainSliders.includes(c as never) && !moves.includes(c) && !(device.screen && SCREEN_KEYS.includes(c.key)) && !(player && isMediaKey(c.key)));
  const buttons = otherControls.filter(c => c.type === "button"), tiled = otherControls.filter(c => c.type !== "button");
  const sensors = device.readings.filter(r => r.group !== "diagnostic");
  const diagnostics = device.readings.filter(r => r.group === "diagnostic");
  const disabled = !device.online;

  const tileOf = (c: DeviceControl) => c.type === "switch" ? (
            <label key={c.key} className={cn(tile, "cursor-pointer")}>
              <span className={label}>{c.label}</span>
              <span className="mt-auto flex pt-1 items-center justify-between gap-2">
                <span className="font-semibold">{c.on ? "On" : "Off"}</span>
                <Switch checked={c.on} onCheckedChange={v => flip(c.key, v)} disabled={disabled} aria-label={c.label} />
              </span>
            </label>
          ) : c.type === "select" ? (
            <div key={c.key} className={cn(tile, "basis-36")}>
              <span className={label}>{c.label}</span>
              <Select value={c.value} onValueChange={v => choose(c, v)} disabled={disabled}>
                <SelectTrigger aria-label={c.label} className="mt-auto h-8 w-full bg-card"><SelectValue placeholder="Choose" /></SelectTrigger>
                <SelectContent>{c.options.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          ) : c.type === "number" ? (
            <div key={c.key} className={cn(tile, "basis-52")}>
              <NumberControl control={c} disabled={disabled} onCommit={v => setNumber(c, v)} />
            </div>
          ) : null;

  // In the order a phone shows them; a wider screen arranges them to fit (Pack)
  const cards: (PackCard | false)[] = [
    !!device.weather && { key: "forecast", node: <section className={card}><ForecastCard days={device.weather.days} /></section> },
    main && { key: "main", wide: camera ? 3 : 1, hero: camera, node: (
      <section className={card} aria-label="Controls">
        {away && <p className="mb-3 text-sm text-muted-foreground">Its screen shows here when Tiberius reaches it on the local network. Device info says how it is connected now.</p>}
        {device.screen && (
          <ScreenView name={device.name} picture={`/api/management/integrations/${integration.id}/snapshot?device=${encodeURIComponent(device.id)}`}
            touch={`/api/management/integrations/${integration.id}/screen?device=${encodeURIComponent(device.id)}`} power={device.controls.filter(c => SCREEN_KEYS.includes(c.key))} onPower={press} buttons />
        )}
        {camera && !device.screen && <CameraView sharper={device.liveLarge} mp4={device.live === "mp4"} live={`/api/management/integrations/${integration.id}/live?device=${encodeURIComponent(device.id)}`} picture={`/api/management/integrations/${integration.id}/snapshot?device=${encodeURIComponent(device.id)}`} name={device.name} />}
        {player && <MediaPanel media={player} run={media} disabled={disabled} speakers={device.speakers}
          search={integration.provider === "spotify" && player.supports.length > 0 && <SongSearch url={`/api/management/integrations/${integration.id}/songs?`} onPick={playSong} />} />}
        {moves.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {moves.map(c => (
              <Button key={c.key} size="sm" variant="outline" disabled={disabled || (!!busyKey && busyKey !== c.key)} loading={busyKey === c.key} onClick={() => press(c)}>{c.label}</Button>
            ))}
          </div>
        )}
        {switches.length > 0 && (
          <div className="flex flex-col gap-2">
            {switches.map(c => (
              <button
                key={c.key}
                type="button"
                role="switch"
                aria-checked={c.on}
                aria-label={c.label}
                disabled={disabled}
                onClick={() => flip(c.key, !c.on)}
                className={cn(
                  "flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-60",
                  c.on ? "border-primary bg-primary text-primary-foreground" : "border-edge bg-muted/50 hover:bg-muted",
                )}
              >
                <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-lg", c.on ? "bg-primary-foreground/20" : "bg-card")}>
                  <Power className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-lg font-semibold leading-tight">{switches.length > 1 ? `${c.label} · ` : ""}{c.on ? "On" : "Off"}</span>
                  <span className={cn("block text-xs", c.on ? "text-primary-foreground/80" : "text-muted-foreground")}>
                    {disabled ? "Offline" : `Tap to turn ${c.on ? "off" : "on"}`}
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
        {coverButtons.length > 0 && (
          <div className={cn("grid grid-cols-3 gap-2", switches.length > 0 && "mt-3")}>
            {coverButtons.map(c => (
              <Button key={c.key} variant="outline" disabled={disabled || (!!busyKey && busyKey !== c.key)} loading={busyKey === c.key} onClick={() => press(c)}>{c.label}</Button>
            ))}
          </div>
        )}
        {mainSliders.map((c, n) => (
          <div key={c.key} className={cn((n > 0 || switches.length > 0 || coverButtons.length > 0) && "mt-3")}>
            <NumberControl control={c} disabled={disabled} onCommit={v => setNumber(c, v)} />
          </div>
        ))}
      </section>
    ) },
    !!device.map && { key: "map", wide: 2, node: (
      <section className={card} aria-label="Map">
        <VacuumMap src={`/api/management/integrations/${integration.id}/map?device=${encodeURIComponent(device.id)}`} name={device.name} />
      </section>
    ) },
    (otherControls.length > 0 || !!device.learn) && { key: "controls", wide: tiled.length > 3 ? 3 : 1, node: (
      <Entities title="Controls">
        {tiled.length > 0 && (
          <div className={tiles}>
            {tiled.map(tileOf)}
          </div>
        )}
        {buttons.length > 0 && (
          <div className={cn("flex flex-wrap gap-2", tiled.length > 0 && "mt-2")}>
            {buttons.map(c => (
              <span key={c.key} className="flex min-w-0 flex-auto items-center gap-1">
                <Button size="sm" variant="outline" className="h-auto min-h-8 min-w-0 flex-1 whitespace-normal wrap-break-word" disabled={disabled || (!!busyKey && busyKey !== c.key)} loading={busyKey === c.key} onClick={() => press(c)}>{c.label}</Button>
                {device.learn && (
                  <RemoveLearned name={c.label} remove={() => commands("DELETE", c.label)} />
                )}
              </span>
            ))}
          </div>
        )}
        {device.learn && (
          <form onSubmit={e => { e.preventDefault(); if (learnName.trim()) learn(); }} className={cn(otherControls.length > 0 && "mt-4 border-t pt-4")}>
            <div className="flex items-center gap-2">
              <Input aria-label="New button name" placeholder="New button, e.g. TV Power" maxLength={60} value={learnName} onChange={e => setLearnName(e.target.value)} className="min-w-0 flex-1" />
              <Button type="submit" disabled={!learnName.trim()} loading={learning}>Learn</Button>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">Name the button, tap Learn, then press that button on the original remote, aimed at the Broadlink, within 25 seconds.</p>
          </form>
        )}
      </Entities>
    ) },
    settings.length > 0 && { key: "settings", wide: 3, node: <Settings all={settings} tileOf={tileOf} /> },
    sensors.length > 0 && { key: "sensors", wide: sensors.length > 4 ? 3 : 1, node: <Entities title="Sensors"><Readings items={sensors} /></Entities> },
    diagnostics.length > 0 && { key: "diagnostic", wide: diagnostics.length > 4 ? 3 : 1, node: <Entities title="Diagnostic"><Readings items={diagnostics} /></Entities> },
    { key: "activity", wide: data!.events.length > 4 ? 3 : 1, node: (
      <section className={cn(card, "@container")}>
        <h2 className="mb-2 font-semibold">Activity</h2>
        {data!.events.length ? (
          <ol className="text-sm @4xl:columns-2 @4xl:gap-8">
            {data!.events.map(e => (
              <li key={e.id} className="flex break-inside-avoid flex-col border-b border-border py-2 last:border-b-0 @md:flex-row @md:items-baseline @md:gap-3">
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums @md:w-32 @md:text-sm">{formatRecent(e.at)}</span>
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{e.text}</span>
                  {(e.userEmail || !device.weather && !/^(Went offline|Came back online)$/.test(e.text)) && <span className="text-muted-foreground"> · {e.userEmail ? /: | by /.test(e.userEmail) ? e.userEmail : `by ${e.userEmail} in Tiberius` : "outside Tiberius"}</span>}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-muted-foreground">{device.weather ? "Nothing yet. Sunrise and sunset appear here as they happen." : "No changes recorded yet. Changes made here, and changes made outside Tiberius, appear here as they happen."}</p>
        )}
        {data!.total > PAGE_SIZES[0] && (
          <Pagination page={shown.page} pages={Math.max(1, Math.ceil(data!.total / shown.size))} pageSize={shown.size}
            onPage={page => showPage({ ...shown, page })} onPageSize={resize} />
        )}
      </section>
    ) },
    !!device.report && (device.report.more.length > 0 || device.report.missed.length > 0) && { key: "report", node: <Report report={device.report} /> },
    { key: "info", node: (
      <section className={card}>
        <h2 className="mb-2 font-semibold">Device info</h2>
        <dl className="divide-y divide-border text-sm">
          <div className="flex items-center justify-between gap-4 py-1.5">
            <dt className="shrink-0 text-muted-foreground">Area</dt>
            <dd className="min-w-0 text-right"><AreaSelect integrationId={integration.id} deviceId={device.id} deviceName={device.name} /></dd>
          </div>
          {device.details.map(d => (
            <div key={d.label} className="flex items-baseline justify-between gap-4 py-2">
              <dt className="shrink-0 text-muted-foreground">{d.label}</dt>
              <dd className="min-w-0 text-right wrap-anywhere">{d.value}</dd>
            </div>
          ))}
        </dl>
      </section>
    ) },
  ];

  return (
    <>
      {/* One line: Back, name, state, what it is, Refresh (phones: the shell's back button is in the title bar; name and
          Refresh, then the state and details) */}
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button variant="outline" onClick={back} className="max-md:hidden"><ArrowLeft className="h-4 w-4 mr-1.5" />Back</Button>
        <h1 className={cn(pageTitle, "min-w-0 wrap-break-word max-sm:flex-1")}>{device.name}</h1>
        <span className="min-w-0 text-sm text-muted-foreground max-sm:order-last max-sm:w-full">
          <span className={cn("mr-2 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 align-[0.0625rem] text-xs font-medium", device.online ? "bg-success/12 text-success" : "bg-destructive/12 text-destructive")}>
            <span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", device.online ? "bg-success" : "bg-destructive")} />
            {device.online ? "Online" : "Offline"}
          </span>
          <span className="text-sm text-muted-foreground">
            {[device.model, DEVICE_KINDS[device.kind]].filter(Boolean).join(" · ")} · <Link href={`/integrations/${integration.number}`} className="hover:text-foreground hover:underline">{summary.name}</Link> · read {formatRecent(data!.readAt)}{device.via || device.radio ? <> <ViaChip device={device} /></> : null}
          </span>
        </span>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {summary.provider === "matter" ? <EditMatterDevice integration={summary} device={device} onSaved={() => reload()} />
            : summary.provider === "rtsp" || summary.provider === "esphome" ? <EditAddressDevice provider={summary.provider} integration={summary} device={device} onSaved={() => reload()} />
            : summary.link?.total === 1 && <IntegrationActions integration={summary} onSaved={saved} />}
          <Button variant="outline" onClick={refresh} loading={refreshing} aria-label="Refresh" title="Refresh" className={COMPACT.button}>
            <RefreshCw className={COMPACT.icon} /><span className={COMPACT.text}>Refresh</span>
          </Button>
        </div>
      </div>

      <Pack cards={cards.filter(c => c !== false)} />
    </>
  );
}

// A card of the device's entities, under its name
function Entities({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className={card}>
      <h2 className="mb-2 font-semibold">{title}</h2>
      {children}
    </section>
  );
}

// Everything else the device says, as it came, and what couldn't be read or isn't used: closed until asked for
function Report({ report: { more, missed } }: { report: DeviceReport }) {
  // Many things missing for the same reason are one line
  const reasons = [...new Set(missed.map(m => m.why))].map(why => [why, missed.filter(m => m.why === why)] as const);
  return (
    <details className={cn(card, "group")}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-md font-semibold focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 [&::-webkit-details-marker]:hidden">
        Everything else it reports
        <ChevronDown aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      {more.length > 0 && (
        <dl className="mt-2 divide-y divide-border text-sm">
          {more.map((r, n) => (
            <div key={n} className="flex items-baseline justify-between gap-4 py-1.5">
              <dt className="min-w-0 text-muted-foreground wrap-anywhere">{r.label}</dt>
              <dd className="min-w-0 text-right wrap-anywhere">{r.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {reasons.map(([why, list]) => (
        <p key={why} className="mt-3 text-sm"><span className="font-medium">{why}: </span><span className="text-muted-foreground wrap-anywhere">{list.map(m => m.what).join(", ")}</span></p>
      ))}
    </details>
  );
}

// The settings of a device that has many: folded away, with a search
function Settings({ all, tileOf }: { all: DeviceControl[]; tileOf: (c: DeviceControl) => React.ReactNode }) {
  const [find, setFind] = useState("");
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean), shown = all.filter(c => words.every(w => c.label.toLowerCase().includes(w)));
  return (
    <details className={cn(card, "group")}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-md font-semibold focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 [&::-webkit-details-marker]:hidden">
        <span>Settings<span className="ml-1.5 font-normal tabular-nums text-muted-foreground">{all.length}</span></span>
        <ChevronDown aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <Input type="search" value={find} onChange={e => setFind(e.target.value)} placeholder="Search…" aria-label="Search the settings" className="my-3 sm:max-w-64" />
      {shown.length ? <div className={tiles}>{shown.map(tileOf)}</div> : <p className="text-sm text-muted-foreground">Nothing found.</p>}
    </details>
  );
}

function Readings({ items }: { items: Device["readings"] }) {
  return (
    <div className={tiles}>
      {items.map(r => (
        <div key={r.key} className={tile}>
          <span className={label}>{r.label}</span>
          <span className="line-clamp-4 font-semibold leading-snug wrap-break-word" title={r.value}>{r.value}</span>
        </div>
      ))}
    </div>
  );
}
