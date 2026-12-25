"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bell, BellRing, House, MoonStar, Share, Smartphone, Trash2 } from "lucide-react";
import { Pack } from "@/components/Pack";
import { useDateTime } from "@/components/DateTimeProvider";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SettingRow } from "@/components/ui/setting-row";
import { Switch } from "@/components/ui/switch";
import { formatTimeOfDay } from "@/lib/datetime";
import { save } from "@/lib/instant-save";
import { DOOR_MINUTES, KINDS, type NotifyPrefs } from "@/lib/notifications/kinds";
import { sendTestNotification, subscribeThisDevice, thisEndpointId, unsubscribeThisDevice, useNeedsHomeScreen, usePushSupported } from "@/lib/push-client";
import type { PushDevice } from "@/lib/push-devices";
import { listTitle, rowCard, rowList } from "@/lib/ui-conventions";
import { cn } from "@/lib/utils";

const API = "/api/configuration/notifications";
const HALF_HOURS = Array.from({ length: 48 }, (_, i) => i * 30);

function Card({ title, icon: Icon, action, children }: { title: string; icon: React.ElementType; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-label={title} className={rowCard}>
      <div className={cn(listTitle, "gap-3 py-2 text-sm")}><Icon aria-hidden className="h-4 w-4 shrink-0 text-brand" /><h2 className="min-w-0 flex-1">{title}</h2>{action}</div>
      <div className={cn(rowList, "px-3")}>{children}</div>
    </section>
  );
}

// Configuration → Settings → Notifications: which of the user's devices get them, about what, and when not. Every change
// is saved at once
export function NotificationSettings({ devices, initial }: { devices: PushDevice[]; initial: NotifyPrefs }) {
  const router = useRouter();
  const { prefs: time, formatDate } = useDateTime();
  const [prefs, setPrefs] = useState(initial);
  const saved = useRef(initial), last = useRef<Promise<unknown>>(Promise.resolve());

  // One after the other, so the last choice is the one that stays
  function change(next: NotifyPrefs) {
    setPrefs(next);
    last.current = last.current.then(async () => {
      if (await save(API, next, "PUT")) saved.current = next;
      else setPrefs(now => now === next ? saved.current : now);
    });
  }

  const about = (group: (typeof KINDS)[number]["group"]) => KINDS.filter(k => k.group === group).map(k => (
    <div key={k.value}>
      <SettingRow inline label={k.label} description={k.description}>
        <span className="flex shrink-0 items-center gap-3">
          {k.value === "doors" && prefs.on.doors && (
            <Select value={String(prefs.doorMinutes)} onValueChange={v => change({ ...prefs, doorMinutes: Number(v) })}>
              <SelectTrigger aria-label="After how long" className="w-auto gap-2"><SelectValue /></SelectTrigger>
              <SelectContent>{DOOR_MINUTES.map(m => <SelectItem key={m} value={String(m)}>{m === 60 ? "1 hour" : `${m} min`}</SelectItem>)}</SelectContent>
            </Select>
          )}
          <Switch aria-label={k.label} checked={prefs.on[k.value]} onCheckedChange={on => change({ ...prefs, on: { ...prefs.on, [k.value]: on } })} />
        </span>
      </SettingRow>
    </div>
  ));
  const clock = (which: "from" | "to", label: string) => (
    <Select value={String(prefs.quiet[which])} onValueChange={v => change({ ...prefs, quiet: { ...prefs.quiet, [which]: Number(v) } })}>
      <SelectTrigger aria-label={label} className="w-auto gap-2"><SelectValue /></SelectTrigger>
      <SelectContent>{HALF_HOURS.map(m => <SelectItem key={m} value={String(m)}>{formatTimeOfDay(m, time)}</SelectItem>)}</SelectContent>
    </Select>
  );

  return (
    <Pack steady className="gap-3" cards={[
      { key: "devices", node: <Devices devices={devices} refresh={() => router.refresh()} formatDate={formatDate} /> },
      { key: "home", node: <Card title="At home" icon={House}>{about("home")}</Card> },
      { key: "equipment", node: <Card title="Devices and integrations" icon={BellRing}>{about("devices")}</Card> },
      { key: "quiet", node: (
        <Card title="Quiet hours" icon={MoonStar}>
          <SettingRow inline label="No notifications at night" description="Alarms and your flows still come through. What is still wrong afterwards is sent then.">
            <Switch aria-label="Quiet hours" checked={prefs.quiet.on} onCheckedChange={on => change({ ...prefs, quiet: { ...prefs.quiet, on } })} />
          </SettingRow>
          {prefs.quiet.on && <div className="flex flex-wrap items-center gap-2 py-3 text-sm">From {clock("from", "Quiet hours start")} to {clock("to", "Quiet hours end")}</div>}
        </Card>
      ) },
    ]} />
  );
}

