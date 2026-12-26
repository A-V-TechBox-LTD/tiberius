// A dashboard as the AI writes it, into pages of cards: every device, value and style is checked against this home's, the
// styles are the ones the editor offers, and new cards get their places here, so that they stand in even rows without gaps.
import { z } from "zod";
import { ICONS } from "@/components/dashboards/icons";
import { ALERT_RULES, type AlertRule } from "@/lib/integrations/state";
import { entitiesOf, parseNumber, resolve, titleOf, type DeviceMap, type EntityOption } from "./entities";
import { TYPE_ONLY, inStyle, startCard, stylesOf } from "./styles";
import { buttonSize, commonSize, COLORS, COLS, MAX_CARDS, MAX_PAGES, MAX_ROWS, freePlace, newCard, refKey, restyle, ruleOf, savedRule, sizeOf, startBands, type Card, type ColorKey, type Draft, type EntityRef, type Layout } from "./types";

export const PLAIN = ["heading", "text", "clock", "weather", "map", "floorplan", "list", "graph", "scene"] as const;

const value = z.object({ ref: z.string(), value: z.string().optional() });
const spec = z.object({
  id: z.string().optional(),
  ref: z.string().optional(), value: z.string().optional(), show: z.string().optional(),
  type: z.enum(PLAIN).optional(), text: z.string().max(2000).optional(), values: z.array(value).max(30).optional(), scene: z.number().int().optional(), floorplan: z.number().int().optional(),
  name: z.string().max(100).optional(), icon: z.string().optional(), color: z.string().optional(), alert: z.string().optional(),
  people: z.boolean().optional(),
  hours: z.number().int().min(1).max(168).optional(), min: z.number().optional(), max: z.number().optional(), warn: z.object({ when: z.enum(["low", "high", "never"]), yellow: z.number().optional(), red: z.number().optional() }).optional(), days: z.number().int().min(0).max(7).optional(),
  w: z.number().int().min(1).max(COLS).optional(), h: z.number().int().min(1).max(MAX_ROWS).optional(),
});
type Spec = z.infer<typeof spec>;
const input = z.object({
  name: z.string().trim().min(1).max(100),
  pages: z.array(z.object({ id: z.string().optional(), name: z.string().trim().min(1).max(40), arrange: z.boolean().optional(), cards: z.array(spec).max(MAX_CARDS, `A page holds ${MAX_CARDS} cards`).optional() })).min(1).max(MAX_PAGES),
});

// One of a device's values as the AI names it: a control and a reading may have the same key
export const valueKey = (r: EntityRef) => r.control ? `c:${r.control}` : r.reading ? `r:${r.reading}` : undefined;
const target = (r: EntityRef) => ({ ref: refKey(r), value: valueKey(r) });

const cut = (v: string | undefined) => v?.trim() || undefined;

// ── Places ────────────────────────────────────────────────────────────────────

type Placed = Omit<Card, "x" | "y">;
const isHeading = (c: Pick<Card, "type" | "size">) => c.type === "text" && c.size !== "text";

// Cards under one heading. Widths are parts of the page: alike cards share it evenly (as many in a row as leaves the
// fewest gaps), mixed ones take a half, a quarter or an eighth, which always fit beside one another
function widths(cards: Placed[], sized: Set<string>): Placed[] {
  const free = cards.filter(c => !sized.has(c.id));
  const alike = free.length === cards.length && free.every(c => c.w === free[0].w && c.h === free[0].h);
  return cards.map(c => {
    if (sized.has(c.id)) return c;
    if (!alike) return { ...c, w: c.w > 7 ? 12 : c.w > 3 ? 6 : 3 };
    const n = cards.length;
    const fits = [1, 2, 3, 4, 6, 8].filter(k => COLS / k >= c.w * 0.8 && COLS / k <= c.w * 2);
    const gaps = (k: number) => k * Math.ceil(n / k) - n;
    const best = fits.sort((a, b) => gaps(a) - gaps(b) || Math.abs(COLS / a - c.w) - Math.abs(COLS / b - c.w))[0];
    return best ? { ...c, w: COLS / best } : c;
  });
}

