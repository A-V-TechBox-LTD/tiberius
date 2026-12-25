"use client";

// Notifications on a phone, as in iPhone Settings → Notifications: this phone's Allow Notifications switch, then every
// device that gets notifications (On/Off), each opening its own page (/admin/settings/notifications/[id]). On an iPhone that
// opened the webapp in Safari, the page explains Add to Home Screen, because iOS only notifies Home Screen apps.
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Globe, Laptop, Monitor, Share, Smartphone, Tablet, Trash2 } from "lucide-react";
import { ListSection, ListRow, ListTile } from "@/components/ui/inset-list";
import { SwipeRow } from "@/components/ui/swipe-row";
import { Switch } from "@/components/ui/switch";
import { Spinner } from "@/components/ui/spinner";
import { useDateTime } from "@/components/DateTimeProvider";
import { goUp, save } from "@/lib/instant-save";
import { usePushSupported, useNeedsHomeScreen, thisEndpointId, subscribeThisDevice, unsubscribeThisDevice, sendTestNotification } from "@/lib/push-client";
import type { PushDevice } from "@/lib/push-devices";

const DEVICES_API = "/api/admin/settings/notifications/devices";

const deviceIcon = (label: string) =>
  /iPhone|Android/.test(label) ? Smartphone : /iPad/.test(label) ? Tablet : /Mac/.test(label) ? Laptop : /Windows|Linux/.test(label) ? Monitor : Globe;

const setDeviceEnabled = (id: number, enabled: boolean) => save(DEVICES_API, { id, enabled }, "PATCH");
const removeDevice = (id: number) => save(DEVICES_API, { id }, "DELETE");

// "This device" is known only in the browser: its subscription's endpoint
function useThisId() {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => { thisEndpointId().then(setId); }, []);
  return [id, setId] as const;
}

// A test notification as an action row, with a spinner while it sends
function SendTestRow({ deviceId, disabled }: { deviceId?: number; disabled?: boolean }) {
  const router = useRouter();
  const [sending, setSending] = useState(false);
  async function send() {
    setSending(true);
    try { if (await sendTestNotification(deviceId)) router.refresh(); } finally { setSending(false); }
  }
  return (
    <ListRow label="Send Test Notification" tone="action" onClick={sending || disabled ? undefined : send} className={disabled ? "opacity-50" : undefined}>
      {sending && <Spinner className="h-4 w-4 text-muted-foreground" />}
    </ListRow>
  );
}

export function PhoneNotifications({ devices }: { devices: PushDevice[] }) {
  const router = useRouter();
  const { formatDate } = useDateTime();
  const supported = usePushSupported();
  const needsHomeScreen = useNeedsHomeScreen();
  const [thisId, setThisId] = useThisId();
  const [working, setWorking] = useState(false);
  const [reading, read] = useTransition();   // the list, after a change
  const [wanted, setWanted] = useState(false);
  const busy = working || reading;
  // Allowed only if the server has it so: it may have been turned off or removed from another device
  const allowed = busy ? wanted : devices.some(d => d.endpointId === thisId && d.enabled);

  async function allow(on: boolean) {
    setWanted(on);
    setWorking(true);
    if (on) { const id = await subscribeThisDevice(); if (id) setThisId(id); }
    else await unsubscribeThisDevice();
    read(() => router.refresh());
    setWorking(false);
  }

  async function remove(device: PushDevice) {
    if (await removeDevice(device.id)) router.refresh();
  }

  const thisFooter = needsHomeScreen
    ? "iPhone only delivers notifications to apps on the Home Screen."
    : !supported ? "This browser can't receive push notifications."
    : "Notifications reach this device while you're signed in to the webapp here.";

  return (
    <>
      <ListSection header="This Device" footer={thisFooter}>
        <ListRow label="Allow Notifications">
          {busy && <Spinner className="h-4 w-4 text-muted-foreground" />}
          <Switch aria-label="Allow Notifications on this device" checked={allowed} disabled={busy || !supported || needsHomeScreen} onCheckedChange={allow} />
        </ListRow>
      </ListSection>

      {needsHomeScreen && (
        <ListSection footer="Then turn on Allow Notifications.">
          {[<>Tap Share <Share className="inline h-4 w-4 align-[-0.125rem] text-brand" /> in Safari</>, "Choose Add to Home Screen", "Open the webapp from the Home Screen and come back here"].map((step, i) => (
            <ListRow key={i} label={<span className="whitespace-normal">{step}</span>} media={<span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-[0.8125rem] font-bold text-primary-foreground">{i + 1}</span>} />
          ))}
        </ListSection>
      )}

      {devices.length > 0 && (
        <ListSection header="Devices" footer="Swipe a device left to remove it.">
          {devices.map(d => (
            <SwipeRow key={d.id} actions={[{ label: "Remove", icon: Trash2, destructive: true, onClick: () => remove(d) }]}>
              <ListRow
                href={`/admin/settings/notifications/${d.number}`}
                label={d.label}
                sublabel={[d.endpointId === thisId ? "This device" : null, d.createdAt ? `Added ${formatDate(d.createdAt)}` : null].filter(Boolean).join(" · ") || undefined}
                value={d.enabled ? "On" : "Off"}
                media={<ListTile icon={deviceIcon(d.label)} />}
              />
            </SwipeRow>
          ))}
        </ListSection>
      )}

      <ListSection footer={devices.some(d => d.enabled) ? "Goes to every device that's on." : devices.length ? "Every device is off." : "Turn on Allow Notifications on a device first."}>
        <SendTestRow disabled={!devices.some(d => d.enabled)} />
      </ListSection>
    </>
  );
}

// One device: its switch, when it was added, a test, and remove
export function DeviceSettings({ device }: { device: PushDevice }) {
  const router = useRouter();
  const { formatDate } = useDateTime();
  const [enabled, setEnabled] = useState(device.enabled);
  const [thisId] = useThisId();
  const isThis = device.endpointId === thisId;

  async function toggle(on: boolean) {
    setEnabled(on);
    if (await setDeviceEnabled(device.id, on)) router.refresh();
    else setEnabled(!on);
  }

  async function remove() {
    if (!await removeDevice(device.id)) return;
    // This browser's own subscription is useless once its device is gone
    if (isThis) await unsubscribeThisDevice();
    goUp(router, "/admin/settings/notifications");
  }

  return (
    <>
      <ListSection footer="Turn off to stop notifications on this device without removing it.">
        <ListRow label="Allow Notifications">
          <Switch aria-label="Allow Notifications" checked={enabled} onCheckedChange={toggle} />
        </ListRow>
      </ListSection>
      <ListSection>
        {isThis && <ListRow label="This Device" value="Yes" />}
        {device.createdAt && <ListRow label="Added" value={formatDate(device.createdAt)} />}
      </ListSection>
      <ListSection>
        <SendTestRow deviceId={device.id} disabled={!enabled} />
      </ListSection>
      <ListSection footer="It's added again when notifications are turned on on that device.">
        <ListRow label="Remove Device" tone="destructive" onClick={remove} />
      </ListSection>
    </>
  );
}
