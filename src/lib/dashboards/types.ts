// Shared by the server and the pages (no Node imports): a dashboard's pages and cards, as saved in
// webapp_dashboards.layout. Cards follow Home Assistant's: each shows one entity (a device's control or reading) or
// several, with a name, icon and colour of its own when wanted.
import { z } from "zod";
import type { Floorplan, SavedPlan } from "@/lib/floorplan/types";
import { ALERT_RULES, type AlertRule } from "@/lib/integrations/state";

export const PEOPLE = 0;
// A person on a map
export interface OnMap { id: number; name: string; latitude: number; longitude: number }

// An entity: a whole device (no control or reading), one of its controls (by key) or one of its readings (by key)
export const entityRef = z.object({
  integrationId: z.number().int().nonnegative(),   // PEOPLE: a person, by their user id
  deviceId: z.string().min(1).max(100),
  control: z.string().min(1).max(60).optional(),
  reading: z.string().min(1).max(60).optional(),
});
export type EntityRef = z.infer<typeof entityRef>;
export const refKey = (r: EntityRef) => `${r.integrationId}:${r.deviceId}`;
export const entityKey = (r: EntityRef) => `${refKey(r)}${r.control ? `:c:${r.control}` : r.reading ? `:r:${r.reading}` : ""}`;

export const CARD_TYPES = [
  "tile", "device", "button", "entities", "sensor", "history", "gauge", "thermostat", "camera", "vacuum", "media", "picture", "floorplan", "map", "weather", "clock", "text",
] as const;
export type CardType = (typeof CARD_TYPES)[number];

// What a tile can have on it, together and in any order (the switch always stands beside the name)
export const PARTS = ["toggle", "slider", "buttons", "presets", "graph"] as const;
export type Part = (typeof PARTS)[number];

// Home Assistant's named colours; "state": from the entity's state (on, open, alert…); "": the default
export const COLORS = {
  primary: "var(--color-primary)", red: "oklch(0.63 0.22 25)", pink: "oklch(0.66 0.2 0)", purple: "oklch(0.58 0.2 305)",
  indigo: "oklch(0.55 0.18 275)", blue: "oklch(0.62 0.17 250)", cyan: "oklch(0.72 0.12 210)", teal: "oklch(0.65 0.11 185)",
  green: "oklch(0.66 0.16 150)", lime: "oklch(0.8 0.18 125)", yellow: "oklch(0.86 0.17 95)", amber: "oklch(0.8 0.16 75)",
  orange: "oklch(0.72 0.18 55)", brown: "oklch(0.5 0.08 50)", grey: "oklch(0.6 0.01 260)",
} as const;
export type ColorKey = keyof typeof COLORS;

// The grid is fine, so a card can be anything from a small icon to the whole page
export const COLS = 24;
export const MAX_ROWS = 64;
export const MAX_CARDS = 60;   // on a page
export const MAX_PAGES = 20;
export const MAX_BADGES = 40;   // devices on a picture

const alertRule = z.enum(["silent", ...ALERT_RULES.map(r => r.value)]);
const text = (max: number) => z.string().max(max);

// A tile saved when it had one control has it as its only part
const withParts = (v: unknown) => {
  const old = v as { feature?: string; parts?: unknown } | null;
  return old && typeof old === "object" && old.feature && !old.parts ? { ...old, parts: old.feature === "none" ? [] : [old.feature] } : v;
};

export const card = z.preprocess(withParts, z.object({
  id: z.string().min(1).max(40),
  type: z.enum(CARD_TYPES),
  x: z.number().int().min(0).max(COLS - 1), y: z.number().int().min(0).max(800),
  w: z.number().int().min(1).max(COLS), h: z.number().int().min(1).max(MAX_ROWS),
  name: text(100).optional(),                              // shown instead of the entity's own name
  icon: text(40).optional(),                               // an icon key (ICONS); empty: by what it is
  color: z.union([z.enum(Object.keys(COLORS) as [ColorKey, ...ColorKey[]]), z.literal("state"), z.literal("")]).optional(),
  align: z.enum(["left", "center"]).optional(),            // where its content sits (alignOf when not chosen)
  alert: alertRule,                                        // when the card counts on its page's button
  entity: entityRef.optional(),
  entities: z.array(entityRef).max(30).optional(),        // entities, history
  parts: z.array(z.enum(PARTS)).max(PARTS.length).optional(),   // tile: what is on it, in order
  look: z.enum(["window", "value"]).optional(),            // tile: a window with its blind, or its value large
  graphOf: entityRef.optional(),                            // tile: the value its graph draws
  action: z.enum(["toggle", "press", "scene", "none"]).optional(),       // button
  sceneId: z.number().int().positive().optional(),
  graph: z.boolean().optional(),                            // sensor
  volume: z.boolean().optional(),                           // media: its volume (shown when it fits)
  people: z.boolean().optional(),                           // map: where people are
  hours: z.number().int().min(1).max(168).optional(),      // sensor, history
  min: z.number().finite().optional(), max: z.number().finite().optional(),   // gauge
  bands: z.object({ low: z.boolean().optional(), yellow: z.number().finite(), red: z.number().finite() }).optional(),   // gauge: low: warns under its numbers (a battery), else from them up
  current: entityRef.optional(),                            // thermostat: the measured temperature (entity: the target)
  show: z.enum(["time", "date", "both"]).optional(),       // clock
  seconds: z.boolean().optional(),
  text: text(2000).optional(),                              // text
  size: z.enum(["heading", "text"]).optional(),
  imageId: z.number().int().positive().optional(),        // picture
  badges: z.array(z.object({ entity: entityRef, x: z.number().min(0).max(100), y: z.number().min(0).max(100) })).max(MAX_BADGES).optional(),
  days: z.number().int().min(0).max(7).optional(),        // weather
  planId: z.number().int().positive().optional(),         // floorplan; none: the first (all cards until v0.1.239)
}));
export type Card = z.infer<typeof card>;