// Cards side by side with nothing on their right share what is left of the row, up to twice their width
function fill(cards: Card[], sized: Set<string>): Card[] {
  const done = [...cards];
  const free = (from: number, c: Card) => !done.some(o => o.id !== c.id && o.x + o.w > from && o.y < c.y + c.h && c.y < o.y + o.h);
  for (const last of cards) {
    if (sized.has(last.id) || last.x + last.w === COLS || !free(last.x + last.w, last)) continue;
    const row = [last];
    for (let c: Card | undefined = last; c;) { const x: number = c.x; c = cards.find(o => o.x + o.w === x && o.y === last.y && o.h === last.h && !sized.has(o.id)); if (c) row.unshift(c); }
    const from = row[0].x, all = COLS - from;
    if (all > 2 * row.reduce((n, c) => n + c.w, 0)) continue;
    const at = (n: number) => from + Math.round(all * n / row.length);
    row.forEach((c, n) => { done[cards.indexOf(c)] = { ...c, x: at(n), w: at(n + 1) - at(n) }; });
  }
  return done;
}

// From this row down, heading by heading
function arrange(cards: Placed[], sized: Set<string>, from: number): Card[] {
  const sections: Placed[][] = [[]];
  for (const c of cards) { if (isHeading(c)) sections.push([]); sections.at(-1)!.push(c); }
  const done: Card[] = [];
  let top = from;
  for (const section of sections) {
    const here: Card[] = [];
    const rest = section.filter(c => { if (!isHeading(c)) return true; here.push({ ...c, x: 0, y: 0, w: COLS }); return false; });
    // The larger first, the smaller beside them
    for (const c of widths(rest, sized).map((c, n) => ({ c, n })).sort((a, b) => b.c.h - a.c.h || a.n - b.n).map(x => x.c)) here.push({ ...c, ...freePlace(here, c.w, c.h) });
    done.push(...fill(here, sized).map(c => ({ ...c, y: c.y + top })));
    top = done.reduce((m, c) => Math.max(m, c.y + c.h), top);
  }
  return done;
}

// ── The cards ─────────────────────────────────────────────────────────────────

export type Built = { ok: true; name: string; layout: Layout; removed: string[] } | { ok: false; errors: string[] };

