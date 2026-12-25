"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ListChecks, Pencil, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty-state";
import { RowsSkeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AreaForm } from "@/components/location/AreaForm";
import { DeviceCards } from "@/components/integrations/DeviceGrid";
import { DevicesUnread, type DeviceItem } from "@/components/integrations/device-ui";
import { listTitle, pageTitle } from "@/lib/ui-conventions";
import { isNetworkClient, isOn } from "@/lib/integrations/state";
import { DEVICE_KINDS } from "@/lib/integrations/types";
import { AREA_ICONS, areaIcon, deviceKey, type Area } from "@/lib/location/area-types";
import { areaDevices, useDeviceGroups } from "@/lib/use-device-groups";
import { useServerState } from "@/lib/use-server-state";
import { COMPACT } from "@/components/integrations/IntegrationActions";
import { cn } from "@/lib/utils";

const failed = (msg: string) => toast.error(msg, { duration: 15000, closeButton: true });

// One room: its devices as cards in category order (they work in place, as on an integration's page); Devices chooses which
// devices are in it
export function AreaPage({ initial, areas }: { initial: Area; areas: Area[] }) {
  const router = useRouter();
  const [area, setArea] = useServerState(initial);
  const { groups, unread, read, change } = useDeviceGroups();
  const [editing, setEditing] = useState(false);
  const [forms, setForms] = useState(0);   // each opening of Edit starts from the saved name and icon
  const [choosing, setChoosing] = useState(false);
  const [opening, setOpening] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const back = () => (window.history.length > 1 ? router.back() : router.push("/user/location/areas"));

  const { items, missing } = areaDevices(area.devices, groups ?? []);
  const count = groups ? items.length + missing.length : area.devices.length;
  const changed = (item: DeviceItem) => change(item.integration.id, item.device.id, () => item.device);

  async function choose() {
    setOpening(true);
    const ok = !!groups || await read();
    setOpening(false);
    if (ok) setChoosing(true); else failed("Couldn't read the devices");
  }
  const on = items.filter(x => isOn(x.device)).length;
  const offline = items.filter(x => !x.device.online).length;

  async function remove() {
    setBusy(true);
    const res = await fetch(`/api/location/areas/${area.id}`, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (!res?.ok) { failed("Couldn't remove the area"); return; }
    toast.success(`Removed ${area.name}`);
    router.push("/user/location/areas");
    router.refresh();
  }

  return (
    <>
      {/* One line: Back, icon and name, totals, Devices, Edit, Remove (phones: icon buttons) */}
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button variant="outline" onClick={back} className="max-md:hidden"><ArrowLeft className="h-4 w-4 mr-1.5" />Back</Button>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-brand max-sm:hidden"><AreaIcon icon={area.icon} className="h-5 w-5" /></span>
        <h1 className={cn(pageTitle, "min-w-0 wrap-break-word max-sm:flex-1")}>{area.name}</h1>
        <span className="text-sm text-muted-foreground max-sm:order-last max-sm:w-full">
          {count} device{count === 1 ? "" : "s"}{on ? ` · ${on} on` : ""}{offline ? <> · <span className="text-destructive">{offline} offline</span></> : null}{groups && missing.length ? <> · <span className="text-destructive">{missing.length} not answering</span></> : null}
        </span>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Button variant="outline" onClick={choose} loading={opening} aria-label="Devices" title="Devices" className={COMPACT.button}><ListChecks className={COMPACT.icon} /><span className={COMPACT.text}>Devices</span></Button>
          <Button variant="outline" onClick={() => { setForms(n => n + 1); setEditing(true); }} aria-label="Edit" title="Edit" className={COMPACT.button}><Pencil className={COMPACT.icon} /><span className={COMPACT.text}>Edit</span></Button>
          <Button variant="outline" onClick={() => setRemoving(true)} aria-label="Remove" title="Remove" className={cn("text-destructive hover:text-destructive", COMPACT.button)}><Trash2 className={COMPACT.icon} /><span className={COMPACT.text}>Remove</span></Button>
        </div>
      </div>

      {unread ? <DevicesUnread onRetry={read} />
        : !groups ? <RowsSkeleton rows={4} boxed />
        : items.length ? <DeviceCards items={items} onChange={changed} />
        : <EmptyState icon={areaIcon(area.icon)} title={count ? "Its devices aren't answering" : "No devices here yet"} description="Choose the devices in this room." action={<Button onClick={choose} loading={opening}><ListChecks className="h-4 w-4 mr-1.5" />Choose Devices</Button>} />}

      <AreaForm key={forms} open={editing} onOpenChange={setEditing} editing={area} onSaved={({ name, icon }) => { setArea(a => ({ ...a, name, icon })); router.refresh(); }} />
      {choosing && groups && <DevicePicker area={area} areas={areas} all={groups.flatMap(g => g.devices.map(device => ({ integration: g.integration, device })))} missing={missing} onClose={() => setChoosing(false)} onSaved={devices => { setArea(a => ({ ...a, devices })); router.refresh(); }} />}

      <Dialog open={removing} onOpenChange={setRemoving}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {area.name}?</DialogTitle>
            <DialogDescription>Its devices stay as they are, in no area.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoving(false)}>Cancel</Button>
            <Button variant="destructive" onClick={remove} loading={busy}>Remove Area</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// Which devices are in the room: every device, searchable, by integration; one in another room says which (choosing it
// moves it here)
function DevicePicker({ area, areas, all: everything, missing, onClose, onSaved }: { area: Area; areas: Area[]; all: DeviceItem[]; missing: string[]; onClose: () => void; onSaved: (devices: string[]) => void }) {
  // Its devices that exist now, and those of an integration that doesn't answer (kept); one that is gone is dropped
  // No network clients, but those in the room already
  const all = everything.filter(x => !isNetworkClient(x.device) || area.devices.includes(deviceKey(x.integration.id, x.device.id)));
  const [chosen, setChosen] = useState(() => { const now = new Set([...all.map(x => deviceKey(x.integration.id, x.device.id)), ...missing]); return new Set(area.devices.filter(k => now.has(k))); });
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const elsewhere = useMemo(() => new Map(areas.filter(a => a.id !== area.id).flatMap(a => a.devices.map(k => [k, a.name] as const))), [areas, area.id]);
  const q = query.trim().toLowerCase();
  const shown = all.filter(x => !q || `${x.device.name} ${x.integration.name} ${DEVICE_KINDS[x.device.kind]}`.toLowerCase().includes(q));
  const groups = [...new Map(shown.map(x => [x.integration.id, x.integration])).values()].map(i => ({ integration: i, items: shown.filter(x => x.integration.id === i.id) }));

  function flip(key: string) {
    setChosen(s => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  }

  async function save() {
    setBusy(true);
    const devices = [...chosen].map(k => ({ integrationId: Number(k.slice(0, k.indexOf(":"))), deviceId: k.slice(k.indexOf(":") + 1) }));
    const res = await fetch(`/api/location/areas/${area.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ devices }) }).catch(() => null);
    setBusy(false);
    if (!res?.ok) { failed("Couldn't save the devices"); return; }
    onSaved([...chosen]);
    onClose();
  }

  return (
    <Dialog open onOpenChange={o => { if (!o) onClose(); }}>
      <DialogContent className={all.length > 10 ? "md:max-w-[min(80rem,calc(100vw-4rem))]" : undefined}>
        <DialogHeader>
          <DialogTitle>Devices in {area.name}</DialogTitle>
          <DialogDescription>{chosen.size} chosen. A device is in one area at most.</DialogDescription>
        </DialogHeader>
        <label className="relative block">
          <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search devices" className="pl-8" aria-label="Search devices" />
        </label>
        <div className="-mx-1 max-h-[55dvh] min-h-0 md:max-h-[65dvh] columns-[15rem] gap-6 overflow-y-auto px-1">
          {groups.map(g => (
            <div key={g.integration.id} className="mb-3 last:mb-0">
              <p className={cn(listTitle, "mb-1 break-after-avoid rounded-md")}>{g.integration.name}</p>
              {g.items.map(x => {
                const key = deviceKey(x.integration.id, x.device.id);
                const other = elsewhere.get(key);
                return (
                  <label key={key} className="flex cursor-pointer break-inside-avoid items-center gap-3 rounded-md px-1 py-1.5 hover:bg-accent/50">
                    <input type="checkbox" checked={chosen.has(key)} onChange={() => flip(key)} className="h-4 w-4 shrink-0 accent-[var(--color-primary)]" />
                    <span className="min-w-0 flex-1">
                      <span className="block wrap-break-word text-sm">{x.device.name}</span>
                      <span className="block wrap-break-word text-xs text-muted-foreground">{DEVICE_KINDS[x.device.kind]}{other && !chosen.has(key) ? ` · in ${other}` : other ? ` · moves from ${other}` : ""}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          ))}
          {!groups.length && <p className="py-6 text-center text-sm text-muted-foreground">No devices match</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={busy}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AreaIcon({ icon, className }: { icon: string; className?: string }) {
  const Icon = AREA_ICONS[icon] ?? AREA_ICONS.house;
  return <Icon className={className} />;
}
