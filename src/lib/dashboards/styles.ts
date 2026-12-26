// Shared by the editor and the cards: what an entity can have on a tile (a switch, slider, buttons, presets, graph), the
// styles it can be shown in, and the card it starts as.
import { firstButtons, powerSwitchesOf, trackedOf } from "@/lib/integrations/state";
import { isMediaKey } from "@/lib/integrations/media";
import type { Device, DeviceControl } from "@/lib/integrations/types";
import { entitiesOf, numberShown, parseNumber, resolve, type DeviceEntry, type DeviceMap, type EntityOption, type Resolved } from "./entities";
import { entityKey, refKey, startBands, type Card, type Draft, type EntityRef, type Part } from "./types";

export type NumberDef = Extract<DeviceControl, { type: "number" }>;
export type SwitchDef = Extract<DeviceControl, { type: "switch" }>;

const whole = (r: Resolved) => !r.control && !r.reading && !!r.entry;
// Its brightness or position stands for the light or blind itself, so its switch and buttons can join the slider
const MAIN = /bright|position|percent/i;
const itself = (r: Resolved) => whole(r) || (r.control?.type === "number" && MAIN.test(r.control.key));

export function switchOf(r: Resolved): SwitchDef | null {
  if (r.control?.type === "switch") return r.control;
  if (!itself(r)) return null;
  const s = powerSwitchesOf(r.entry!.device);
  return s.length === 1 ? s[0] : null;
}
export function sliderOf(r: Resolved): NumberDef | null {
  if (r.control?.type === "number") return r.control;
  if (!whole(r)) return null;
  const n = r.entry!.device.controls.filter((c): c is NumberDef => c.type === "number");
  return n.find(c => MAIN.test(c.key)) ?? n[0] ?? null;
}
export function buttonsOf(r: Resolved): DeviceControl[] {
  if (r.control?.type === "button") return [r.control];
  return itself(r) ? firstButtons(r.entry!.device) : [];
}

// What a device card (DeviceCard) works with: its on/off switches, a light's brightness or a blind's position, a remote's
// or vacuum's first buttons, a player's play, pause, next and previous
export function onDeviceCard(d: Device, c: DeviceControl): boolean {
  if (c.type === "switch") return powerSwitchesOf(d).some(s => s.key === c.key);
  if (c.type === "number") return (d.kind === "light" || d.kind === "cover") && MAIN.test(c.key);
  if (c.type !== "button" || c.key.startsWith("sys:")) return false;
  return isMediaKey(c.key) || ((d.kind === "remote" || d.kind === "vacuum") && firstButtons(d).some(x => x.key === c.key));
}

// What the menu of a device on the floorplan has besides its device card: Open, Stop and Close, a setpoint or any other
// slider, a mode. Not a camera's or player's settings, nor what the maker calls configuration
export const inMenu = (d: Device, c: DeviceControl) => !["camera", "media", "remote", "vacuum", "display", "network"].includes(d.kind) && !/^(sys|set):/.test(c.key) && !onDeviceCard(d, c)
  && (c.type === "number" || c.type === "select" || (c.type === "button" && firstButtons(d).some(b => b.key === c.key)));

// A quarter, half and three quarters of a slider that goes from nothing to all (not a temperature or a countdown). Never
// of a volume: one tap must not make a speaker loud, only its slider does
export function presetsOf(c: NumberDef | null): { label: string; value: number }[] {
  if (!c || isMediaKey(c.key) || /volume/i.test(`${c.key} ${c.label}`) || !(c.unit === "%" || MAIN.test(`${c.key} ${c.label}`))) return [];
  return [25, 50, 75].map(p => ({ label: `${p} %`, value: c.min + Math.round((c.max - c.min) * p / 100 / c.step) * c.step }));
}

// A battery is bad when it is low
export const isBattery = (r: Resolved) => r.unit === "%" && /battery/i.test(`${r.reading?.key} ${r.reading?.label}`);
const isTemperature = (c: NumberDef) => /°|℃|℉/.test(c.unit ?? "") || /temp|setpoint/i.test(c.key);

// The value a graph of this entity draws
export function graphOf(ref: EntityRef, r: Resolved): EntityRef | null {
  const base = { integrationId: ref.integrationId, deviceId: ref.deviceId };
  if (r.control) return r.control.type === "number" ? ref : null;
  if (r.reading) return r.number !== null ? ref : null;
  if (!r.entry) return null;
  const d = r.entry.device, slider = sliderOf(r);
  if (d.kind !== "cover" && d.power !== undefined) return base;
  if (slider) return { ...base, control: slider.key };
  const reading = d.readings.find(x => x.group !== "diagnostic" && parseNumber(x.value).number !== null);
  return reading ? { ...base, reading: reading.key } : null;
}