export function buildDashboard(raw: unknown, now: Layout, devices: DeviceMap, scenes: { id: number; name: string }[], plans: { id: number }[], uid: () => string): Built {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map(i => `${i.path.join(".")}: ${i.message}`) };
  const errors: string[] = [];
  const before = new Map(now.pages.flatMap(p => p.cards.map(c => [c.id, c] as const)));
  const used = new Set<string>();

  const entity = (where: string, ref: string, v?: string): EntityRef | null => {
    const e = devices[ref];
    if (!e) { errors.push(`${where}: no device with ref ${ref}`); return null; }
    const found: EntityOption | undefined = entitiesOf(e).find(o => valueKey(o.ref) === (v || undefined));
    if (!found) { errors.push(`${where}: ${e.device.name} has no value ${v}. Look them up with read_devices`); return null; }
    return found.ref;
  };

  // What a card shows, from what was asked; null when it can't be made
  const draftOf = (where: string, s: Spec): Draft | null => {
    if (s.type) {
      switch (s.type) {
        case "heading": case "text":
          if (!cut(s.text)) { errors.push(`${where}: ${s.type} needs text`); return null; }
          return { type: "text", size: s.type, text: s.text!.trim() };
        case "scene":
          if (!scenes.some(x => x.id === s.scene)) { errors.push(`${where}: no scene ${s.scene}`); return null; }
          return { type: "button", action: "scene", sceneId: s.scene };
        case "list": case "graph": {
          const refs = (s.values ?? []).map(v => entity(where, v.ref, v.value)).filter(r => !!r);
          if (!refs.length) { errors.push(`${where}: ${s.type} needs values`); return null; }
          const words = s.type === "graph" ? refs.find(r => resolve(r, devices).number === null) : undefined;
          if (words) { errors.push(`${where}: ${resolve(words, devices).name} isn't a number, a graph can't draw it`); return null; }
          return { type: s.type === "list" ? "entities" : "history", entities: refs };
        }
        case "floorplan":
          if (s.floorplan !== undefined && !plans.some(x => x.id === s.floorplan)) { errors.push(`${where}: no floorplan ${s.floorplan}`); return null; }
          return { type: "floorplan", planId: s.floorplan ?? plans[0]?.id };
        case "map": return { type: "map", people: s.people };
        default: return { type: s.type };
      }
    }
    if (!s.ref) { errors.push(`${where}: give a ref, a type, or the id of a card that is there`); return null; }
    const ref = entity(where, s.ref, s.value);
    if (!ref) return null;
    if (!s.show) return startCard(ref, devices);
    const styles = stylesOf(ref, devices), style = styles.find(x => x.label.toLowerCase() === s.show!.toLowerCase());
    if (!style) { errors.push(`${where}: ${resolve(ref, devices).name} can't be shown as "${s.show}", only as ${styles.map(x => x.label).join(", ")}`); return null; }
    return style.draft;
  };

  // What any card can have besides; "" takes away what was chosen
  const looks = (where: string, s: Spec, range: Pick<Draft, "type" | "min" | "max">): Partial<Card> => {
    const more: Partial<Card> = {};
    if (s.name !== undefined) more.name = cut(s.name);
    if (s.icon !== undefined) { if (s.icon && !ICONS[s.icon]) errors.push(`${where}: no icon ${s.icon}`); else more.icon = s.icon || undefined; }
    if (s.color !== undefined) { if (s.color && s.color !== "state" && !(s.color in COLORS)) errors.push(`${where}: no color ${s.color}`); else more.color = s.color as ColorKey | "state" | "" || undefined; }
    if (s.alert !== undefined) { if (!ALERT_RULES.some(r => r.value === s.alert)) errors.push(`${where}: alert is one of ${ALERT_RULES.map(r => r.value).join(", ")}`); else more.alert = savedRule(s.alert as AlertRule); }
    for (const k of ["hours", "min", "max", "days"] as const) if (s[k] !== undefined) more[k] = s[k];
    if (s.people !== undefined && range.type === "map") more.people = s.people;
    if (s.warn) {
      const start = startBands(s.warn.when === "low", s.min ?? range.min ?? 0, s.max ?? range.max ?? 100);
      more.bands = s.warn.when === "never" ? undefined : { ...start, yellow: s.warn.yellow ?? start.yellow, red: s.warn.red ?? start.red };
    }
    return more;
  };

  // A change to a card that is there needs only what changes: the rest is what the card is now
  const completed = (s: Spec, was: Card): Spec => {
    if (s.ref || s.type) return s;
    if (s.values && was.type === "entities") return { ...s, type: "list" };
    if (s.values && was.type === "history") return { ...s, type: "graph" };
    if (s.scene !== undefined && was.action === "scene") return { ...s, type: "scene" };
    if (s.floorplan !== undefined && was.type === "floorplan") return { ...s, type: "floorplan" };
    if (was.entity && (s.show || s.value !== undefined)) return { ...s, ref: refKey(was.entity), value: s.value ?? valueKey(was.entity) };
    return s;
  };

  const pageIds = new Set<string>();
  const pages = parsed.data.pages.map((p, pn) => {
    const old = p.id ? now.pages.find(x => x.id === p.id) : undefined;
    if (p.id && !old) errors.push(`pages[${pn}]: no page with id ${p.id}; leave id out for a new page`);
    if (old && pageIds.has(old.id)) errors.push(`pages[${pn}]: page ${p.id} is there twice`);
    const id = old?.id ?? uid();
    const look = old ? buttonSize(old) : commonSize(now.pages) ?? {};   // its button keeps its size; a new one is as the others
    pageIds.add(id);
    if (!p.cards) {
      if (!old) errors.push(`pages[${pn}]: a new page needs cards`);
      for (const c of old?.cards ?? []) { if (used.has(c.id)) errors.push(`pages[${pn}]: card ${c.id} was moved to another page, so list this page's cards`); used.add(c.id); }
      return { ...look, id, name: p.name, cards: old?.cards ?? [] };
    }
    const own = new Set(old?.cards.map(c => c.id)), sized = new Set<string>();
    const stay: Card[] = [], fresh: Placed[] = [], order: Placed[] = [];
    p.cards.forEach((s, n) => {
      const where = `pages[${pn}].cards[${n}]`, was = s.id ? before.get(s.id) : undefined;
      if (s.id && !was) { errors.push(`${where}: no card with id ${s.id}; leave id out for a new card`); return; }
      if (was && used.has(was.id)) { errors.push(`${where}: card ${s.id} is there twice`); return; }
      if (was) used.add(was.id);
      let card: Card;
      if (was) {
        const again = completed(s, was);
        const words = s.text !== undefined && !s.type && was.type === "text" ? { text: s.text } : {};
        if (!again.ref && !again.type && (s.values || s.scene !== undefined || s.floorplan !== undefined || s.value !== undefined || s.show)) { errors.push(`${where}: card ${s.id} can't take that; give its new type or ref`); return; }
        const draft = again.ref || again.type ? draftOf(where, again) : {};
        if (!draft) return;
        card = restyle(was, { ...("type" in draft ? { ...TYPE_ONLY, entity: undefined, entities: undefined, sceneId: undefined } : {}), ...draft, ...words, ...looks(where, s, "type" in draft ? draft as Draft : was) });
      } else {
        const draft = draftOf(where, s);
        if (!draft) return;
        card = newCard({ ...draft, ...looks(where, s, draft) }, uid(), []);
      }
      if (s.w || s.h) { card = { ...card, w: s.w ?? card.w, h: s.h ?? card.h }; card.x = Math.min(card.x, COLS - card.w); sized.add(card.id); }
      order.push(card);
      if (was && own.has(was.id)) stay.push(card); else fresh.push(card);
    });
    if (p.arrange || !stay.length) return { ...look, id, name: p.name, cards: arrange(order.map(c => sized.has(c.id) || isHeading(c) ? c : { ...c, ...sizeOf(c) }), sized, 0) };
    // The person's own arrangement stays; what grew into another card moves to a free place, and so do the new ones
    const cards: Card[] = [];
    for (const c of stay) {
      const hit = cards.some(o => c.x < o.x + o.w && o.x < c.x + c.w && c.y < o.y + o.h && o.y < c.y + c.h);
      cards.push(hit ? { ...c, ...freePlace([...cards, ...stay], c.w, c.h) } : c);
    }
    if (fresh.length > 3 || fresh.some(isHeading)) cards.push(...arrange(fresh, sized, cards.reduce((m, c) => Math.max(m, c.y + c.h), 0)));
    else for (const c of fresh) cards.push({ ...c, ...freePlace(cards, c.w, c.h) });
    return { ...look, id, name: p.name, cards };
  });
  if (errors.length) return { ok: false, errors };
  return { ok: true, name: parsed.data.name, layout: { ...now, pages }, removed: [...before.values()].filter(c => !used.has(c.id)).map(c => titleOf(c, devices)) };
}