// The size of the page's button, in percent of the usual one: button its letters, wide the room beside them, tall its height
export const BUTTON = { button: { min: 60, max: 250 }, wide: { min: 25, max: 500 }, tall: { min: 60, max: 300 } };
const percent = ({ min, max }: { min: number; max: number }) => z.number().int().min(min).max(max).optional();
export const page = z.object({ id: z.string().min(1).max(40), name: z.string().trim().min(1).max(40), cards: z.array(card).max(MAX_CARDS), button: percent(BUTTON.button), wide: percent(BUTTON.wide), tall: percent(BUTTON.tall) });
export type Page = z.infer<typeof page>;
export type ButtonSize = { button: number; wide: number; tall: number };
// Until v0.1.223 one number was for all three
export const buttonSize = ({ button = 100, wide = button, tall = button }: Partial<ButtonSize>): ButtonSize => ({ button, wide, tall });
// The size all the buttons have; null: they differ
export function commonSize(pages: Page[]): ButtonSize | null {
  const [first, ...rest] = pages.map(buttonSize);
  return rest.every(s => s.button === first.button && s.wide === first.wide && s.tall === first.tall) ? first : null;
}
// bar false: no page buttons on screens (they are swiped)
export const layout = z.object({ pages: z.array(page).min(1).max(MAX_PAGES), bar: z.literal(false).optional() });
export type Layout = z.infer<typeof layout>;

// As stored and as sent by the editor: with the grid its places are in, so places from another grid are never mixed in
export const gridLayout = layout.extend({ grid: z.literal(COLS) });

// A stored layout; one without its grid is from the first, 4-column grid (rows four times as tall) and keeps its look
export function readLayout(stored: unknown): Layout | null {
  const now = gridLayout.safeParse(stored);
  if (now.success) {
    const all = z.object({ buttons: page.shape.button }).safeParse(stored).data?.buttons;   // before v0.1.211 one size for all of them
    return { pages: all ? now.data.pages.map(p => ({ button: all, ...p })) : now.data.pages, bar: now.data.bar };
  }
  const old = z.object({ grid: z.undefined().optional(), pages: z.array(z.looseObject({ cards: z.array(z.looseObject({ x: z.number(), y: z.number(), w: z.number(), h: z.number() })) })) }).safeParse(stored);
  if (!old.success) return null;
  const pages = old.data.pages.map(p => ({ ...p, cards: p.cards.map(c => ({ ...c, x: c.x * 6, y: c.y * 4, w: c.w * 6, h: c.h * 4 })) }));
  return layout.safeParse({ pages }).data ?? null;
}

export const EMPTY_LAYOUT: Layout = { pages: [{ id: "home", name: "Home", cards: [] }] };

// Centred unless chosen otherwise; a heading starts at the left, like the titles of a page
export const alignOf = (c: Card) => c.align ?? (c.type === "text" && c.size !== "text" ? "left" : "center");

// A gauge's colour at a value: red, yellow or green
export type Bands = NonNullable<Card["bands"]>;
export const bandAt = (b: Bands, v: number) => {
  const past = (limit: number) => b.low ? v < limit : v >= limit;
  return past(b.red) ? "red" : past(b.yellow) ? "yellow" : "green";
};
// Where the warnings start until chosen: a fifth and two fifths of the range from the end that is bad
export function startBands(low: boolean, min: number, max: number): Bands {
  const at = (part: number) => Math.round((min + (max - min) * part) * 10) / 10;
  return low ? { low, yellow: at(0.4), red: at(0.2) } : { yellow: at(0.6), red: at(0.8) };
}

// Up to two of a page's cameras play video at once (see useVideos); the others show pictures
export const MAX_VIDEOS = 2;
export const MAX_VIDEOS_WALL = 4;   // a wall screen has one page open and one other connection (its live events)

// The floorplan a card shows. plans: the oldest first
export const planOf = (c: Pick<Card, "planId">, plans: SavedPlan[] | null | undefined) => c.planId ? plans?.find(p => p.id === c.planId) : plans?.[0];
export const planRefs = (plan: Floorplan | null | undefined): EntityRef[] => plan?.items.flatMap(i => i.entity ? [i.entity] : []) ?? [];

