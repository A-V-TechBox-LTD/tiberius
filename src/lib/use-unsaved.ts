"use client";

import { useEffect } from "react";

let unsaved = false;
let agreed = 0;   // when leaving was agreed to: the Back that follows doesn't ask again

export function leaveAnyway() {
  const yes = confirm("Leave without saving your changes?");
  if (yes) agreed = Date.now();
  return yes;
}
// For a page opened from code (the command palette): asks only when something is unsaved
export const mayLeave = () => !unsaved || leaveAnyway();

type WithNavigation = Window & { navigation?: { currentEntry?: { index: number } | null } };
const place = () => (window as WithNavigation).navigation?.currentEntry?.index;

// An editor with unsaved changes: closing the tab asks first, and so does every link to another page (the sidebar, the
// phone's back link) and the browser's Back and Forward. On phones the swipes that would leave the page or read it again wait until it is saved.
export function useUnsaved(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    unsaved = true;
    const here = place();
    let returning = false;
    // The address has changed already when the browser tells it. To stay, the browser is sent back to this page's entry,
    // and the app's router hears of neither step
    const step = (e: PopStateEvent) => {
      if (returning) { returning = false; e.stopImmediatePropagation(); return; }
      if (Date.now() - agreed < 2000 || leaveAnyway()) return;
      e.stopImmediatePropagation();
      returning = true;
      const now = place();
      history.go(here !== undefined && now !== undefined && now !== here ? here - now : 1);
    };
    const unload = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    // On the window, so before the page's own handlers see the click
    const click = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href]");
      if (!a || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.hasAttribute("download") || (a.target && a.target !== "_self")) return;
      if (a.origin !== location.origin || a.pathname === location.pathname) return;
      if (!leaveAnyway()) { e.preventDefault(); e.stopImmediatePropagation(); }
    };
    // The phone's bars listen on the document
    const main = document.querySelector("main");
    const touch = (e: Event) => e.stopPropagation();
    addEventListener("beforeunload", unload);
    addEventListener("click", click, true);
    addEventListener("popstate", step, true);
    main?.addEventListener("touchstart", touch, { passive: true });
    return () => {
      unsaved = false;
      removeEventListener("popstate", step, true);
      removeEventListener("beforeunload", unload);
      removeEventListener("click", click, true);
      main?.removeEventListener("touchstart", touch);
    };
  }, [dirty]);
}