// ── As the AI reads it ────────────────────────────────────────────────────────


export const describe = (name: string, l: Layout, devices: DeviceMap) => ({
  name,
  pages: l.pages.map(p => ({
    id: p.id, name: p.name,
    cards: [...p.cards].sort((a, b) => a.y - b.y || a.x - b.x).map(c => ({
      id: c.id,
      ...(c.entity ? { ...target(c.entity), device: resolve(c.entity, devices).name, show: stylesOf(c.entity, devices).find(s => inStyle(c, s))?.label ?? c.type }
        : { type: c.type === "text" ? c.size ?? "heading" : c.type === "entities" ? "list" : c.type === "history" ? "graph" : c.type === "button" ? "scene" : c.type }),
      ...(c.entities ? { values: c.entities.map(target) } : {}),
      text: c.text, scene: c.sceneId, floorplan: c.planId, name: c.name || undefined, icon: c.icon || undefined, color: c.color || undefined, alert: ruleOf(c), hours: c.hours, days: c.days, people: c.people,
      min: c.min, max: c.max, warn: c.bands && { when: c.bands.low ? "low" : "high", yellow: c.bands.yellow, red: c.bands.red }, x: c.x, y: c.y, w: c.w, h: c.h,
    })),
  })),
});

// A device's values and the ways each can be shown
export function describeDevice(ref: string, devices: DeviceMap) {
  const e = devices[ref];
  if (!e) return { ref, error: "no such device" };
  const own = { integrationId: e.integration.id, deviceId: e.device.id };
  const about = new Set(e.device.readings.filter(r => r.group === "diagnostic").map(r => r.key));
  return {
    ref, name: e.device.name, online: e.device.online, now: resolve(own, devices).state, show: stylesOf(own, devices).map(s => s.label),
    values: entitiesOf(e).filter(o => o.kind !== "device").map(o => {
      const r = resolve(o.ref, devices);
      return { value: valueKey(o.ref), label: o.label, now: o.kind === "button" ? undefined : r.state, number: o.numeric || undefined, about_the_device: (o.ref.reading && about.has(o.ref.reading)) || undefined, show: stylesOf(o.ref, devices).map(s => s.label) };
    }),
  };
}

// What a device measures, for the list of devices: names only, nothing that changes by itself
export const measures = (ref: string, devices: DeviceMap) =>
  devices[ref].device.readings.filter(r => r.group !== "diagnostic").slice(0, 8).map(r => `${r.label} ${valueKey({ ...own(ref), reading: r.key })}${parseNumber(r.value).number !== null ? " #" : ""}`);
const own = (ref: string) => ({ integrationId: Number(ref.slice(0, ref.indexOf(":"))), deviceId: ref.slice(ref.indexOf(":") + 1) });
