"use client";

import { useEffect } from "react";
import version from "../../version.json";

// The version in the URL makes every release install a fresh service worker, which re-caches public/updating.html
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register(`/sw.js?v=${version.version}`).catch(() => {});
    }
  }, []);
  return null;
}
