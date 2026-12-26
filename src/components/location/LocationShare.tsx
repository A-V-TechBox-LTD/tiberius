"use client";

import { useEffect } from "react";
import { inApp } from "@/lib/iphone-app";
import { isPhone, sendHere } from "@/lib/phone-info";

const NEAR = 15, SOON = 5000, LATEST = 60_000;   // metres moved and ms since the last report

// Tiberius open on a phone: says which phone it is (Location → People), asks for the location (the phone shows its own
// question) and says where it is while it is open, for the flows that depend on it. A web page gets no location once it
// is closed or hidden: the iPhone app or the phone's own automations take over there (PhoneDialog)
export function LocationShare() {
  useEffect(() => {
    if (!isPhone()) return;
    let watch: number | null = null, refused = false, last: { c: GeolocationCoordinates; at: number } | null = null;
    const stop = () => { if (watch !== null) navigator.geolocation.clearWatch(watch); watch = null; };
    const say = (what?: Parameters<typeof sendHere>[0]) => { sendHere(what).catch(() => { /* said again next time */ }); };
    const seen = ({ coords: c }: GeolocationPosition) => {
      const since = last ? Date.now() - last.at : Infinity;
      const moved = last ? Math.hypot(c.latitude - last.c.latitude, (c.longitude - last.c.longitude) * Math.cos(c.latitude * Math.PI / 180)) * 111_320 : Infinity;
      const better = !!last && c.accuracy < last.c.accuracy / 2;
      if (since < SOON || (since < LATEST && moved < NEAR && !better)) return;
      const before = last;
      last = { c, at: Date.now() };
      sendHere({ position: c }).then(r => { if (!r.ok) last = before; }, () => { last = before; });
    };
    const start = () => {
      if (watch !== null || refused) return;
      watch = navigator.geolocation.watchPosition(seen, e => { if (e.code === e.PERMISSION_DENIED) { refused = true; stop(); say({ problem: "refused" }); } }, { enableHighAccuracy: true, maximumAge: 10_000 });
    };
    // iOS can leave a watch from before the page was hidden silent: a new one each time it is back
    const shown = async () => {
      stop();
      if (document.visibilityState !== "visible") return;
      if (!inApp() && (!window.isSecureContext || !navigator.geolocation)) { say({ problem: "insecure" }); return; }
      // Said no before: asked again only once it was allowed in the phone's settings
      if (refused) refused = !inApp() && (await navigator.permissions?.query({ name: "geolocation" }).catch(() => null))?.state !== "granted";
      last = null;
      say();
      if (document.visibilityState === "visible") start();
    };
    let gone = false;
    const change = () => { if (!gone) shown(); };
    change();
    document.addEventListener("visibilitychange", change);
    return () => { gone = true; document.removeEventListener("visibilitychange", change); stop(); };
  }, []);
  return null;
}