export function partsFor(ref: EntityRef | undefined, devices: DeviceMap): Part[] {
  const r = resolve(ref, devices);
  if (!ref || !r.entry) return [];
  const has: Record<Part, boolean> = {
    toggle: !!switchOf(r), slider: !!sliderOf(r), buttons: buttonsOf(r).length > 0, presets: presetsOf(sliderOf(r)).length > 0, graph: !!graphOf(ref, r),
  };
  return (Object.keys(has) as Part[]).filter(p => has[p]);
}

export interface Style { label: string; draft: Draft }

// Every way to show an entity, the most complete first
export function stylesOf(ref: EntityRef | undefined, devices: DeviceMap): Style[] {
  const r = resolve(ref, devices);
  if (!ref || !r.entry) return [];
  const d = r.entry.device, base = { integrationId: ref.integrationId, deviceId: ref.deviceId };
  const can = partsFor(ref, devices), graph = graphOf(ref, r) ?? undefined, slider = sliderOf(r);
  const tile = (label: string, parts: Part[], look?: Card["look"]): Style => ({ label, draft: { type: "tile", entity: ref, parts, look } });
  const of = (label: string, type: Card["type"], more: Partial<Draft> = {}): Style => ({ label, draft: { type, entity: ref, ...more } });
  const list: Style[] = [];
  if (whole(r)) {
    if (d.media) list.push(of("Player", "media"));
    if (d.live) list.push(of("Live", "camera"));
    if (d.map) list.push(of("Map", "vacuum"));
  }
  if (r.control?.type === "number" && isTemperature(r.control)) list.push(of("Thermostat", "thermostat"));
  if (r.reading && r.number !== null) list.push(of("Graph", "sensor", { graph: true }));
  const all = can.filter(p => p === "toggle" || p === "slider" || p === "buttons");
  // A camera's sliders and buttons are its settings: they are under All controls
  const settings = whole(r) && (!!d.live || !!d.media);
  if (all.length > 1 && !settings) list.push(tile("Full", all));
  if (d.kind === "cover" && slider) list.push(tile("Window", [], "window"));
  if (!settings) {
    if (can.includes("toggle")) list.push(tile("Switch", ["toggle"]));
    if (can.includes("slider")) list.push(tile("Slider", ["slider"]));
    if (can.includes("buttons")) list.push(tile("Buttons", ["buttons"]));
    if (slider) list.push(tile("Big value", ["slider"], "value"));
  }
  if (r.number !== null || (d.kind === "cover" && slider)) {
    if (!slider) list.push(of("Big value", "sensor", { graph: false }));
    if (graph && !r.reading) list.push({ label: "Graph", draft: { type: "tile", entity: ref, parts: ["graph"], graphOf: graph } });
    if (r.number !== null && !(d.kind === "cover" && !r.control && !r.reading)) list.push(of("Gauge", "gauge", { min: slider ? numberShown(slider, slider.min) ?? 0 : 0, max: slider ? numberShown(slider, slider.max) ?? 100 : r.unit === "W" ? 3000 : 100, ...(isBattery(r) ? { bands: startBands(true, 0, 100) } : {}) }));
  }
  const press = r.control?.type === "button";
  const switches = r.control ? r.control.type === "switch" : whole(r) && powerSwitchesOf(d).length > 0;
  list.push(of(press || switches ? "Button" : "Icon", "button", { action: press ? "press" : switches ? "toggle" : "none" }));
  if (!list.some(s => s.draft.type === "tile" && !s.draft.look && !s.draft.parts?.length)) list.push(tile("Name and state", []));
  if (d.controls.length && !r.reading) list.push({ label: "All controls", draft: { type: "device", entity: base } });
  return list;
}

// Whether a card is in this style (its parts in any order)
export const inStyle = (c: Card, { draft }: Style) => {
  const parts = (x: Draft | Card) => [...x.parts ?? []].sort().join();
  return c.type === draft.type && c.look === draft.look && (c.type !== "tile" || parts(c) === parts(draft))
    && (c.type !== "sensor" || (c.graph !== false) === draft.graph) && (c.type !== "button" || (c.action ?? "toggle") === draft.action);
};

// What only one type has goes when the card becomes another
export const TYPE_ONLY = { parts: undefined, look: undefined, graphOf: undefined, action: undefined, graph: undefined, min: undefined, max: undefined, bands: undefined, current: undefined, volume: undefined, people: undefined, planId: undefined } satisfies Partial<Card>;

const style = (ref: EntityRef, devices: DeviceMap, ...labels: string[]): Draft => {
  const all = stylesOf(ref, devices);
  return (labels.map(l => all.find(s => s.label === l)).find(Boolean) ?? all[0]).draft;
};

