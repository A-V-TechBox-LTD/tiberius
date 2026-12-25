// Shared by the server and the pages: what a dashboard card's entity is now (its name, state in words, number, on/off),
// whether it counts as an alert, and the entities a device offers to pick from.
import { alerting, attentionOf, isOn, powerSwitchesOf, stateText, trackedOf, type AlertRule } from "@/lib/integrations/state";
import type { Device, DeviceControl, IntegrationSummary, Reading } from "@/lib/integrations/types";
import { COLORS, PEOPLE, refKey, type Card, type EntityRef } from "./types";

export type DeviceEntry = { integration: IntegrationSummary; device: Device };
export type DeviceMap = Record<string, DeviceEntry>;   // by refKey

// Everyone as they are now; who was removed goes
export const withPeople = (devices: DeviceMap, people: DeviceMap): DeviceMap =>
  ({ ...Object.fromEntries(Object.entries(devices).filter(([, e]) => e.integration.id !== PEOPLE)), ...people });

export interface Resolved {
  entry?: DeviceEntry;
  control?: DeviceControl;
  reading?: Reading;
  name: string;
  state: string;            // in words, with its unit
  number: number | null;    // a numeric value (readings, number controls, power)
  unit: string;
  on: boolean | null;       // a switch, or a device's power switches
  attention: boolean | null;
  online: boolean;
}

// "22.4 °C" → 22.4 and "°C", as it is written. A duration ("3 d 4 h"), a date, a time or a version is no number
export function splitNumber(value: string): { number: number | null; unit: string } {
  const m = value.trim().match(/^(-?\d+(?:[.,]\d+)?)\s*(.*)$/);
  if (!m || /^[.,:/-]\d|^(d|h|min|m) \d/.test(m[2])) return { number: null, unit: "" };
  return { number: Number(m[1].replace(",", ".")), unit: m[2] };
}
// To compare and to draw: watts stay watts when the text turns to "1.2 kW" (formatPower)
export function parseNumber(value: string): { number: number | null; unit: string } {
  const n = splitNumber(value);
  return n.number !== null && n.unit === "kW" ? { number: Math.round(n.number * 1e6) / 1e3, unit: "W" } : n;
}

// A number control's value as shown (Tuya: 235 with scale 1 is 23.5)
export function numberShown(c: Extract<DeviceControl, { type: "number" }>, value = c.value) {
  if (value === null) return null;
  return value / 10 ** (c.scale ?? 0);
}

function deviceState(d: Device): string {
  if (!d.online) return "Offline";
  const s = powerSwitchesOf(d);
  if (s.length === 1) return s[0].on ? "On" : "Off";
  if (s.length > 1) return `${s.filter(c => c.on).length} of ${s.length} on`;
  if (d.person) return d.person.state;
  if (d.weather) return d.readings[0].value;   // "Partly cloudy", not that the sun is up
  const t = trackedOf(d).find(r => attentionOf(r)) ?? trackedOf(d)[0];
  if (t) return stateText(t);
  const r = d.readings.find(x => x.group !== "diagnostic");
  return r ? r.value : "Online";
}

