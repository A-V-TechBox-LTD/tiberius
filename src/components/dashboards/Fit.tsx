"use client";

import { useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/utils";

// Measures again when a watched box changes size, and once the web font has replaced the first one
function watch(fit: () => void, ...boxes: Element[]) {
  let live = true, sizes = "";
  // The observer also reports once at the start, and after fitting itself moved something: only a new size counts
  const now = () => boxes.map(b => { const r = b.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}`; }).join();
  const run = () => { fit(); sizes = now(); };
  run();
  if (document.fonts.status !== "loaded") document.fonts.ready.then(() => { if (live) run(); });
  const seen = new ResizeObserver(() => { if (now() !== sizes) run(); });
  for (const b of boxes) seen.observe(b);
  return () => { live = false; seen.disconnect(); };
}

// Exact width: scrollWidth is rounded, and hides text cut by a fraction of a pixel
const textWidth = (el: Element) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect().width; };
const tooWide = (el: HTMLElement) => el.scrollWidth > el.clientWidth || textWidth(el) > el.getBoundingClientRect().width + 0.01;

// The largest size that fits, from one down to another in steps of 5 %, found by halving: every try makes the browser
// lay out again, so there may be only a few. Whether something fits even at the smallest.
function largest(from: number, to: number, set: (size: number) => void, cut: () => boolean): boolean {
  set(from);
  if (!cut()) return true;
  const last = Math.max(0, Math.ceil(Math.log(to / from) / Math.log(0.95))), size = (k: number) => Math.max(from * 0.95 ** k, to);
  let low = 0, high = last;   // low is cut; high is the answer unless something larger fits
  while (high - low > 1) {
    const k = (low + high) >> 1;
    set(size(k));
    if (cut()) low = k; else high = k;
  }
  set(size(high));
  return !cut();
}

const READABLE = 11, SMALLEST = 9;   // px: one line down to the first, then more lines down to the second

// Text on a dashboard card, whose size the user sets: it shrinks to fit its line, and takes two lines (three at the
// smallest size) when one would be too small to read.
export function Fit({ children, className }: { children: React.ReactNode; className?: string }) {
  const outer = useRef<HTMLSpanElement>(null), inner = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const box = outer.current, text = inner.current;
    if (!box || !text) return;
    return watch(() => {
      text.style.fontSize = "";
      delete text.dataset.lines;
      const full = parseFloat(getComputedStyle(text).fontSize);
      const cut = () => tooWide(text) || (!!text.dataset.lines && text.scrollHeight > text.clientHeight + 1);
      const shrink = (from: number, to: number) => largest(from, to, size => { text.style.fontSize = `${size / full}em`; }, cut);
      // On an enlarged card (Scaled) a smaller size is as readable
      const readable = READABLE / Math.max(1, (text as { currentCSSZoom?: number }).currentCSSZoom ?? 1);
      if (!text.clientWidth || shrink(full, Math.min(readable, full))) return;
      // Two lines together no taller than the one line was, unless that is too small to read
      text.dataset.lines = "2";
      if (!shrink(Math.min(full, Math.max(full * 0.55, readable)), Math.min(SMALLEST, full))) text.dataset.lines = "3";
    }, box, box.parentElement ?? box);
  }, [children]);
  return (
    <span ref={outer} className={cn("block min-w-0 max-w-full", className)}>
      <span ref={inner} className="block truncate data-lines:whitespace-normal data-lines:leading-tight data-lines:wrap-break-word data-[lines=2]:line-clamp-2 data-[lines=3]:line-clamp-3">{children}</span>
    </span>
  );
}

// The rows of a list card, all in one text size: smaller until every row fits the card's height and no word is wider
// than its place; at the smallest size a longer list scrolls and a long word breaks. Texts that may wrap carry `data-text`.
export function FitList({ children, className, fontSize }: { children: React.ReactNode; className?: string; fontSize: string }) {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = list.current;
    if (!box?.parentElement) return;
    return watch(() => {
      box.style.fontSize = fontSize;
      delete box.dataset.tight;
      const texts = [...box.querySelectorAll<HTMLElement>("[data-text]")];
      const over = () => box.scrollHeight > box.clientHeight + 1 || texts.some(t => t.scrollWidth > t.clientWidth);
      if (!over()) return;
      const full = parseFloat(getComputedStyle(box).fontSize);
      if (!largest(full, Math.min(SMALLEST, full), size => { box.style.fontSize = `${size}px`; }, over)) box.dataset.tight = "";
    }, box.parentElement);
  }, [children, fontSize]);
  return <div ref={list} className={cn("data-tight:wrap-break-word", className)}>{children}</div>;
}

// Buttons side by side, their words (`data-text`) in one size: smaller until every one fits its button, and without the
// words (data-tight: only the icons) when that would be too small to read
export function FitRow({ children, className }: { children: React.ReactNode; className?: string }) {
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = row.current;
    if (!box) return;
    return watch(() => {
      box.style.removeProperty("--fit");
      delete box.dataset.tight;
      const words = [...box.querySelectorAll<HTMLElement>("[data-text]")];
      if (!words.length || !box.clientWidth) return;
      const full = parseFloat(getComputedStyle(words[0]).fontSize);
      if (!largest(full, Math.min(READABLE, full), size => box.style.setProperty("--fit", `${size}px`), () => words.some(tooWide))) box.dataset.tight = "";
    }, box);
  }, [children]);
  return <div ref={row} className={cn("group/fit", className)}>{children}</div>;
}

const NATURAL = 19.5, LARGEST = 1.5, HALF = 1.25;   // rem: the width a device card is made for, and how much a big card enlarges it

// A device card (made for a page, in fixed sizes) on a dashboard card of any size: enlarged or reduced as a whole until
// everything on it fits the width and the height. Nothing here hides what passes its edges: the card does that itself, along its
// round corners, and a box around it would cut its shadow square. half: a card with one button, which in half the width is as large as one
// with two beside it
export function Scaled({ children, half }: { children: React.ReactNode; half?: boolean }) {
  const outer = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = outer.current, scaled = inner.current;
    if (!box || !scaled) return;
    return watch(() => {
      const card = scaled.firstElementChild as HTMLElement | null, content = card?.lastElementChild as HTMLElement | null | undefined;
      if (!card || !content || !box.clientWidth) return;
      const wide = box.clientWidth / (NATURAL * parseFloat(getComputedStyle(document.documentElement).fontSize));
      const zoom = Math.min(LARGEST, half ? Math.max(wide, Math.min(wide * 2, HALF)) : wide);
      largest(zoom, Math.min(0.3, zoom), z => { scaled.style.zoom = String(z); }, () => content.offsetHeight > card.clientHeight);
      // Its corners stay those of the cards beside it (as round as its padding allows), however much its content is reduced
      card.style.borderRadius = `min(var(--radius-xl) / ${scaled.style.zoom}, 3rem)`;
    }, box);
  }, [children, half]);
  return <div ref={outer} className="h-full"><div ref={inner} className="h-full">{children}</div></div>;
}
