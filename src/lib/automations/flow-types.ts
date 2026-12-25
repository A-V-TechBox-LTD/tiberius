// Shared by the server and the pages (no Node imports): a flow is cards on a canvas joined by wires.
// When cards start it, And cards check something (a Yes and a No output), Then cards do something and pass on when done.
import { z } from "zod";
import { isNetworkClient } from "@/lib/integrations/state";
import type { Device, DeviceKind } from "@/lib/integrations/types";

export type CardKind = "when" | "and" | "then";

// What each card does (its params are checked by its own schema below)
export const CARD_TYPES = {
  // When
  device_changes: { kind: "when", label: "A device changes", hint: "A switch turns on or off, a value changes or crosses a number, a device goes offline" },
  time: { kind: "when", label: "At a time", hint: "Every day, or on chosen days" },
  interval: { kind: "when", label: "Every few minutes", hint: "Repeats while the flow is on" },
  sun: { kind: "when", label: "Sunrise or sunset", hint: "With minutes before or after, at Home's location" },
  person_moves: { kind: "when", label: "Someone arrives or leaves", hint: "A person's phone enters or leaves a zone" },
  mqtt_message: { kind: "when", label: "An MQTT message arrives", hint: "On a topic of your broker" },
  manual: { kind: "when", label: "This flow is started", hint: "By Test or by another flow" },
  // And
  device_is: { kind: "and", label: "A device is", hint: "On or off, a value, above or below a number, online" },
  time_between: { kind: "and", label: "The time is between", hint: "Two times of day (across midnight too)" },
  days: { kind: "and", label: "Today is", hint: "Chosen days of the week" },
  sun_is: { kind: "and", label: "The sun is", hint: "Up or down at Home's location" },
  person_is: { kind: "and", label: "Someone is there", hint: "A person, anyone or nobody is in a zone" },
  // Then
  device_set: { kind: "then", label: "Control a device", hint: "Turn on or off, set a value, pick an option, press a button" },
  area_power: { kind: "then", label: "Turn an area on or off", hint: "All lights, or all switches and plugs, in a room" },
  scene: { kind: "then", label: "Set a scene", hint: "Every device in the scene at once" },
  delay: { kind: "then", label: "Wait", hint: "Then carry on" },
  flow_enable: { kind: "then", label: "Turn a flow on or off", hint: "Another flow, or this one" },
  flow_run: { kind: "then", label: "Start a flow", hint: "Its 'This flow is started' cards" },
  mqtt_send: { kind: "then", label: "Send an MQTT message", hint: "To a topic of your broker" },
  notify: { kind: "then", label: "Send a notification", hint: "To every device with notifications on" },
} as const satisfies Record<string, { kind: CardKind; label: string; hint: string }>;
export type CardType = keyof typeof CARD_TYPES;

const deviceRef = z.string().regex(/^\d+:.{1,100}$/);   // "integrationId:deviceId"
const key = z.string().min(1).max(100);
const minutes = z.number().int().min(0).max(1439);
const days = z.array(z.number().int().min(0).max(6)).max(7);   // 0 Monday … 6 Sunday; none: every day
const text = z.string().max(200);

// A device's value is compared as on/off (switch, "online"), a word (option, state) or a number (with unit)
export const COMPARE = ["is", "is_not", "above", "below"] as const;
export const CHANGE = ["becomes", "changes", "above", "below"] as const;

