"use client";

import { useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/utils";

// Cards arranged so that the page scrolls as little as possible and no part of it stays empty: every card is measured
// at the widths it could have, and the arrangement that fits the screen best is taken. One column (a phone): simply one
// under the other. A card keeps its place while its content changes; the cards under it only move up or down.
export interface PackCard {
  key: string;
  node: React.ReactNode;
  wide?: number;    // it may take up to this many columns (rows of tiles, a picture)
  hero?: boolean;   // the larger the better, as long as everything fits (a camera's picture)
}

const NARROWEST = 18, WIDEST = 30;   // rem, a column
const MANY = 3000;        // more choices than this are not all tried
const SETTLED = 40;       // px saved that are worth moving cards already on the screen
interface Placed { card: number; at: number; span: number; top: number }
interface Plan { columns: number; placed: Placed[]; over: number }

const width = (all: number, gap: number, columns: number, span: number) => (all - gap * (columns - 1)) / columns * span + gap * (span - 1);

// Each card where it begins highest, the leftmost of those
function place(order: number[], spans: number[], columns: number, height: (card: number, span: number) => number, gap: number) {
  const ends = Array<number>(columns).fill(0), placed: Placed[] = [];
  for (const card of order) {
    const span = spans[card];
    let at = 0, top = Infinity;
    for (let c = 0; c + span <= columns; c++) {
      const y = Math.max(...ends.slice(c, c + span));
      if (y < top - 1) { top = y; at = c; }
    }
    placed.push({ card, at, span, top });
    ends.fill(top + height(card, span) + gap, at, at + span);
  }
  return { placed, tall: Math.max(...ends) - gap };
}

// Every choice of widths for the cards that may be wide; where there are too many, one card at a time gets wider for as
// long as it helps
function* choices(most: number[]): Generator<number[]> {
  const spans = most.map(() => 1);
  for (;;) {
    yield [...spans];
    let n = 0;
    while (n < most.length && spans[n] === most[n]) spans[n++] = 1;
    if (n === most.length) return;
    spans[n]++;
  }
}

// steady: many cards of one kind (rooms, devices). They keep their order and their size: a wider screen has more columns
export function Pack({ cards, steady = false, className }: { cards: PackCard[]; steady?: boolean; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const shape = cards.map(c => `${c.key}:${c.wide ?? 1}:${c.hero ? 1 : 0}`).join("|");

  useLayoutEffect(() => {
    const root = box.current!, els = [...root.children] as HTMLElement[];
    const what = shape ? shape.split("|").map(s => { const [wide, hero] = s.split(":").slice(-2); return { wide: Number(wide), hero: hero === "1" }; }) : [];
    if (!els.length) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize), gap = parseFloat(getComputedStyle(root).rowGap) || rem;
    const page = root.closest<HTMLElement>(".ui-page") ?? document.documentElement;
    let plan: Plan | null = null, all = 0, touched = false;

    // What fits on the screen from here down
    const room = () => page.clientHeight - (root.getBoundingClientRect().top - page.getBoundingClientRect().top + page.scrollTop) - parseFloat(getComputedStyle(page).paddingBottom);

    function best(): Plan {
      const most = Math.max(1, Math.floor((all + gap) / (NARROWEST * rem + gap))), space = room();
      const known = new Map<string, number>();
      const at = (columns: number) => (card: number, span: number) => {
        const w = width(all, gap, columns, span), key = `${card} ${Math.round(w)}`;
        let h = known.get(key);
        if (h === undefined) { els[card].style.width = `${w}px`; known.set(key, h = els[card].offsetHeight); }
        return h;
      };
      let found: Plan | null = null, score: number[] = [];
      for (let columns = steady ? most : Math.min(most, Math.ceil((all + gap) / (WIDEST * rem + gap))); columns <= most; columns++) {
        const height = at(columns), limits = what.map(c => Math.min(c.wide, columns));
        // Better than the best so far: it is taken
        const attempt = (spans: number[]) => {
          let better = false;
          const given = els.map((_, n) => n), rest = given.slice(1), size = (n: number) => height(n, spans[n]);
          // The first card stays first: it is what the page is about
          for (const [n, order] of (steady ? [given] : [given, [0, ...rest.toSorted((a, b) => size(b) - size(a))], [0, ...rest.toSorted((a, b) => spans[b] - spans[a] || size(b) - size(a))]]).entries()) {
            const { placed, tall } = place(order, spans, columns, height, gap);
            const over = Math.max(0, tall - space);
            const hero = what.reduce((sum, c, k) => sum + (c.hero ? width(all, gap, columns, spans[k]) : 0), 0);
            // How far down (and, a little, how far right) things begin, the first cards (what is used most) counting most
            const down = placed.reduce((sum, p) => sum + (p.top + p.at * width(all, gap, columns, 1) / 5) * (els.length - p.card), 0) / (els.length * (els.length + 1) / 2);
            // It fits (or nearly as well as anything); then a large picture; then what matters high up; then as few wide
            // cards and columns, as near the given order, as possible
            const extra = spans.reduce((a, b) => a + b, 0) - spans.length;
            const s = steady ? [Math.round(over / 8), Math.round(tall / 24), extra] : [Math.ceil(over / 48), -Math.round(hero / 40), Math.round(down / 16), extra, columns, n, tall];
            const d = score.length ? s.findIndex((v, k) => v !== score[k]) : 0;
            if (!found || (d >= 0 && s[d] < score[d])) { found = { columns, placed, over }; score = s; better = true; }
          }
          return better;
        };
        if (limits.reduce((a, b) => a * b, 1) <= MANY) for (const spans of choices(limits)) attempt(spans);
        else {
          let now = limits.map(() => 1), more = true;
          attempt(now);
          while (more) {
            more = false;
            for (const k of limits.keys()) {
              if (now[k] === limits[k]) continue;
              const next = now.with(k, now[k] + 1);
              if (attempt(next)) { now = next; more = true; }
            }
          }
        }
      }
      return found!;
    }

    function show(p: Plan) {
      const w = width(all, gap, p.columns, 1);
      for (const { card, span } of p.placed) els[card].style.width = `${width(all, gap, p.columns, span)}px`;
      const ends = Array<number>(p.columns).fill(0);
      for (const { card, at, span } of p.placed) {
        const top = Math.max(...ends.slice(at, at + span)), s = els[card].style;
        s.position = "absolute"; s.left = `${at * (w + gap)}px`; s.top = `${top}px`;
        ends.fill(top + els[card].offsetHeight + gap, at, at + span);
      }
      const tall = Math.max(...ends) - gap;
      root.style.height = `${tall}px`;
      p.over = Math.max(0, tall - room());
    }

    function clear() {
      for (const el of els) for (const k of ["position", "left", "top", "width"] as const) el.style[k] = "";
      root.style.height = "";
    }

    function arrange(again: boolean) {
      const now = root.clientWidth;
      if (!now) return;
      const same = plan && Math.abs(now - all) < 1;
      all = now;
      if (all < 2 * NARROWEST * rem + gap) { clear(); plan = null; return; }
      if (!same || again) { plan = best(); show(plan); return; }
      show(plan!);
      // Something grew before anyone used the page (a picture came): once more, if that is worth moving cards
      if (plan!.over && !touched) { const other = best(); if (other.over + SETTLED < plan!.over) plan = other; show(plan!); }
    }

    arrange(true);
    const sizes = new Map<Element, number>();
    const watch = new ResizeObserver(list => {
      let changed = false;
      for (const { target } of list) {
        const size = target === root ? root.clientWidth : (target as HTMLElement).offsetHeight;
        if (sizes.get(target) !== size) { sizes.set(target, size); changed = true; }
      }
      if (changed) arrange(false);
    });
    for (const el of [root, ...els]) { sizes.set(el, el === root ? root.clientWidth : el.offsetHeight); watch.observe(el); }
    const resized = () => arrange(true), used = () => { touched = true; };
    window.addEventListener("resize", resized);
    root.addEventListener("pointerdown", used);
    root.addEventListener("keydown", used);
    return () => { watch.disconnect(); window.removeEventListener("resize", resized); root.removeEventListener("pointerdown", used); root.removeEventListener("keydown", used); clear(); };
  }, [shape, steady]);

  return (
    <div ref={box} className={cn("relative flex flex-col gap-4", className)}>
      {cards.map(c => <div key={c.key} className="min-w-0">{c.node}</div>)}
    </div>
  );
}