// This device's switch, then the user's other devices
function Devices({ devices, refresh, formatDate }: { devices: PushDevice[]; refresh: () => void; formatDate: (d: string) => string }) {
  const supported = usePushSupported(), needsHomeScreen = useNeedsHomeScreen();
  const [thisId, setThisId] = useState<string | null>(null);
  const [working, setWorking] = useState(false), [testing, setTesting] = useState(false);
  const [reading, read] = useTransition();
  const [wanted, setWanted] = useState(false);
  useEffect(() => { thisEndpointId().then(setThisId); }, []);

  // Which device this is, only the browser knows; whether it gets notifications, only the server
  const mine = devices.find(d => d.endpointId === thisId), busy = working || reading;

  async function run(work: () => Promise<unknown>) {
    setWorking(true);
    await work();
    setWorking(false);
    read(refresh);
  }
  const allow = (on: boolean) => {
    setWanted(on);
    return run(async () => { if (on) setThisId(await subscribeThisDevice() ?? await thisEndpointId()); else await unsubscribeThisDevice(); });
  };
  async function test() {
    setTesting(true);
    if (await sendTestNotification(undefined, `${API}/test`)) refresh();
    setTesting(false);
  }

  return (
    <Card title="Your devices" icon={Bell} action={devices.some(d => d.enabled) && <Button size="sm" variant="outline" onClick={test} loading={testing}>Send Test</Button>}>
      <SettingRow inline label="This device" description={needsHomeScreen ? "An iPhone gives notifications only to apps on its Home Screen" : !supported ? "This browser can't get notifications. Open Tiberius at its https address." : "Get notifications here"}>
        <Switch aria-label="Notifications on this device" checked={busy ? wanted : !!mine?.enabled} disabled={busy || !supported || needsHomeScreen} onCheckedChange={allow} />
      </SettingRow>
      {needsHomeScreen && (
        <ol className="list-decimal space-y-1.5 py-3 pl-5 text-sm marker:text-muted-foreground">
          <li>Tap Share <Share aria-label="Share" className="inline h-4 w-4 align-[-0.125rem] text-brand" /> in Safari</li>
          <li>Choose Add to Home Screen</li>
          <li>Open it from the Home Screen and come back here</li>
        </ol>
      )}
      {devices.filter(d => d !== mine).map(d => (
        <SettingRow key={d.id} inline label={<><Smartphone aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />{d.label}</>} description={d.createdAt ? `Added ${formatDate(d.createdAt)}` : undefined}>
          <span className="flex shrink-0 items-center gap-2">
            <Button size="icon" variant="ghost" aria-label={`Remove ${d.label}`} title="Remove" disabled={busy} onClick={() => run(() => save(`${API}/devices`, { id: d.id }, "DELETE"))}><Trash2 className="h-4 w-4" /></Button>
            <Switch aria-label={`Notifications on ${d.label}`} checked={d.enabled} disabled={busy} onCheckedChange={enabled => run(() => save(`${API}/devices`, { id: d.id, enabled }, "PATCH"))} />
          </span>
        </SettingRow>
      ))}
    </Card>
  );
}
