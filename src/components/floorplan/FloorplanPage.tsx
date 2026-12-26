"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronLeft, ImageUp, Map as MapIcon, Pencil, Plus, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { useDateTime } from "@/components/DateTimeProvider";
import { DashContext, type Dash } from "@/components/dashboards/context";
import { ICONS } from "@/components/dashboards/icons";
import { useAutosave } from "@/components/dashboards/use-autosave";
import { signedInDash, useHome } from "@/components/dashboards/use-home";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { resolve, type Resolved } from "@/lib/dashboards/entities";
import { MAX_PLACED, isLamp, isLit, type Floorplan, type Placed, type SavedPlan } from "@/lib/floorplan/types";
import { useLive } from "@/lib/live-client";
import { pageTitle, pageWrapper } from "@/lib/ui-conventions";
import { useNarrow } from "@/lib/use-narrow";
import { cn } from "@/lib/utils";
import { DeleteFloorplan } from "./DeleteFloorplan";
import { Plan, pointOn } from "./Plan";
import { PlaceList, type Thing } from "./PlaceList";
import { PICTURES, PlaceTools } from "./PlaceTools";
import { PlanMenu } from "./PlanMenu";

const uid = () => Math.random().toString(36).slice(2, 10);
const UNDO = 50;
const MOST_BYTES = 5 * 1024 * 1024;

// What can be hidden while looking: by what is placed, in this order
const LAYERS: { key: string; name: string; icon: string; has: (i: Placed, r: Resolved) => boolean }[] = [
  { key: "lights", name: "Lights", icon: "lightbulb", has: (i, r) => isLamp(r, i.icon) },
  { key: "outlets", name: "Outlets", icon: "socket", has: (_, r) => ["plug", "switch"].includes(r.entry?.device.kind ?? "") },
  { key: "covers", name: "Blinds", icon: "blinds", has: (_, r) => r.entry?.device.kind === "cover" },
  { key: "sensors", name: "Sensors", icon: "thermometer", has: (_, r) => r.entry?.device.kind === "sensor" },
  { key: "cameras", name: "Cameras", icon: "cctv", has: (_, r) => r.entry?.device.kind === "camera" },
  { key: "vacuums", name: "Vacuums", icon: "bot", has: (_, r) => r.entry?.device.kind === "vacuum" },
  { key: "media", name: "Players", icon: "music", has: (_, r) => r.entry?.device.kind === "media" },
  { key: "scenes", name: "Scenes", icon: "palette", has: i => !!i.sceneId },
  { key: "other", name: "Other", icon: "box", has: () => true },
];
const layerOf = (i: Placed, r: Resolved) => LAYERS.find(l => l.has(i, r))!.key;

// The middle of the picture, or the nearest place to it where nothing stands yet
function freeSpot(items: Placed[]) {
  for (let ring = 0; ring < 8; ring++) for (let n = 0; n < Math.max(1, ring * 6); n++) {
    const a = n / Math.max(1, ring * 6) * 2 * Math.PI, x = 50 + ring * 5 * Math.cos(a), y = 50 + ring * 5 * Math.sin(a);
    if (!items.some(i => Math.hypot(i.x - x, i.y - y) < 4.5)) return { x, y };
  }
  return { x: 50, y: 50 };
}

const sizeOf = (f: File) => new Promise<number>((done, no) => {
  const url = URL.createObjectURL(f), img = new Image();
  img.onload = () => { URL.revokeObjectURL(url); done(img.naturalWidth / img.naturalHeight); };
  img.onerror = () => { URL.revokeObjectURL(url); no(new Error()); };
  img.src = url;
});

