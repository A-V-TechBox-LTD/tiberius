"use client";

import { useEffect, useRef } from "react";

// A picture opened large over the page: its box moves to the browser's top layer (popover), so what it shows is never
// loaded again. The page behind doesn't scroll, Esc closes, Tab stays among the view's own buttons; key answers true
// for a key it used, wheel gets the wheel instead of the page. The answer is the box's ref
export function useLargeView(open: boolean, on: { close: () => void; key?: (e: KeyboardEvent) => boolean; wheel?: (e: WheelEvent) => void }) {
  const box = useRef<HTMLDivElement>(null), latest = useRef(on);
  useEffect(() => { latest.current = on; });
  useEffect(() => {
    const el = box.current;
    if (!open || !el) return;
    const before = document.activeElement as HTMLElement | null;
    el.popover = "manual";
    el.showPopover();
    el.focus();
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    // Not React's onWheel: that one can't stop the browser from zooming the page
    const wheel = (e: WheelEvent) => { e.preventDefault(); latest.current.wheel?.(e); };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") latest.current.close();
      else if (e.key === "Tab") {
        const buttons = [...el.querySelectorAll<HTMLElement>("button:not(:disabled)")];
        buttons[(buttons.indexOf(document.activeElement as HTMLElement) + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
      } else if (!latest.current.key?.(e)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    el.addEventListener("wheel", wheel, { passive: false });
    document.addEventListener("keydown", key, true);
    return () => {
      el.removeEventListener("wheel", wheel);
      document.removeEventListener("keydown", key, true);
      document.documentElement.style.overflow = overflow;
      el.hidePopover();
      el.popover = null;
      before?.focus();
    };
  }, [open]);
  return box;
}

// How the box, its window and the window's buttons look while it is open
export const LARGE = {
  box: "fixed inset-0 z-50 m-0 flex h-dvh max-h-none w-screen max-w-none animate-overlay-in items-center justify-center overflow-hidden border-0 bg-black/45 p-0 outline-none backdrop-blur-[2px]",
  window: "flex flex-col overflow-hidden rounded-xl border border-edge bg-background text-foreground shadow-2xl",
  header: "flex shrink-0 items-center gap-1 py-1.5 pl-4 pr-2",
  tool: "flex h-8 min-w-8 items-center justify-center rounded-md px-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:pointer-events-none disabled:opacity-40 max-md:h-10 max-md:min-w-10",
};
