"use client";

import { useEffect, useState } from "react";
import { Copy, LocateFixed, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { copyText } from "@/lib/copy";
import type { Movement } from "@/lib/location/people-types";
import { linkOfZone, type Zone } from "@/lib/location/zone-types";
import { tellApp, useInApp } from "@/lib/iphone-app";
import { isPhone, sendHere } from "@/lib/phone-info";

const failed = (msg: string) => toast.error(msg, { duration: 15000, closeButton: true });
const BLOCKED = "Location isn't allowed here. On an iPhone: Settings → Privacy & Security → Location Services";

// One's own phone: whether its location works, and what says it arrived or left while Tiberius is closed: the iPhone app,
// or the links the phone's Shortcuts app opens
export function PhoneDialog({ zones, onHeard, onClose }: { zones: Zone[]; onHeard: () => void; onClose: () => void }) {
  const [link, setLink] = useState<{ key: string; lasting: boolean } | null>(null);
  const [zone, setZone] = useState(zones[0]?.id);
  const [busy, setBusy] = useState<"here" | "new" | null>(null);
  const [here, setHere] = useState<string | null>(null);
  const app = useInApp();

  useEffect(() => {
    fetch("/api/location/phone/link", { cache: "no-store" }).then(r => r.json()).then(j => setLink(j.key ? j : null)).catch(() => failed("Couldn't read the links"));
  }, []);

  function check() {
    if (!navigator.geolocation) { failed("This browser can't tell its location"); return; }
    setBusy("here");
    navigator.geolocation.getCurrentPosition(async p => {
      const res = await sendHere({ position: p.coords }).catch(() => null), json = await res?.json().catch(() => null) as { zones?: string[] } | null;
      setBusy(null);
      if (!json?.zones) { failed("Tiberius didn't answer"); return; }
      setHere(json.zones.length ? `It works: you are at ${json.zones.join(" and ")}.` : "It works: you aren't in any zone now.");
      onHeard();
    }, e => { setBusy(null); failed(e.code === e.PERMISSION_DENIED ? BLOCKED : "The location couldn't be found"); }, { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 });   // a fresh one never comes while LocationShare is watching
  }

  async function copy(event: Movement) {
    const place = zones.find(z => z.id === zone);
    if (!link || !place) return;
    if (await copyText(`${window.location.origin}/api/location/phone/${link.key}?zone=${encodeURIComponent(linkOfZone(zones, place))}&event=${event}`)) toast.success(`${event === "arrives" ? "Arrive" : "Leave"} link copied`); else failed("Couldn't copy the link");
  }

  async function renew() {
    setBusy("new");
    const json = await fetch("/api/location/phone/link", { method: "POST" }).then(r => r.json()).catch(() => null) as { key: string; lasting: boolean } | null;
    setBusy(null);
    if (!json?.key) { failed("Couldn't make new links"); return; }
    setLink(json);
    toast.success("New links made. The old ones stopped working");
  }

  return (
    <Dialog open onOpenChange={o => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>My phone</DialogTitle>
          <DialogDescription>So that flows know when you arrive and leave.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4 text-sm">
          <section className="flex flex-col items-start gap-2">
            <p className="font-medium">While Tiberius is open</p>
            <p className="text-muted-foreground">Open Tiberius on your phone and allow the location when it asks. The rest goes by itself.</p>
            {isPhone() && <Button size="sm" variant="outline" onClick={check} loading={busy === "here"}><LocateFixed className="h-4 w-4 mr-1.5" />Check this phone</Button>}
            {here && <p role="status">{here}</p>}
          </section>
          <section className="flex flex-col gap-2">
            <p className="font-medium">While it is closed</p>
            {app ? <>
              <p className="text-muted-foreground">The app says when you arrive at and leave your zones. Turn it on in its settings.</p>
              <Button size="sm" variant="outline" className="self-start" onClick={() => { onClose(); tellApp("settings"); }}><Smartphone className="h-4 w-4 mr-1.5" />App settings</Button>
            </> : <>
              <p className="text-muted-foreground">iPhones give a web app no location once it is closed. The iPhone&apos;s own Shortcuts app does this part, once set up:</p>
              <Select value={zone ? String(zone) : ""} onValueChange={v => setZone(Number(v))}>
                <SelectTrigger aria-label="Zone" className="w-full" disabled={!zones.length}><SelectValue placeholder={zones.length ? "Choose a zone" : "No zones yet: add them in Zones"} /></SelectTrigger>
                <SelectContent>{zones.map(z => <SelectItem key={z.id} value={String(z.id)}>{z.name}</SelectItem>)}</SelectContent>
              </Select>
              <ol className="flex list-decimal flex-col gap-1.5 pl-5">
                <li>Shortcuts → Automation → New: <b>Arrive</b>, choose the place, <b>Run Immediately</b>.</li>
                <li>Add the action <b>Get Contents of URL</b> and paste the arrive link.</li>
                <li>The same again with <b>Leave</b> and the leave link.</li>
              </ol>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" disabled={!link || !zone} onClick={() => copy("arrives")}><Copy className="h-4 w-4 mr-1.5" />Arrive link</Button>
                <Button size="sm" variant="outline" disabled={!link || !zone} onClick={() => copy("leaves")}><Copy className="h-4 w-4 mr-1.5" />Leave link</Button>
                <Button size="sm" variant="ghost" className="ml-auto" disabled={!link} loading={busy === "new"} onClick={renew}>New links</Button>
              </div>
              <p className="text-xs text-muted-foreground">The links are yours alone and can only say that you arrived or left. The phone must reach this address from outside too.{link && (link.lasting ? " If you set Tiberius up again, they stay the same with the same address, encryption key, username and zone name."
                : " If you set Tiberius up again they change, because TIBERIUS_ENCRYPTION_KEY is missing or too simple.")}</p>
            </>}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