export function resolve(ref: EntityRef | undefined, devices: DeviceMap): Resolved {
  const entry = ref ? devices[refKey(ref)] : undefined;
  if (!ref || !entry) return { name: ref ? "Not found" : "Choose a device", state: "—", number: null, unit: "", on: null, attention: null, online: false };
  const d = entry.device;
  const base = { entry, online: d.online };
  if (ref.control) {
    const c = d.controls.find(x => x.key === ref.control);
    if (!c) return { ...base, name: d.name, state: "—", number: null, unit: "", on: null, attention: null };
    // A device's one on/off ("Power", "Light") is the device itself: "Kitchen Lights", not "Kitchen Lights Light". A phone's
    // "Allowed on the network" or a camera's "Siren" is not
    const own = c.type === "switch" && (/^(power|light|switch|relay|on\/off|output)$/i.test(c.label) || (!["network", "camera"].includes(d.kind) && d.controls.filter(x => x.type === "switch").length === 1));
    const name = own ? d.name : `${d.name} ${c.label}`;
    if (c.type === "switch") return { ...base, control: c, name, state: c.on ? "On" : "Off", number: null, unit: "", on: c.on, attention: null };
    if (c.type === "number") {
      const n = numberShown(c);
      return { ...base, control: c, name, state: n === null ? "—" : `${n}${c.unit ? ` ${c.unit}` : ""}`, number: n, unit: c.unit ?? "", on: null, attention: null };
    }
    if (c.type === "select") return { ...base, control: c, name, state: c.options.find(o => o.value === c.value)?.label ?? c.value, number: null, unit: "", on: null, attention: null };
    return { ...base, control: c, name, state: c.label, number: null, unit: "", on: null, attention: null };
  }
  if (ref.reading) {
    const r = d.readings.find(x => x.key === ref.reading);
    if (!r) return { ...base, name: d.name, state: "—", number: null, unit: "", on: null, attention: null };
    const { number, unit } = parseNumber(r.value);
    return { ...base, reading: r, name: `${d.name} ${r.label}`, state: r.value, number, unit, on: null, attention: attentionOf(r) };
  }
  const t = trackedOf(d).map(attentionOf);
  return {
    ...base, name: d.name, state: deviceState(d), number: d.power ?? null, unit: d.power !== undefined ? "W" : "",
    on: powerSwitchesOf(d).length ? isOn(d) : null, attention: t.includes(true) ? true : t.includes(false) ? false : null,
  };
}

// Whether an entity in a list or on a picture is marked, by the card's rule
export function entityAlerting(ref: EntityRef, rule: AlertRule, devices: DeviceMap): boolean {
  const entry = devices[refKey(ref)];
  if (!entry || rule === "never") return false;
  if (!ref.control && !ref.reading) return alerting(entry.device, rule);
  if (rule === "offline") return !entry.device.online;
  if (!entry.device.online) return false;
  const r = resolve(ref, devices);
  if (rule === "on") return r.on === true || r.attention === true;
  if (rule === "off") return r.on === false;
  return r.attention === true || (entry.device.kind === "light" && r.on === true);
}

// The card's colour: chosen, or from the state (on, open, alert, offline); null: the quiet default
export function colorOf(c: Pick<Card, "color">, r: Resolved): string | null {
  if (c.color && c.color !== "state") return COLORS[c.color];
  if (c.color === "") return null;
  if (r.entry && !r.online) return "var(--color-destructive)";
  const where = r.entry?.device.person?.where;
  if (where) return { home: COLORS.green, zone: COLORS.blue, away: COLORS.grey }[where];
  if (r.attention) return COLORS.orange;
  if (r.on) return r.entry?.device.kind === "light" ? COLORS.amber : r.entry?.device.kind === "cover" ? COLORS.purple : "var(--color-primary)";
  return null;
}

// What a device offers to put on a card: itself, each control, each reading
export interface EntityOption { ref: EntityRef; label: string; kind: "device" | DeviceControl["type"] | "reading"; numeric: boolean }
export function entitiesOf(e: DeviceEntry): EntityOption[] {
  const base = { integrationId: e.integration.id, deviceId: e.device.id };
  return [
    { ref: base, label: "The device", kind: "device" as const, numeric: e.device.power !== undefined },
    ...e.device.controls.map(c => ({ ref: { ...base, control: c.key }, label: c.label, kind: c.type, numeric: c.type === "number" })),
    ...e.device.readings.map(r => ({ ref: { ...base, reading: r.key }, label: r.label, kind: "reading" as const, numeric: parseNumber(r.value).number !== null })),
  ];
}

// What a card is called where it is only named (the AI's changes, a screen reader)
export const titleOf = (c: Card, devices: DeviceMap) => c.name || (c.entity ? resolve(c.entity, devices).name : c.text?.slice(0, 40) || c.type);