// Every entity a card shows (to check a wall screen only touches its own devices, and to read them). plans: the
// floorplans, one of which a Floorplan card shows with its devices
export function refsOf(c: Card, plans: SavedPlan[] | null | undefined): EntityRef[] {
  if (c.type === "floorplan") return planRefs(planOf(c, plans));
  return [c.entity, c.current, ...(c.entities ?? []), ...(c.badges ?? []).map(b => b.entity)].filter((r): r is EntityRef => !!r);
}
export const layoutRefs = (l: Layout, plans: SavedPlan[] | null | undefined) => l.pages.flatMap(p => p.cards.flatMap(c => refsOf(c, plans)));
// Those of the floorplans that a dashboard shows
export const plansShown = (l: Layout, plans: SavedPlan[]) => {
  const cards = l.pages.flatMap(p => p.cards).filter(c => c.type === "floorplan");
  // What the AI made them from isn't sent to a screen
  return plans.filter(p => cards.some(c => planOf(c, plans) === p)).map(p => ({ ...p, home: undefined, sketch: undefined, drawn: !!p.home }));
};
export const showsPlan = (l: Layout) => l.pages.some(p => p.cards.some(c => c.type === "floorplan"));

// Cards with a graph read their entities' history
export const graphRefs = (c: Card): EntityRef[] => c.type === "history" ? c.entities ?? [] : c.type === "sensor" ? (c.graph !== false && c.entity ? [c.entity] : [])
  : c.type === "tile" && c.graphOf && c.parts?.includes("graph") ? [c.graphOf] : [];

// The first free place for a card of this size, from the top
export function freePlace(cards: Card[], w: number, h: number) {
  for (let y = 0; ; y++) for (let x = 0; x + w <= COLS; x++) {
    if (!cards.some(c => x < c.x + c.w && c.x < x + w && y < c.y + c.h && c.y < y + h)) return { x, y };
  }
}

const SIZES: Record<Exclude<CardType, "tile">, [number, number]> = {
  device: [6, 5], button: [3, 3], entities: [6, 7], sensor: [5, 4], history: [10, 7], gauge: [4, 4], thermostat: [6, 6],
  camera: [10, 9], vacuum: [10, 12], media: [10, 6], picture: [12, 14], floorplan: [18, 14], map: [10, 9], weather: [10, 5], clock: [7, 4], text: [12, 2],
};
const PART_ROWS: Record<Part, number> = { toggle: 0, slider: 1, buttons: 1, presets: 1, graph: 3 };

// The size that suits a card's type; a tile's follows what is on it
export function sizeOf(c: Pick<Card, "type" | "parts" | "look">): { w: number; h: number } {
  if (c.type !== "tile") { const [w, h] = SIZES[c.type]; return { w, h }; }
  const rows = (c.parts ?? []).reduce((n, p) => n + PART_ROWS[p], 0);
  return { w: c.parts?.some(p => p === "buttons" || p === "presets") ? 6 : 5, h: 2 + rows + (c.look === "window" ? 3 : c.look === "value" ? 1 : 0) };
}

// A card changed to other settings: at its own size it takes the new one's, otherwise it only gets as much taller or
// lower as what was added or removed
export function restyle(c: Card, patch: Partial<Card>): Card {
  const next = { ...c, ...patch }, was = sizeOf(c), now = sizeOf(next);
  const w = c.w === was.w && c.h === was.h ? now.w : c.w;
  const h = c.w === was.w && c.h === was.h ? now.h : c.type === next.type ? Math.max(1, c.h + now.h - was.h) : c.h;
  return { ...next, w, h: Math.min(h, MAX_ROWS), x: Math.min(c.x, COLS - w) };
}

// A card that shows nothing until it is told what
export const isEmpty = (c: Card) => c.type === "picture" ? !c.imageId : (c.type === "entities" || c.type === "history") && !c.entities?.length;

// When a card counts on its page's button. Until v0.1.217 cameras, sensors, vacuums… were saved as "never" without anyone
// choosing it: on those it means automatic. A "Never" that was chosen is saved as "silent"
const CHOSEN = ["tile", "device", "button", "entities", "picture", "floorplan"];
export const ruleOf = (c: Pick<Card, "type" | "alert">): AlertRule => c.alert === "silent" ? "never" : c.alert === "never" && !CHOSEN.includes(c.type) ? "auto" : c.alert as AlertRule;
export const savedRule = (rule: AlertRule) => rule === "never" ? "silent" : rule;

// What a card is, before it has a place on a page
export type Draft = Pick<Card, "type"> & Partial<Omit<Card, "id" | "x" | "y" | "w" | "h">>;
export function newCard(draft: Draft, id: string, cards: Card[]): Card {
  const { w, h } = sizeOf(draft);
  return { alert: "auto", ...draft, id, ...freePlace(cards, w, h), w, h };
}
