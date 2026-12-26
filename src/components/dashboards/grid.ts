"use client";

import { useEffect, useSyncExternalStore } from "react";
import { COLS, type Card } from "@/lib/dashboards/types";

// Sizes from the screen, not fixed pixels: the gap is half a rem
export function useRem() {
  return useSyncExternalStore(() => () => {}, () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16, () => 16);
}

// While something is held: where the pointer goes, wherever it is on the page (what is held may change places meanwhile)
export function useHeld(held: boolean, onMove: (e: PointerEvent) => void, onRelease: () => void, onCancel = onRelease) {
  useEffect(() => {
    if (!held) return;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onRelease);
    window.addEventListener("pointercancel", onCancel);
    return () => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onRelease); window.removeEventListener("pointercancel", onCancel); };
  });
}

// A column and a row with their gaps: a row is 70 % of a column, so small cards can be shaped freely
export function gridMetrics(width: number, rem: number) {
  const gap = rem * 0.5;
  const column = (width + gap) / COLS;
  return { gap, column, row: Math.max(column * 0.7, rem) };
}

export const rowsOf = (cards: Card[]) => cards.reduce((m, c) => Math.max(m, c.y + c.h), 0);
// Reading order on a phone: top to bottom, then left to right
export const readingOrder = (cards: Card[]) => [...cards].sort((a, b) => a.y - b.y || a.x - b.x);
// The width (rem) every page is drawn at, in the editor and on the wall screens alike, then enlarged or reduced as a whole to
// the room there is: what is on a card depends on its size, so drawn at each window's own size they would differ
export const DRAWN = 100;
// Below this width (rem) a wall screen shows the phone layout
export const PHONE = 40;
// What stands under the name on a tile: a slider, buttons, a graph
const partsUnder = (c: Card) => c.type === "tile" ? c.parts?.filter(p => p !== "toggle").length ?? 0 : 0;
// On a phone small cards share a line: columns taken, of 4. A device card and the floorplan have a line of its own, as tall as its content; a
// slider or buttons need half a line
export const phoneSpan = (c: Card) => c.type === "device" || c.type === "floorplan" ? 4 : c.w <= COLS / 8 && !partsUnder(c) ? 1 : c.w <= COLS / 4 ? 2 : 4;
// How tall a card is on a phone (rem): as in the editor, but never too low for what is on it
export const phoneHeight = (c: Card) => c.type === "device" || c.type === "floorplan" ? undefined : Math.max(c.h * 1.75, c.type === "text" && c.size !== "text" ? 2 : 3 + partsUnder(c) * 1.75);
// The page buttons over a page of the app: always at the bottom of its panel (on a phone over the tab bar), however long it is
export const floatingBar = "sticky bottom-0 py-3 max-md:bottom-[calc(max(0.75rem,env(safe-area-inset-bottom)-0.5rem)+4.875rem)]";
