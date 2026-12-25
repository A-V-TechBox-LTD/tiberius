"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { ChevronDown, Smartphone, Trash2, UserRound, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { ListTile } from "@/components/ui/inset-list";
import { useDateTime } from "@/components/DateTimeProvider";
import type { Person } from "@/lib/location/people-types";
import { distance, metres, type Zone } from "@/lib/location/zone-types";
import { listBox, pageTitle } from "@/lib/ui-conventions";
import { useServerState } from "@/lib/use-server-state";
import { cn } from "@/lib/utils";
import { PhoneDialog } from "./PhoneDialog";
import type { Placed } from "./ZoneMap";

// Leaflet needs the browser (window), so the map loads on the client only
const ZoneMap = dynamic(() => import("./ZoneMap"), { ssr: false, loading: () => <div className="h-full w-full animate-pulse bg-muted" /> });

const EVERY = 15_000;
const hasPlace = (p: Person): p is Placed => !!p.position;

// Location → People: everyone who uses Tiberius from a phone, on the map and in a list beside it (below on a phone);
// pressing one shows all their phone tells. Read again while the page is open
export function PeoplePage({ zones, people: initial }: { zones: Zone[]; people: Person[] }) {
  const [people, setPeople] = useServerState(initial);
  const [selected, setSelected] = useState<number | null>(initial.find(hasPlace)?.id ?? initial[0]?.id ?? null);
  const [found, setFound] = useState(0);   // counts the presses: the map goes to that person
  const [phone, setPhone] = useState(false);
  const [removing, setRemoving] = useState<Person | null>(null);
  const [busy, setBusy] = useState(false);

  async function read() {
    const json = await fetch("/api/location/people", { cache: "no-store" }).then(r => r.json()).catch(() => null) as { people?: Person[] } | null;
    if (json?.people) setPeople(json.people);
  }
  useEffect(() => {
    const again = () => { if (document.visibilityState === "visible") read(); };
    const timer = setInterval(again, EVERY);
    document.addEventListener("visibilitychange", again);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", again); };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  async function remove() {
    if (!removing) return;
    setBusy(true);
    const json = await fetch(`/api/location/people?id=${removing.id}`, { method: "DELETE" }).then(r => r.json()).catch(() => null) as { people?: Person[] } | null;
    setBusy(false);
    if (!json?.people) { toast.error(`Couldn't remove ${removing.name}`, { duration: 15000, closeButton: true }); return; }
    setPeople(json.people);
    toast.success(`Removed ${removing.name}`);
    setRemoving(null);
  }

  const home = zones.find(z => z.home), atHome = people.filter(p => p.at.some(a => a.zone === home?.id)).length;
  const pick = (id: number) => { setSelected(id); setFound(n => n + 1); };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className={pageTitle}>People</h1>
        <span className="text-sm text-muted-foreground max-sm:order-last max-sm:w-full">
          {people.length} {people.length === 1 ? "person" : "people"}{home && people.length ? ` · ${atHome || "Nobody"} at ${home.name}` : ""}
        </span>
        <Button variant="outline" onClick={() => setPhone(true)} aria-label="My phone" className="ml-auto max-sm:h-9 max-sm:w-9 max-sm:px-0">
          <Smartphone className="h-4 w-4 sm:mr-1.5" /><span className="max-sm:hidden">My phone</span>
        </Button>
      </div>

      {!people.length ? (
        <EmptyState icon={UsersRound} title="Nobody yet" description="Sign in to Tiberius on a phone and allow the location when it asks: its person appears here." />
      ) : (
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="ui-card h-[45dvh] overflow-hidden rounded-xl border border-edge bg-card shadow-xs lg:h-[calc(100dvh-8rem)]">
            <ZoneMap zones={zones} people={people.filter(hasPlace)} selected={selected} found={found} onSelect={setSelected} />
          </div>
          <div className="min-w-0">
            <div className={listBox}>
              {people.map(p => (
                <PersonRow key={p.id} person={p} zones={zones} open={p.id === selected} onOpen={() => { if (p.id === selected) setSelected(null); else pick(p.id); }} onRemove={() => setRemoving(p)} />
              ))}
            </div>
          </div>
        </div>
      )}

      {phone && <PhoneDialog zones={zones} onHeard={read} onClose={() => setPhone(false)} />}
      <Dialog open={!!removing} onOpenChange={o => { if (!o) setRemoving(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {removing?.name}?</DialogTitle>
            <DialogDescription>Their arrive and leave links stop working. They appear again when they open Tiberius on a phone.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoving(null)}>Cancel</Button>
            <Button variant="destructive" onClick={remove} loading={busy}>Remove</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function PersonRow({ person: p, zones, open, onOpen, onRemove }: { person: Person; zones: Zone[]; open: boolean; onOpen: () => void; onRemove: () => void }) {
  const { formatRecent } = useDateTime();
  const { phone, position: at } = p;
  const inZones = p.at.flatMap(a => { const zone = zones.find(z => z.id === a.zone); return zone ? [`${zone.name} since ${formatRecent(a.since)}`] : []; });
  const near = at && zones.map(z => ({ name: z.name, gap: metres(at, z) })).sort((a, b) => a.gap - b.gap)[0];
  const where = inZones.length ? inZones.join(" · ")
    : p.problem === "refused" ? "Location not allowed on the phone"
    : p.problem === "insecure" ? "No location: Tiberius was opened without https"
    : near ? `${distance(near.gap)} from ${near.name}` : at ? "Shown on the map" : "Location not known now";
  const details: [string, string | undefined | null][] = [
    ["Location", at && `${at.latitude.toFixed(5)}, ${at.longitude.toFixed(5)}`],
    ["Right to within", at && distance(at.accuracy)],
    ["Located", at && formatRecent(at.at)],
    ["Speed", at?.speed ? `${Math.round(at.speed * 3.6)} km/h` : null],
    ["Altitude", at?.altitude !== null && at?.altitude !== undefined ? `${Math.round(at.altitude)} m` : null],
    ["Phone", phone && `${phone.model} · ${phone.system}`],
    ["Opened in", phone?.app],
    ["Battery", phone?.battery !== undefined ? `${phone.battery}%${phone.charging ? " · charging" : ""}` : null],
    ["Network", phone?.network],
    ["Notifications", phone && (phone.notifications ? "Allowed" : "Not allowed")],
    ["Language", phone?.language],
    ["Timezone", phone?.timezone.replace(/_/g, " ")],
    ["Screen", phone?.screen],
    ["Last seen", formatRecent(p.seen)],
  ];
  return (
    <div className={cn("transition-colors", open && "bg-accent/50")}>
      <button type="button" onClick={onOpen} aria-expanded={open} className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left">
        <ListTile icon={UserRound} />
        <span className="min-w-0 flex-1">
          <span className="block wrap-break-word font-medium">{p.name}</span>
          <span className="block wrap-break-word text-xs text-muted-foreground">{where}</span>
          <span className="block wrap-break-word text-xs text-muted-foreground">{phone ? phone.model : "Arrive and leave links"} · {formatRecent(p.seen)}</span>
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="px-3 pb-3">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 border-t pt-2.5 text-sm">
            {details.map(([label, value]) => value && (
              <div key={label} className="contents"><dt className="text-muted-foreground">{label}</dt><dd className="text-right wrap-break-word">{value}</dd></div>
            ))}
          </dl>
          <div className="flex justify-end pt-2.5">
            <Button size="sm" variant="outline" onClick={onRemove} className="text-destructive hover:text-destructive"><Trash2 className="h-4 w-4 mr-1.5" />Remove</Button>
          </div>
        </div>
      )}
    </div>
  );
}
