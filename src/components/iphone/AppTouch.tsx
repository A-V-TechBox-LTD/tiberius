"use client";

import { useEffect } from "react";
import { inApp, tellApp } from "@/lib/iphone-app";

const FELT = "[role=switch], [role=checkbox], [role=radio], [role=tab], .tab-bar-item, [data-item], [data-touch]";

// In the iPhone app, what is switched is also felt. data-item: a device on a floorplan; data-touch: a card that switches something
export function AppTouch() {
  useEffect(() => {
    if (!inApp()) return;
    const press = (e: MouseEvent) => { if (e.target instanceof Element && e.target.closest(FELT)) tellApp("touch"); };
    document.addEventListener("click", press, true);
    return () => document.removeEventListener("click", press, true);
  }, []);
  return null;
}