// The card an entity starts as
export function startCard(ref: EntityRef, devices: DeviceMap): Draft {
  const r = resolve(ref, devices);
  const d = r.entry?.device;
  if (!d) return { type: "tile", entity: ref, parts: [] };
  if (r.reading) return style(ref, devices, "Graph", "Name and state");
  if (r.control) return style(ref, devices, "Thermostat", "Switch", "Slider", "Button", "Name and state");
  if (d.kind === "cover") return style(ref, devices, "Full", "Slider", "Buttons", "Name and state");
  if (d.kind === "remote" && d.controls.length > 4) return style(ref, devices, "All controls");
  if (powerSwitchesOf(d).length > 1) return style(ref, devices, "All controls");
  return style(ref, devices, "Player", "Live", "Map", "Switch", "Full", "Buttons", "Name and state");
}

// Everything a device can put on a page, as cards: what was asked for first (`first`), the device itself and what it
// measures; then its other controls; then what it says about itself
export function galleryOf(e: DeviceEntry, first: EntityOption[], devices: DeviceMap): { title: string; cards: Draft[] }[] {
  const base = { integrationId: e.integration.id, deviceId: e.device.id }, own = startCard(base, devices), r = resolve(base, devices);
  const asked = new Set(first.map(o => entityKey(o.ref)));
  // The switch and slider that are already on the device's own card
  const there = new Set(own.type === "tile" ? [own.parts?.includes("toggle") && switchOf(r)?.key, own.parts?.includes("slider") && sliderOf(r)?.key] : []);
  // A door sensor's one state is the device itself: one card, not two
  const states = trackedOf(e.device), one = e.device.kind === "sensor" && states.length === 1 && !powerSwitchesOf(e.device).length ? states[0].key : null;
  const twice = !!one && first.some(o => o.ref.reading === one);
  const all = entitiesOf(e).filter(o => o.kind !== "device" && (twice || !one || o.ref.reading !== one) && !(o.ref.control && there.has(o.ref.control)) && !(e.device.media && o.ref.control?.startsWith("media:")));
  const rest = all.filter(o => !asked.has(entityKey(o.ref)));
  const about = new Set(e.device.readings.filter(x => x.group === "diagnostic").map(x => x.key));
  const measures = rest.filter(o => o.ref.reading && !about.has(o.ref.reading)), cards = (list: EntityOption[]) => list.map(o => startCard(o.ref, devices));
  const upkeep = (o: EntityOption) => !!o.ref.control?.startsWith("sys:");   // restart, update firmware
  // A sensor without a state of its own is what it measures
  const itself = !twice && (e.device.kind !== "sensor" || states.length > 0 || powerSwitchesOf(e.device).length > 0 || !(first.length + measures.length));
  return [
    { title: "", cards: [...cards(all.filter(o => asked.has(entityKey(o.ref)))), ...(itself ? [own] : []), ...cards(measures)] },
    { title: "Its controls", cards: cards(rest.filter(o => o.ref.control && !upkeep(o))) },
    { title: "About the device", cards: cards(rest.filter(o => upkeep(o) || (o.ref.reading && about.has(o.ref.reading)))) },
  ].filter(g => g.cards.length);
}

// A gauge keeps its range and warnings for another value of the same kind, and takes the new one's otherwise
function gaugeRange(c: Card, now: Style, devices: DeviceMap): Partial<Card> {
  const range = ({ min, max, bands }: Draft) => ({ min, max, bands }), next = range(now.draft);
  const was = stylesOf(c.entity, devices).find(s => s.draft.type === "gauge");
  const unit = (ref: EntityRef | undefined) => resolve(ref, devices).unit;
  return was && unit(c.entity) === unit(now.draft.entity) && JSON.stringify(range(was.draft)) === JSON.stringify(next) ? {} : next;
}

// Another entity on a card: the card stays as it is when the entity can be shown so
export function withEntity(c: Card, ref: EntityRef, devices: DeviceMap): Partial<Card> {
  const can = partsFor(ref, devices), styles = stylesOf(ref, devices);
  const parts = c.parts?.filter(p => can.includes(p));
  const graph = graphOf(ref, resolve(ref, devices)) ?? undefined;
  if (c.type === "tile" && (!c.parts?.length || parts?.length) && (c.look !== "window" || styles.some(s => s.draft.look === "window"))) return { entity: ref, parts, graphOf: parts?.includes("graph") ? graph : undefined };
  const same = c.type !== "tile" && styles.find(s => s.draft.type === c.type);
  if (same) return { entity: c.type === "device" ? same.draft.entity : ref, ...(c.type === "gauge" ? gaugeRange(c, same, devices) : {}), ...(c.type === "button" ? { action: same.draft.action } : {}), ...(c.type === "thermostat" && c.entity && refKey(c.entity) !== refKey(ref) ? { current: undefined } : {}) };
  return { ...TYPE_ONLY, ...startCard(ref, devices) };
}
