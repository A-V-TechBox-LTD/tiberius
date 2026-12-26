"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, BellRing, Share, Smartphone, Trash2 } from "lucide-react";
import { useDateTime } from "@/components/DateTimeProvider";
import { Button } from "@/components/ui/button";
import { SettingRow } from "@/components/ui/setting-row";
import { Switch } from "@/components/ui/switch";
import { save } from "@/lib/instant-save";
import { KINDS, type NotifyPrefs } from "@/lib/notifications/kinds";
import { useInApp } from "@/lib/iphone-app";
import { sendTestNotification, subscribeThisDevice, thisEndpointId, unsubscribeThisDevice, useNeedsHomeScreen, usePushSupported } from "@/lib/push-client";
import type { PushDevice } from "@/lib/push-devices";
import { groupColumns, groupTitle, rowCard, rowList } from "@/lib/ui-conventions";
import { cn } from "@/lib/utils";

const API = "/api/configuration/notifications";

function Card({ title, icon: Icon, children }: { title: string; icon: React.ElementType; children: React.ReactNode }) {
  return (
    <section aria-label={title} data-plain="md" className={rowCard}>
      <div className={groupTitle}><Icon aria-hidden className="h-4 w-4 shrink-0 text-brand" /><h2 className="min-w-0 flex-1">{title}</h2></div>
      <div className={cn(rowList, "px-3 md:px-0")}>{children}</div>
    </section>
  );
}

// Configuration → Settings → Notifications: this device (turned on here, with a test), the user's others, and what
// Tiberius tells without a flow. Every change is saved at once
export function NotificationSettings({ devices, initial }: { devices: PushDevice[]; initial: NotifyPrefs }) {
  const router = useRouter();
  const { formatDate } = useDateTime();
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

  return (
    <div className={cn(groupColumns, "lg:columns-2")}>
      <Devices devices={devices} refresh={() => router.refresh()} formatDate={formatDate} />
      <Card title="Tell me when" icon={BellRing}>
        {KINDS.map(k => (
          <SettingRow key={k.value} inline label={k.label} description={k.description}>
            <Switch aria-label={k.label} checked={prefs[k.value]} onCheckedChange={on => change({ ...prefs, [k.value]: on })} />
          </SettingRow>
        ))}
        <p className="py-3 text-sm text-muted-foreground">For anything else, add <span className="text-foreground">Send a notification</span> to a <Link href="/flows" className="text-brand underline-offset-4 hover:underline">flow</Link>.</p>
      </Card>
    </div>
  );
}

// This device's switch, then the user's other devices
function Devices({ devices, refresh, formatDate }: { devices: PushDevice[]; refresh: () => void; formatDate: (d: string) => string }) {
  const supported = usePushSupported(), needsHomeScreen = useNeedsHomeScreen(), inApp = useInApp();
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
  async function test(id: string) {
    setTesting(true);
    await sendTestNotification(id);
    setTesting(false);
  }

  return (
    <Card title="Your devices" icon={Bell}>
      <SettingRow inline label="This device" description={needsHomeScreen ? "An iPhone gives notifications only to apps on its Home Screen" : inApp ? "The iPhone app has no notifications yet. Tiberius on the Home Screen, added from Safari, does" : !supported ? "This browser can't get notifications. Open Tiberius at its https address." : "Get notifications here"}>
        <Switch aria-label="Notifications on this device" checked={busy ? wanted : !!mine?.enabled} disabled={busy || !supported || needsHomeScreen} onCheckedChange={allow} />
      </SettingRow>
      {mine?.enabled && !busy && (
        <SettingRow inline label="Test" description="See if a notification reaches this device">
          <Button size="sm" variant="outline" onClick={() => test(mine.endpointId)} loading={testing}>Send Test</Button>
        </SettingRow>
      )}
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
