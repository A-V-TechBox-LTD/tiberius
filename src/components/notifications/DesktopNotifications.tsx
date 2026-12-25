"use client";

// Notifications from md: this device's Enable/Disable, every device with its switch, test and remove buttons, and Send
// Test Notification (a phone gets PhoneNotifications: a page per device)
import { useState, useEffect } from "react";
import { toast } from "sonner";
import { Bell, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { TabBody } from "@/components/ui/tab-card";
import { SettingRow } from "@/components/ui/setting-row";
import { Spinner } from "@/components/ui/spinner";
import { useDateTime } from "@/components/DateTimeProvider";
import { rowList, formFooter } from "@/lib/ui-conventions";
import { save } from "@/lib/instant-save";
import { useServerState } from "@/lib/use-server-state";
import { usePushSupported, thisEndpointId, subscribeThisDevice, unsubscribeThisDevice, sendTestNotification } from "@/lib/push-client";
import type { PushDevice } from "@/lib/push-devices";

const API = "/api/admin/settings/notifications/devices";

export function DesktopNotifications({ initialDevices }: { initialDevices: PushDevice[] }) {
  const { formatDate } = useDateTime();
  const [devices, setDevices] = useServerState(initialDevices);
  const supported = usePushSupported();
  const [thisId, setThisId] = useState<string | null>(null);
  const [subscribing, setSubscribing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [notifyingDevice, setNotifyingDevice] = useState<number | null>(null);
  // Which device this is, only the browser knows; whether it gets notifications, only the server: it may have been turned
  // off or removed from another device, or belong to another admin
  const subscribed = devices.some(d => d.endpointId === thisId && d.enabled);

  useEffect(() => {
    thisEndpointId().then(setThisId);
  }, []);

  async function loadDevices() {
    const d = await fetch(API).then(r => r.ok ? r.json() : null).catch(() => null);
    if (d) setDevices(d.devices);
  }

  async function toggleSubscription() {
    setSubscribing(true);
    try {
      if (subscribed) {
        if (await unsubscribeThisDevice()) { setThisId(null); toast.success("Notifications disabled for this device"); }
      } else {
        const id = await subscribeThisDevice();
        if (id) { setThisId(id); toast.success("Notifications enabled for this device"); }
      }
      await loadDevices();
    } finally { setSubscribing(false); }
  }

  async function toggleDevice(id: number, enabled: boolean) {
    setDevices(prev => prev.map(d => d.id === id ? { ...d, enabled } : d));
    if (!await save(API, { id, enabled }, "PATCH")) setDevices(prev => prev.map(d => d.id === id ? { ...d, enabled: !enabled } : d));
  }

  async function removeDevice(device: PushDevice) {
    if (!await save(API, { id: device.id }, "DELETE")) return;
    setDevices(prev => prev.filter(d => d.id !== device.id));
  }

  async function sendToDevice(id: number) {
    setNotifyingDevice(id);
    try { if (await sendTestNotification(id)) await loadDevices(); } finally { setNotifyingDevice(null); }
  }

  async function sendTest() {
    setTesting(true);
    try { if (await sendTestNotification()) { setThisId(await thisEndpointId()); await loadDevices(); } } finally { setTesting(false); }
  }

  const enabledCount = devices.filter(d => d.enabled).length;

  return (
    <TabBody>
      <div className={rowList}>
        <SettingRow
          inline
          label="This device"
          description={!supported
            ? "Push notifications are not supported in this browser."
            : subscribed ? "Enabled — this device receives notifications." : "Disabled — enable to receive notifications here."}
        >
          {supported && (
            <Button size="sm" variant={subscribed ? "outline" : "default"} onClick={toggleSubscription} loading={subscribing}>
              {subscribed ? "Disable" : "Enable"}
            </Button>
          )}
        </SettingRow>
        {devices.map(device => (
          <div key={device.id} className="flex items-center gap-2 py-2.5">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="min-w-0 text-sm font-medium truncate">{device.label}</span>
                {device.endpointId === thisId && <span className="text-[0.625rem] font-semibold px-1.5 py-0.5 rounded-full bg-primary/10 text-brand shrink-0">This device</span>}
              </div>
              {device.createdAt && <p className="text-xs text-muted-foreground">Added {formatDate(device.createdAt)}</p>}
            </div>
            <Switch checked={device.enabled} onCheckedChange={v => toggleDevice(device.id, v)} aria-label={`Toggle notifications for ${device.label}`} />
            {device.enabled && (
              <button
                type="button"
                onClick={() => sendToDevice(device.id)}
                disabled={notifyingDevice === device.id}
                className="h-8 w-8 flex items-center justify-center rounded-md hover:bg-secondary transition-colors text-muted-foreground hover:text-foreground shrink-0"
                aria-label={`Send test notification to ${device.label}`}
                title="Send test notification"
              >
                {notifyingDevice === device.id ? <Spinner className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => removeDevice(device)}
              className="h-8 w-8 flex items-center justify-center rounded-md hover:bg-destructive/10 transition-colors text-muted-foreground hover:text-destructive shrink-0"
              aria-label={`Remove ${device.label}`}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
      <div className={`${formFooter} sm:items-center`}>
        {enabledCount === 0 && (
          <p className="text-xs text-muted-foreground sm:mr-auto">
            {devices.length === 0 ? "Enable notifications on this device first." : "All devices are disabled."}
          </p>
        )}
        <Button onClick={sendTest} disabled={enabledCount === 0} loading={testing} variant="outline">
          Send Test Notification
        </Button>
      </div>
    </TabBody>
  );
}