// Management → Floorplans → one of them: the household's own picture, with its devices dragged onto it. A press switches a light or an
// outlet, or opens what else a device can do. Every change is saved on its own; dashboards show it with a Floorplan card.
export function FloorplanPage({ initial }: { initial: { plan: SavedPlan; version: string } }) {
  const router = useRouter();
  const { formatTime } = useDateTime();
  const { devices, setDevices, context, areas } = useHome();
  const { id: planId, number } = initial.plan, url = `/api/management/floorplans/${planId}`;
  const [name, setName] = useState(initial.plan.name);
  const [plan, setPlan] = useState<Floorplan>(() => { const { imageId, ratio, items } = initial.plan; return { imageId, ratio, items }; });
  const [before, setBefore] = useState<Floorplan[]>([]);   // for Undo
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [hidden, setHidden] = useState(new Set<string>());
  const [adding, setAdding] = useState(false);
  const [sending, setSending] = useState<"plan" | "light" | null>(null);
  const [over, setOver] = useState(false);
  const stage = useRef<HTMLDivElement>(null), picker = useRef<HTMLInputElement>(null);
  const held = useRef<Floorplan | null>(null);   // as it was before what is dragged now was moved
  const narrow = useNarrow();

  const [me] = useState(uid);
  const named = useRef(initial.plan.name);   // the last name that isn't empty
  const work = useMemo(() => ({ name, plan }), [name, plan]);
  const body = useCallback((w: { name: string; plan: Floorplan }) => { named.current = w.name.trim() || named.current; return { name: named.current, plan: w.plan, from: me }; }, [me]);
  const saved = useAutosave(url, { updatedAt: null, version: initial.version }, work, body);
  const saving = saved.state === "saving" ? "Saving…" : saved.state === "error" ? "Not saved" : saved.at ? `Saved ${formatTime(saved.at)}` : "Saved";
  const whole = useMemo((): SavedPlan => ({ id: planId, number, name, ...plan }), [planId, number, name, plan]);
  // Changed in another window: shown here too, unless it is being changed here
  useLive("floorplan", m => { if (m.from !== me && !editing) router.refresh(); });

  const change = (f: (p: Floorplan) => Floorplan) => { setBefore(b => [...b.slice(1 - UNDO), plan]); setPlan(f); };
  const setItem = (id: string, patch: Partial<Placed>) => change(p => ({ ...p, items: p.items.map(i => i.id === id ? { ...i, ...patch } : i) }));
  const remove = (id: string) => { setOpen(null); change(p => ({ ...p, items: p.items.filter(i => i.id !== id) })); };
  function undo() {
    const last = before.at(-1);
    if (!last) return;
    setOpen(null);
    setBefore(b => b.slice(0, -1));
    setPlan(last);
  }
  function add(t: Thing, at: { x: number; y: number }) {
    const id = uid();
    change(p => ({ ...p, items: [...p.items, { ...t, ...at, id }] }));
    setAdding(false);
    setOpen(id);
  }

  async function upload(f: File, what: "plan" | "light"): Promise<{ id: number; ratio: number } | null> {
    if (f.size > MOST_BYTES) { toast.error("The picture is larger than 5 MB"); return null; }
    setSending(what);
    try {
      const ratio = await sizeOf(f).catch(() => null);
      if (!ratio || !Number.isFinite(ratio)) { toast.error("Use a PNG, JPEG or WebP picture"); return null; }
      const form = new FormData();
      form.set("file", f);
      const res = await fetch(`${url}/images`, { method: "POST", body: form }).catch(() => null);
      const j = await res?.json().catch(() => null);
      if (!res?.ok) { toast.error(j?.error ?? "Couldn't upload the picture"); return null; }
      return { id: j.id, ratio };
    } finally { setSending(null); }
  }
  async function newPicture(f: File | undefined) {
    if (!f || sending) return;
    const first = !plan.imageId, up = await upload(f, "plan");
    if (!up) return;
    change(p => ({ ...p, imageId: up.id, ratio: Math.min(20, Math.max(0.05, up.ratio)) }));
    if (first) setEditing(true);
  }

  const runScene = useCallback(async (id: number) => {
    const res = await fetch(`/api/automations/scenes/${id}/run`, { method: "POST" }).catch(() => null);
    const j = await res?.json().catch(() => null) as { failed?: string[] } | null;
    if (!res?.ok) toast.error("The scene didn't run");
    else if (j?.failed?.length) toast.error(`Not all done: ${j.failed.join("; ")}`, { duration: 10000 });
    else toast.success(`${context.scenes.find(s => s.id === id)?.name ?? "Scene"} done`);
  }, [context.scenes]);
  const dash: Dash = useMemo(() => ({
    ...signedInDash(devices, setDevices, context), runScene,
    image: () => "", videos: { playing: [], play: () => {} }, series: {}, weather: undefined, editing: false,
  }), [devices, setDevices, context, runScene]);

  const placed = plan.items.map(i => { const r = resolve(i.entity, devices); return { i, r, layer: layerOf(i, r) }; });
  const layers = LAYERS.map(l => ({ ...l, count: placed.filter(p => p.layer === l.key).length })).filter(l => l.count);
  const lit = placed.filter(p => isLit(p.r, p.i.icon)).length, full = plan.items.length >= MAX_PLACED;
  const list = <PlaceList devices={devices} areas={areas} scenes={context.scenes} items={plan.items} full={full}
    onDrop={(t, x, y) => { const at = pointOn(stage.current, x, y); if (at) add(t, at); }} onPick={t => add(t, freeSpot(plan.items))} onFind={id => { setAdding(false); setOpen(id); }} />;
  const files = {
    onDragOver: (e: React.DragEvent) => { if ((editing || !plan.imageId) && e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } },
    onDragLeave: (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); },
    onDrop: (e: React.DragEvent) => { if (!over) return; e.preventDefault(); setOver(false); void newPicture(e.dataTransfer.files[0]); },
  };
  const bin = <DeleteFloorplan className="max-md:h-9 max-md:w-9" id={planId} name={name.trim() || initial.plan.name} onDeleted={() => router.push("/management/floorplans")} />;
  const short = "max-sm:h-9 max-sm:w-9 max-sm:px-0", icon = "h-4 w-4 sm:mr-1.5";

  return (
    <DashContext.Provider value={dash}>
      <div className={cn(pageWrapper, "flex flex-col")} {...files}>
        <input ref={picker} type="file" accept={PICTURES} hidden aria-label="Your floorplan" onChange={e => { void newPicture(e.target.files?.[0]); e.target.value = ""; }} />
        {/* One line: back, the name (edited in place), what is on or saved, what to show, Edit; while editing Undo, Picture, Delete and Done */}
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button asChild variant="outline" size="icon" className="h-9 w-9 shrink-0 max-md:hidden"><Link href="/management/floorplans" aria-label="Back to Floorplans"><ChevronLeft className="h-4 w-4" /></Link></Button>
          {editing || !plan.imageId ? (
            <input value={name} maxLength={100} onChange={e => setName(e.target.value)} aria-label="Floorplan name"
              className="ui-page-title min-w-0 max-w-full flex-1 basis-40 rounded-md bg-transparent text-xl font-semibold tracking-tight outline-none hover:bg-accent/50 focus:bg-accent/50 md:flex-none md:text-2xl [field-sizing:content]" />
          ) : <h1 className={pageTitle}>{name}</h1>}
          {(plan.imageId || saved.state !== "saved" || saved.at) && (editing || !plan.imageId
            ? <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", saved.state === "error" ? "bg-destructive/15 text-destructive" : "bg-success/15 text-success")}>{saving}</span>
            : lit > 0 && <span className="text-sm text-muted-foreground max-sm:hidden">{lit} light{lit === 1 ? "" : "s"} on</span>)}
            <div className="ml-auto flex items-center gap-2">
              {!plan.imageId ? bin : editing ? (
                <>
                  <Button variant="outline" className={short} disabled={!before.length} onClick={undo} aria-label="Undo"><Undo2 className={icon} /><span className="max-sm:hidden">Undo</span></Button>
                  <Button variant="outline" className={short} loading={sending === "plan"} onClick={() => picker.current?.click()} aria-label="Replace picture"><ImageUp className={icon} /><span className="max-sm:hidden">Replace picture</span></Button>
                  <Button variant="outline" className={cn(short, "lg:hidden")} disabled={full} onClick={() => { setOpen(null); setAdding(true); }} aria-label="Add devices"><Plus className={icon} /><span className="max-sm:hidden">Add devices</span></Button>
                  {bin}
                  <Button onClick={() => { setEditing(false); setOpen(null); setBefore([]); }}><Check className="mr-1.5 h-4 w-4" />Done</Button>
                </>
              ) : <Button variant="outline" onClick={() => { setEditing(true); setOpen(null); setHidden(new Set()); }}><Pencil className="mr-1.5 h-4 w-4" />Edit</Button>}
            </div>
          {plan.imageId && !editing && layers.length > 1 && (
            <div role="group" aria-label="What to show" className="flex flex-wrap gap-1.5 max-xl:order-last max-xl:w-full">
              {layers.map(l => {
                const Icon = ICONS[l.icon], on = !hidden.has(l.key);
                return (
                  <button key={l.key} type="button" aria-pressed={on} aria-label={`${l.name}: ${l.count}`} title={on ? `Hide: ${l.name}` : `Show: ${l.name}`} onClick={() => { setOpen(null); setHidden(h => { const next = new Set(h); if (on) next.add(l.key); else next.delete(l.key); return next; }); }}
                    className={cn("flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors", on ? "border-primary/50 bg-primary/15" : "border-dashed border-edge text-muted-foreground hover:bg-accent")}>
                    <Icon aria-hidden className="h-4 w-4 shrink-0" /><span className="max-md:hidden">{l.name}</span><span className="text-muted-foreground tabular-nums">{l.count}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {!plan.imageId ? (
          <div className={cn("rounded-xl transition-shadow", over && "ring-2 ring-primary")}>
            <EmptyState icon={MapIcon} title="Upload your floorplan" description="A PNG, JPEG or WebP picture up to 5 MB, seen from above. Then drag your devices onto it."
              action={<Button loading={sending === "plan"} onClick={() => picker.current?.click()}><ImageUp className="mr-1.5 h-4 w-4" />Choose picture</Button>} />
          </div>
        ) : (
          <div className={cn("min-h-0 flex-1", editing && "lg:grid lg:grid-cols-[19rem_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:gap-5")}>
            {editing && <aside aria-label="Devices" className="min-h-0 max-lg:hidden">{list}</aside>}
            <div className={cn("h-full min-h-0 min-w-0 rounded-xl", over && "ring-2 ring-primary")}>
              <Plan plan={whole} dash={dash} fit={narrow ? "width" : "box"} stage={stage} className="md:items-start" open={open} onOpen={setOpen} hidden={editing ? undefined : i => hidden.has(layerOf(i, resolve(i.entity, devices)))}
                panel={item => editing ? (
                  <PlaceTools item={item} sending={sending === "light"} onChange={p => setItem(item.id, p)} onRemove={() => remove(item.id)}
                    onPicture={async f => { const up = await upload(f, "light"); if (up) setItem(item.id, { light: up.id }); }} />
                ) : <PlanMenu item={item} onClose={() => setOpen(null)} />}
                edit={editing ? {
                  onRemove: remove,
                  onMove: (id, x, y, done) => {
                    held.current ??= plan;
                    setPlan(p => ({ ...p, items: p.items.map(i => i.id === id ? { ...i, x, y } : i) }));
                    if (!done) return;
                    const was = held.current;
                    held.current = null;
                    setBefore(b => [...b.slice(1 - UNDO), was]);
                  },
                } : undefined} />
            </div>
          </div>
        )}

        <Dialog open={adding} onOpenChange={setAdding}>
          <DialogContent>
            <DialogHeader><DialogTitle>Add to the floorplan</DialogTitle><DialogDescription>Press a device, then drag it to its place.</DialogDescription></DialogHeader>
            {list}
          </DialogContent>
        </Dialog>
      </div>
    </DashContext.Provider>
  );
}
