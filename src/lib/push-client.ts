"use client";

// Push notifications in the browser: turning them on or off for this device and sending a test. Used by
// Configuration → Settings → Notifications and by System's Notifications pages.
import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { standalone } from "@/lib/standalone";

function urlBase64ToArrayBuffer(base64String: string): ArrayBuffer {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const raw = atob((base64String + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr.buffer;
}

export const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

// iPhone and iPad only deliver push to a web app opened from the Home Screen
export const needsHomeScreen = () =>
  /iPhone|iPad/.test(navigator.userAgent) && !standalone();

// Both of the above for rendering: false on the server, the browser's answer once hydrated
const noSubscribe = () => () => {};
export const usePushSupported = () => useSyncExternalStore(noSubscribe, pushSupported, () => false);
export const useNeedsHomeScreen = () => useSyncExternalStore(noSubscribe, needsHomeScreen, () => false);

// This browser's subscription as the device list names it (endpointId in push-devices.ts), or null
const idOf = async (endpoint: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint)))].map(b => b.toString(16).padStart(2, "0")).join("");
export async function thisEndpointId(): Promise<string | null> {
  if (!pushSupported()) return null;
  try {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    return sub ? await idOf(sub.endpoint) : null;
  } catch { return null; }
}

// Asks for permission and subscribes; returns the new endpoint id, or null (with a toast) when it didn't work
export async function subscribeThisDevice(): Promise<string | null> {
  try {
    if (await Notification.requestPermission() !== "granted") { toast.error("Notifications aren't allowed for this site. Allow them in the browser or iPhone settings."); return null; }
    const vapid = await fetch("/api/push/vapid-public-key");
    if (!vapid.ok) throw new Error("Push isn't set up yet. Reload the page and try again.");
    const { publicKey } = await vapid.json();
    const reg = await navigator.serviceWorker.ready;
    const existing = await reg.pushManager.getSubscription();
    if (existing) await existing.unsubscribe();
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToArrayBuffer(publicKey) });
    const json = sub.toJSON();
    const r = await fetch("/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }) });
    if (!r.ok) throw new Error("Couldn't register this device");
    return await idOf(sub.endpoint);
  } catch (err) {
    toast.error(err instanceof Error ? err.message : "Couldn't turn on notifications");
    return null;
  }
}

export async function unsubscribeThisDevice(): Promise<boolean> {
  try {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) {
      const r = await fetch("/api/push/subscribe", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
      if (!r.ok) throw new Error("Couldn't turn off notifications");
      await sub.unsubscribe();
    }
    return true;
  } catch (err) {
    toast.error(err instanceof Error ? err.message : "Couldn't turn off notifications");
    return false;
  }
}

// A test notification to one device, or to every device that's on (url: System's own or the user's); the result is a toast. Returns whether devices
// changed on the server (expired ones are removed), so the caller can reload them.
export async function sendTestNotification(deviceId?: number, url = "/api/admin/settings/notifications/test"): Promise<boolean> {
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(deviceId === undefined ? {} : { deviceId }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { toast.error(d.error ?? "Test failed", { duration: 15000, closeButton: true }); return !!d.expired; }
    const devices = `${d.sent} device${d.sent === 1 ? "" : "s"}`;
    if (d.failed > 0) { toast.success(`Test sent to ${devices}. ${d.failed} failed: turn notifications off and on again on those devices.`); return true; }
    toast.success(deviceId === undefined ? `Test notification sent to ${devices}` : "Test notification sent");
    return false;
  } catch {
    toast.error("Couldn't send the test notification");
    return false;
  }
}