export const PARAMS = {
  device_changes: z.object({ device: deviceRef, key, op: z.enum(CHANGE), value: text.optional() }),
  time: z.object({ at: minutes, days }),
  interval: z.object({ minutes: z.number().int().min(1).max(1440) }),
  sun: z.object({ event: z.enum(["sunrise", "sunset"]), offset: z.number().int().min(-720).max(720) }),
  person_moves: z.object({ person: z.number().int().nonnegative(), zone: z.number().int().positive(), event: z.enum(["arrives", "leaves"]) }),   // person 0: anyone
  mqtt_message: z.object({ broker: z.number().int().positive(), topic: z.string().trim().min(1).max(500).regex(/^([^+#]|(^|\/)\+(?=\/|$)|(^|\/)#$)+$/), payload: z.string().max(1000).optional() }),   // payload: only this text (empty: any)
  manual: z.object({}),
  device_is: z.object({ device: deviceRef, key, op: z.enum(COMPARE), value: text }),
  time_between: z.object({ from: minutes, to: minutes }),
  days: z.object({ days }),
  sun_is: z.object({ is: z.enum(["up", "down"]) }),
  person_is: z.object({ person: z.number().int().nonnegative(), zone: z.number().int().positive(), is: z.enum(["in", "out"]) }),   // person 0: in = anyone, out = nobody
  device_set: z.object({ device: deviceRef, key, value: z.union([z.boolean(), z.literal("toggle"), z.string().min(1).max(100), z.number().finite()]).optional() }),
  area_power: z.object({ area: z.number().int().positive(), what: z.enum(["lights", "switches", "all"]), on: z.boolean() }),
  scene: z.object({ scene: z.number().int().positive() }),
  delay: z.object({ seconds: z.number().int().min(1).max(86_400) }),
  flow_enable: z.object({ flow: z.number().int().nonnegative(), enabled: z.boolean() }),   // 0: this flow
  flow_run: z.object({ flow: z.number().int().positive() }),
  mqtt_send: z.object({ broker: z.number().int().positive(), topic: z.string().trim().min(1).max(500).regex(/^[^+#]+$/), payload: z.string().max(5000), retain: z.boolean().optional() }),
  notify: z.object({ title: z.string().max(100), message: z.string().min(1).max(500) }),
} satisfies Record<CardType, z.ZodType>;

export interface FlowCard { id: string; type: CardType; params: Record<string, unknown>; x: number; y: number }
// From an And card the wire leaves its Yes or No output; from When and Then cards there is one output
export interface Wire { from: string; to: string; branch?: "yes" | "no" }
export interface FlowGraph { cards: FlowCard[]; wires: Wire[] }

const cardSchema = z.object({
  id: z.string().min(1).max(40),
  type: z.enum(Object.keys(CARD_TYPES) as [CardType, ...CardType[]]),
  params: z.record(z.string(), z.unknown()),
  x: z.number().finite(),
  y: z.number().finite(),
}).superRefine((c, ctx) => {
  const r = PARAMS[c.type].safeParse(c.params);
  if (!r.success) ctx.addIssue({ code: "custom", message: `${CARD_TYPES[c.type].label}: finish its settings` });
});

export const graphSchema = z.object({
  cards: z.array(cardSchema).max(200),
  wires: z.array(z.object({ from: z.string(), to: z.string(), branch: z.enum(["yes", "no"]).optional() })).max(500),
}).superRefine((g, ctx) => {
  const kinds = new Map(g.cards.map(c => [c.id, CARD_TYPES[c.type].kind]));
  for (const w of g.wires) {
    const from = kinds.get(w.from), to = kinds.get(w.to);
    if (!from || !to) ctx.addIssue({ code: "custom", message: "A wire joins a card that isn't there" });
    else if (to === "when") ctx.addIssue({ code: "custom", message: "Nothing can lead into a When card" });
    else if ((from === "and") !== !!w.branch) ctx.addIssue({ code: "custom", message: "Only And cards have Yes and No outputs" });
  }
});

export const flowInput = z.object({
  name: z.string().trim().min(1).max(100),
  enabled: z.boolean(),
  graph: graphSchema,
});

export interface FlowSummary {
  id: number; number: number; name: string; enabled: boolean; graph: FlowGraph;
  lastRunAt: string | null;   // ISO instant
  lastResult: string | null;  // ok, failed, stopped
}
export interface FlowRun { id: number; trigger: string; result: "ok" | "failed" | "stopped"; detail: string; at: string }

export const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// What a flow can use: every device with its values, the scenes, areas and flows, and whether Home is set
export interface CatalogDevice { ref: string; name: string; integration: string; kind: DeviceKind; online: boolean; values: DeviceValue[]; area?: string; client?: string }   // client: a network client, "Connected" or not
export interface Catalog {
  devices: CatalogDevice[];
  scenes: { id: number; name: string }[];
  areas: { id: number; name: string }[];
  flows: { id: number; name: string }[];
  zones: { id: number; name: string }[];
  people: { id: number; name: string }[];
  brokers: { id: number; name: string }[];   // MQTT integrations
  home: boolean;
  unread: number[];   // integrations that don't answer now: their devices may be missing here
}

// ── A device's values, as flows see them ──────────────────────────────────────

export type ValueKind = "switch" | "option" | "number" | "text" | "online" | "button";
export interface DeviceValue {
  key: string; label: string; kind: ValueKind;
  value: string | number | boolean | null;  // now (null: a button)
  options?: { value: string; label: string }[];
  unit?: string; min?: number; max?: number; step?: number; scale?: number;
}

// Leading number of a reading ("21.5 °C" → 21.5); null when it isn't a number
export function numberOf(v: unknown): number | null {
  if (typeof v === "number") return v;
  if (typeof v !== "string") return null;
  const m = v.replace(",", ".").match(/^-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}

// States with known words: chosen from a list, not typed
const WORDS = [["Connected", "Not connected"], ["Open", "Closed"], ["Detected", "Clear"]];

// Every value a flow can watch, check or set on a device: its controls, its readings, and whether it is online
export function deviceValues(d: Device): DeviceValue[] {
  const out: DeviceValue[] = [];
  for (const c of d.controls) {
    if (c.type === "switch") out.push({ key: c.key, label: c.label, kind: "switch", value: c.on });
    else if (c.type === "select") out.push({ key: c.key, label: c.label, kind: "option", value: c.value, options: c.options });
    else if (c.type === "number") {
      const scale = c.scale ?? 0;
      out.push({ key: c.key, label: c.label, kind: "number", value: c.value === null ? null : c.value / 10 ** scale, unit: c.unit, min: c.min / 10 ** scale, max: c.max / 10 ** scale, step: c.step / 10 ** scale, scale });
    } else out.push({ key: c.key, label: c.label, kind: "button", value: null });
  }
  for (const r of d.readings) {
    if (out.some(v => v.key === r.key)) continue;
    // "21.5 °C", "-65 dBm", "3": a number with its unit; anything else is a word ("Open", "Docked")
    const m = r.value.trim().match(/^(-?\d+(?:[.,]\d+)?)\s*([^\d\s][^\d]{0,9})?$/);
    if (m) out.push({ key: r.key, label: r.label, kind: "number", value: Number(m[1].replace(",", ".")), unit: m[2]?.trim() || undefined });
    else {
      const words = d.kind === "cover" ? undefined : WORDS.find(w => w.includes(r.value));   // a blind has more states than two
      out.push({ key: r.key, label: r.label, kind: "text", value: r.value, ...(words ? { options: words.map(w => ({ value: w, label: w })) } : {}) });
    }
  }
  // Something on the network that left is "Not connected", never offline: no second value that would never change
  if (!isNetworkClient(d)) out.push({ key: "online", label: "Online", kind: "online", value: d.online });
  if (d.power !== undefined && !out.some(v => v.key === "power")) out.push({ key: "power", label: "Power", kind: "number", value: d.power, unit: "W" });
  return out;
}

// A value in words: "on", "Open", "21.5 °C"
export function valueText(v: Pick<DeviceValue, "kind" | "options" | "unit">, value: unknown): string {
  if (v.kind === "switch") return value === true || value === "on" ? "on" : value === "toggle" ? "toggled" : "off";
  if (v.kind === "online") return value === true || value === "online" ? "online" : "offline";
  if (v.kind === "option") return v.options?.find(o => o.value === value)?.label ?? String(value);
  if (v.kind === "number" && typeof value === "number") return `${value}${v.unit ? ` ${v.unit}` : ""}`;
  return String(value ?? "");
}

// Motion said On and Off before v0.1.202, doors and windows before v0.1.211: a flow saved then means these
const MEANS: Record<string, string> = { detected: "on", clear: "off", open: "on", closed: "off" };

// Does a value match "is / is not / above / below" a wanted one (wanted as typed in the card)?
export function compare(v: DeviceValue, op: (typeof COMPARE)[number], wanted: string): boolean {
  if (op === "above" || op === "below") {
    const n = numberOf(v.value), w = numberOf(wanted);
    if (n === null || w === null) return false;
    return op === "above" ? n > w : n < w;
  }
  const now = v.kind === "switch" ? (v.value ? "on" : "off") : v.kind === "online" ? (v.value ? "online" : "offline") : String(v.value ?? "");
  const same = now.toLowerCase() === wanted.toLowerCase() || MEANS[now.toLowerCase()] === wanted.toLowerCase() || (v.kind === "option" && valueText(v, v.value).toLowerCase() === wanted.toLowerCase());
  return op === "is" ? same : !same;
}
