// The AI answers for the dashboard as it was when it was asked. What the person changed meanwhile stays: each page and
// card is the AI's where the AI changed it, else the person's. Undo takes back only the AI's part in the same way.
import { buttonSize, freePlace, type Card, type Layout, type Page } from "./types";

export interface Named { name: string; layout: Layout }

// Whatever the order of their fields: the server writes them in another one than the editor
const plain = (v: unknown) => JSON.stringify(v, (_, x: unknown) => x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)) : x);
const same = (a: unknown, b: unknown) => a === b || plain(a) === plain(b);
const hit = (a: Card, b: Card) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function mergeCards(base: Card[], mine: Card[], theirs: Card[]): Card[] {
  const was = new Map(base.map(c => [c.id, c])), now = new Map(mine.map(c => [c.id, c]));
  const kept = theirs.flatMap(c => {
    const old = was.get(c.id);
    if (!old || !same(old, c)) return [c];
    return now.has(c.id) ? [now.get(c.id)!] : [];   // removed by the person
  });
  const there = new Set(theirs.map(c => c.id));
  const added = mine.filter(c => !was.has(c.id) && !there.has(c.id));
  // Two changes may want the same place: the later card moves to a free one
  const done: Card[] = [];
  const all = [...kept, ...added];
  for (const c of all) done.push(done.some(o => hit(c, o)) ? { ...c, ...freePlace([...done, ...all.slice(done.length + 1)], c.w, c.h) } : c);
  return done;
}

function mergePage(base: Page | undefined, mine: Page | undefined, theirs: Page): Page | null {
  if (!base) return theirs;
  if (!mine) return same(base, theirs) ? null : theirs;
  return {
    ...theirs, name: base.name === theirs.name ? mine.name : theirs.name, ...(same(buttonSize(base), buttonSize(theirs)) ? buttonSize(mine) : {}),
    cards: same(base.cards, theirs.cards) ? mine.cards : same(base.cards, mine.cards) ? theirs.cards : mergeCards(base.cards, mine.cards, theirs.cards),
  };
}

export function merge(base: Named, mine: Named, theirs: Named): Named {
  const page = (d: Named, id: string) => d.layout.pages.find(p => p.id === id);
  const order = (d: Named) => d.layout.pages.map(p => p.id);
  let pages = theirs.layout.pages.flatMap(p => mergePage(page(base, p.id), page(mine, p.id), p) ?? []);
  pages.push(...mine.layout.pages.filter(p => !page(base, p.id) && !page(theirs, p.id)));
  // The pages' order is the person's when the AI didn't change it
  if (same(order(base), order(theirs))) { const at = order(mine), n = (id: string) => at.includes(id) ? at.indexOf(id) : at.length; pages = pages.sort((a, b) => n(a.id) - n(b.id)); }
  return {
    name: base.name === theirs.name ? mine.name : theirs.name,
    layout: { ...theirs.layout, bar: base.layout.bar === theirs.layout.bar ? mine.layout.bar : theirs.layout.bar, pages: pages.length ? pages : theirs.layout.pages },
  };
}
