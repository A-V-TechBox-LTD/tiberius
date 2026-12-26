"use client";

// What this phone's browser tells about it, and sending it to Tiberius (Location → People)
import { browserTimezone } from "@/lib/datetime";
import type { Here, Phone } from "@/lib/location/people-types";
import { inApp } from "@/lib/iphone-app";
import { standalone } from "@/lib/standalone";

// Phones only: a tablet or computer stays at home when its person leaves
export const isPhone = () => /iPhone|Android.+Mobile/.test(navigator.userAgent);

interface Extras {
  userAgentData?: { getHighEntropyValues(hints: string[]): Promise<{ model?: string; platformVersion?: string }> };
  getBattery?: () => Promise<{ level: number; charging: boolean }>;
  connection?: { type?: string };
}

// Since iOS 26 the browser gives a made-up older iOS number ("18_6", "18_7"); only Safari's own version tells the real one
function iosVersion(ua: string) {
  const safari = ua.match(/Version\/(\d+(?:\.\d+)?)/)?.[1];
  if (safari) return `iOS ${safari}`;
  const [, major, minor] = ua.match(/iPhone OS (\d+)_(\d+)/) ?? [];
  if (!major) return "iOS";
  return Number(major) > 18 || (Number(major) === 18 && Number(minor) >= 6) ? "iOS 18.6 or later" : `iOS ${major}.${minor}`;
}

function browser(ua: string) {
  const named = ([["CriOS", "Chrome"], ["FxiOS", "Firefox"], ["Firefox", "Firefox"], ["EdgiOS", "Edge"], ["EdgA", "Edge"], ["OPR", "Opera"], ["SamsungBrowser", "Samsung Internet"], ["Chrome", "Chrome"]] as const).find(([mark]) => ua.includes(`${mark}/`));
  return named?.[1] ?? (ua.includes("Safari/") ? "Safari" : "Browser");
}

const NETWORKS: Record<string, string> = { wifi: "Wi-Fi", cellular: "Mobile data", ethernet: "Cable", none: "None" };

async function phoneInfo(): Promise<Phone> {
  const ua = navigator.userAgent, nav = navigator as Navigator & Extras, iphone = ua.includes("iPhone");
  const [more, battery] = await Promise.all([
    nav.userAgentData?.getHighEntropyValues(["model", "platformVersion"]).catch(() => null),
    nav.getBattery?.().catch(() => null),
  ]);
  // Chrome writes "K" for every Android model
  const model = more?.model || ua.match(/Android [^;]+; ([^;)]+?)(?: Build|[;)])/)?.[1], android = more?.platformVersion?.split(".")[0] || ua.match(/Android (\d+)/)?.[1];
  const network = nav.connection?.type && NETWORKS[nav.connection.type];
  return {
    model: iphone ? "iPhone" : model && model !== "K" ? model.slice(0, 100) : "Android phone",
    system: iphone ? iosVersion(ua) : `Android ${android ?? ""}`.trim(),
    app: inApp() ? "iPhone app" : standalone() ? "Home Screen app" : browser(ua),
    screen: `${screen.width} × ${screen.height}`, language: navigator.language, timezone: browserTimezone(),
    notifications: "Notification" in window && Notification.permission === "granted",
    ...(battery ? { battery: Math.round(battery.level * 100), charging: battery.charging } : {}),
    ...(network ? { network } : {}),
  };
}

export async function sendHere({ position: c, problem }: { position?: GeolocationCoordinates; problem?: Here["problem"] } = {}) {
  const position = c && { latitude: c.latitude, longitude: c.longitude, accuracy: c.accuracy, altitude: c.altitude, speed: c.speed };
  return fetch("/api/location/here", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: await phoneInfo(), position, problem } satisfies Here) });
}
