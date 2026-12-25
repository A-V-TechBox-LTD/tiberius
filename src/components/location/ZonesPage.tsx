"use client";

import { useRef, useState } from "react";
import dynamic from "next/dynamic";
import { House, LocateFixed, MapPin, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Range } from "@/components/ui/range";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ListTile } from "@/components/ui/inset-list";
import { listBox, pageTitle } from "@/lib/ui-conventions";
import { useServerState } from "@/lib/use-server-state";
import { cn } from "@/lib/utils";
import { AddressSearch } from "./AddressSearch";
import { RADIUS, distance, type Zone } from "@/lib/location/zone-types";

// Leaflet needs the browser (window), so the map loads on the client only
const ZoneMap = dynamic(() => import("./ZoneMap"), { ssr: false, loading: () => <div className="h-full w-full animate-pulse bg-muted" /> });

type Draft = Omit<Zone, "id"> & { id: number | null };
const failed = (msg: string) => toast.error(msg, { duration: 15000, closeButton: true });

// Location → Zones: the map with every zone as a circle, the list beside it (below on a phone). Home is where Tiberius
// is (sunrise and sunset in flows, the Weather integration); without it the page asks for it first.
export function ZonesPage({ zones: initial }: { zones: Zone[] }) {
  const [zones, setZones] = useServerState(initial);
  const [selected, setSelected] = useState<number | null>(initial.find(z => z.home)?.id ?? null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<"save" | "delete" | "locate" | null>(null);
  // Counts the places found by search or by this device: the map goes to each one, even when it is already in view
  const [removing, setRemoving] = useState(false);
  const [found, setFound] = useState(0);
  const home = zones.find(z => z.home);

  // Goes up when a form opens or closes: a location that arrives for an earlier one is dropped
  const form = useRef(0);

  function start(z: Zone | null, asHome = false) {
    form.current++;
    if (z) { setSelected(z.id); setDraft({ ...z }); return; }
    // A new zone starts where the map's Home is (or in the middle of nowhere until placed)
    const near = home ?? zones[0];
    setSelected(null);
    setDraft({ id: null, name: asHome ? "Home" : "", latitude: near?.latitude ?? 35.17, longitude: near?.longitude ?? 33.36, radius: asHome ? 100 : 200, home: asHome });
    if (asHome) locate();
  }
  const set = (patch: Partial<Draft>) => setDraft(d => d ? { ...d, ...patch } : d);

  function locate() {
    if (!navigator.geolocation) { failed("This browser can't tell its location"); return; }
    setBusy("locate");
    const mine = form.current;
    navigator.geolocation.getCurrentPosition(
      p => { if (mine !== form.current) return; setBusy(null); place(p.coords.latitude, p.coords.longitude); },
      e => { if (mine !== form.current) return; setBusy(null); failed(e.code === e.PERMISSION_DENIED ? "Location isn't allowed for this site in the browser" : "The location couldn't be found"); },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }

  function close() {
    form.current++;
    setBusy(null);
    setDraft(null);
  }

  function place(latitude: number, longitude: number) {
    set({ latitude, longitude });
    setFound(n => n + 1);
  }

  async function save() {
    if (!draft) return;
    if (!draft.name.trim()) { failed("Give the zone a name"); return; }
    setBusy("save");
    const { id, ...body } = draft;
    const res = await fetch(id ? `/api/location/zones/${id}` : "/api/location/zones", {
      method: id ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }).catch(() => null);
    const json = await res?.json().catch(() => null) as { id?: number; zones?: Zone[]; error?: string } | null;
    setBusy(null);
    if (!res?.ok || !json?.zones) { failed(json?.error ?? "Couldn't save the zone"); return; }
    setZones(json.zones);
    setSelected(id ?? json.id ?? null);
    close();
    toast.success(`${draft.name.trim()} saved`);
  }

  async function remove() {
    if (!draft?.id) return;
    setBusy("delete");
    const res = await fetch(`/api/location/zones/${draft.id}`, { method: "DELETE" }).catch(() => null);
    const json = await res?.json().catch(() => null) as { zones?: Zone[] } | null;
    setBusy(null);
    if (!res?.ok || !json?.zones) { failed("Couldn't delete the zone"); return; }
    setRemoving(false);
    setZones(json.zones);
    setSelected(null);
    close();
    toast.success(`Deleted ${draft.name}`);
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className={pageTitle}>Zones</h1>
        <span className="text-sm text-muted-foreground max-sm:order-last max-sm:w-full">
          {zones.length} zone{zones.length === 1 ? "" : "s"}{home ? ` · Home: ${home.latitude.toFixed(4)}, ${home.longitude.toFixed(4)}` : " · Home not set"}
        </span>
        <Button onClick={() => start(null, !home)} disabled={!!draft} aria-label={home ? "Add Zone" : "Set Home"} className="ml-auto max-sm:h-9 max-sm:w-9 max-sm:px-0">
          {home ? <Plus className="h-4 w-4 sm:mr-1.5" /> : <House className="h-4 w-4 sm:mr-1.5" />}<span className="max-sm:hidden">{home ? "Add Zone" : "Set Home"}</span>
        </Button>
      </div>

      <ConfirmDialog open={removing} onOpenChange={setRemoving} title={`Delete ${zones.find(z => z.id === draft?.id)?.name ?? "this zone"}?`} description="Flows that wait for someone to arrive there or leave stop working." action="Delete Zone" busy={busy === "delete"} onConfirm={remove} />

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="ui-card h-[45dvh] overflow-hidden rounded-xl border border-edge bg-card shadow-xs lg:h-[calc(100dvh-8rem)]">
          <ZoneMap
            zones={zones}
            selected={selected}
            draft={draft}
            found={found}
            onSelect={id => { if (!draft) setSelected(id); }}
            onPlace={(latitude, longitude) => set({ latitude, longitude })}
          />
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          {draft ? (
            // Add or edit: the dot on the map is where the zone is; drag it, click the map, search or use this device's location
            <form onSubmit={e => { e.preventDefault(); save(); }} className="ui-card flex flex-col gap-3 rounded-xl border border-edge bg-card p-3 shadow-xs sm:p-4">
              <p className="font-semibold">{draft.id ? `Edit ${zones.find(z => z.id === draft.id)?.name}` : draft.home ? "Set Home" : "New Zone"}</p>
              <Input value={draft.name} maxLength={100} placeholder="Name, e.g. Work" onChange={e => set({ name: e.target.value })} aria-label="Name" />
              <AddressSearch key={draft.id ?? "new"} near={draft} onPick={p => place(p.latitude, p.longitude)} />
              <Button type="button" variant="outline" onClick={locate} loading={busy === "locate"}><LocateFixed className="h-4 w-4 mr-1.5" />Use my location</Button>
              <p className="text-xs text-muted-foreground">Or drag the dot, or click the map. {draft.latitude.toFixed(5)}, {draft.longitude.toFixed(5)}</p>
              <Radius value={draft.radius} onChange={radius => set({ radius })} />
              <label className="flex items-center justify-between gap-4">
                <span className="min-w-0">
                  <span className="block text-sm font-medium">Home</span>
                  <span className="block text-xs text-muted-foreground">Where Tiberius is. Only one zone is Home.</span>
                </span>
                <Switch checked={draft.home} onCheckedChange={v => set({ home: v })} />
              </label>
              <div className="flex flex-wrap gap-2 pt-1">
                {draft.id && <Button type="button" variant="outline" onClick={() => setRemoving(true)} className="text-destructive hover:text-destructive"><Trash2 className="h-4 w-4 mr-1.5" />Delete</Button>}
                <span className="ml-auto flex gap-2">
                  <Button type="button" variant="outline" onClick={close}>Cancel</Button>
                  <Button type="submit" loading={busy === "save"}>Save</Button>
                </span>
              </div>
            </form>
          ) : !home ? (
            <div className="ui-card flex flex-col items-start gap-2 rounded-xl border border-edge bg-card p-3 shadow-xs sm:p-4">
              <ListTile icon={House} />
              <p className="font-semibold">Where is Tiberius?</p>
              <p className="text-sm text-muted-foreground">Set Home first: flows use it for sunrise and sunset, and the Weather integration for its forecast.</p>
              <Button onClick={() => start(null, true)}><House className="h-4 w-4 mr-1.5" />Set Home</Button>
            </div>
          ) : null}

          {!draft && zones.length > 0 && (
            <div className={listBox}>
              {zones.map(z => (
                <div key={z.id} className={cn("flex items-center gap-2.5 px-3 py-2.5 transition-colors", z.id === selected && "bg-accent/50")}>
                  <button type="button" onClick={() => setSelected(z.id)} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
                    <ListTile icon={z.home ? House : MapPin} />
                    <span className="min-w-0">
                      <span className="block wrap-break-word font-medium">{z.name}{z.home && <span className="ml-1.5 rounded-full bg-primary/12 px-2 py-0.5 align-[0.0625rem] text-xs font-medium text-brand">Home</span>}</span>
                      <span className="block wrap-break-word text-xs text-muted-foreground">Radius {distance(z.radius)} · {z.latitude.toFixed(4)}, {z.longitude.toFixed(4)}</span>
                    </span>
                  </button>
                  <Button size="sm" variant="outline" onClick={() => start(z)} className="shrink-0">Edit</Button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

// Dragged up to 5 km, or typed in metres up to the most a zone can have
function Radius({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null);   // what is being typed; null = shows the value
  return (
    <div className="flex flex-col gap-1.5">
      <label className="flex items-center gap-2 text-sm font-medium">
        <span className="mr-auto">Radius</span>
        <Input
          type="number" inputMode="numeric" min={RADIUS.min} max={RADIUS.max} step={1} value={text ?? value} className="h-8 w-24 text-right tabular-nums"
          onChange={e => {
            setText(e.target.value);
            const n = Math.round(Number(e.target.value));
            if (n >= RADIUS.min && n <= RADIUS.max) onChange(n);
          }}
          // Out of range: the nearest allowed value; empty: the last one
          onBlur={() => { if (text) onChange(Math.min(RADIUS.max, Math.max(RADIUS.min, Math.round(Number(text))))); setText(null); }}
        />
        <span className="font-normal text-muted-foreground">m</span>
      </label>
      <Range aria-label="Radius" min={RADIUS.min} max={5000} step={10} value={Math.min(value, 5000)} onChange={e => onChange(Number(e.target.value))} className="w-full" />
    </div>
  );
}
