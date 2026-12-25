"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

// From md the page scrolls inside its panel, not the window. This does for the panel what a browser does for a window:
// Back and Forward (and a reload) return to where the page was, and the keys scroll it without a click on it first.
const KEY = "page-scroll:";
const panel = () => { const e = document.querySelector<HTMLElement>("main .ui-page"); return e && getComputedStyle(e).overflowY === "auto" ? e : null; };

export function PageScroll() {
  const path = usePathname();
  const shown = useRef(path);
  const returning = useRef(true);   // the first page: after a reload it goes back to its place too

  useEffect(() => {
    const popped = () => { returning.current = true; };
    const keep = (e: Event) => {
      const at = e.target;
      if (at instanceof HTMLElement && at === panel()) try { sessionStorage.setItem(KEY + shown.current, String(Math.round(at.scrollTop))); } catch { /* storage off */ }
    };
    window.addEventListener("popstate", popped);
    document.addEventListener("scroll", keep, { capture: true, passive: true });
    return () => { window.removeEventListener("popstate", popped); document.removeEventListener("scroll", keep, { capture: true }); };
  }, []);

  useEffect(() => {
    const back = returning.current && (shown.current !== path || performance.getEntriesByType("navigation").some(n => (n as PerformanceNavigationTiming).type !== "navigate"));
    returning.current = false;
    shown.current = path;
    let top = 0, frame = 0, tries = 60;
    if (back) try { top = Number(sessionStorage.getItem(KEY + path)) || 0; } catch { /* storage off */ }
    // A page that fills in after it opens is long enough only a moment later
    const place = () => {
      const e = panel();
      if (!e) return;
      if (top) e.scrollTop = top;
      e.tabIndex = -1;
      if (document.activeElement === document.body) e.focus({ preventScroll: true });
      if (top && Math.abs(e.scrollTop - top) > 1 && --tries) frame = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [path]);

  return null;
}
