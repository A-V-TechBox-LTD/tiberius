// The flow editor's words: what the editor gets from the server, and each card as one sentence
import { Bell, Clock, Hand, House, Palette, Play, Power, Repeat, Sun, SunMoon, CalendarDays, Timer, ToggleRight, Cpu, Workflow, Activity, MapPin, UserRound, MailOpen, Send } from "lucide-react";
import { formatTimeOfDay, type DateTimePrefs } from "@/lib/datetime";
import { DAY_NAMES, PARAMS, numberOf, valueText, type CardKind, type CardType, type Catalog, type DeviceValue, type FlowCard } from "@/lib/automations/flow-types";

export const KIND_STYLE: Record<CardKind, { title: string; badge: string; ring: string; dot: string }> = {
  when: { title: "When", badge: "bg-amber-500 text-white", ring: "border-amber-500/60", dot: "!bg-amber-500" },
  and: { title: "And", badge: "bg-sky-600 text-white", ring: "border-sky-600/60", dot: "!bg-sky-600" },
  then: { title: "Then", badge: "bg-emerald-600 text-white", ring: "border-emerald-600/60", dot: "!bg-emerald-600" },
};

export const CARD_ICONS: Record<CardType, React.ElementType> = {
  device_changes: Activity, time: Clock, interval: Repeat, sun: Sun, person_moves: MapPin, mqtt_message: MailOpen, manual: Hand,
  device_is: Cpu, time_between: Timer, days: CalendarDays, sun_is: SunMoon, person_is: UserRound,
  device_set: ToggleRight, area_power: House, scene: Palette, delay: Timer, flow_enable: Power, flow_run: Play, mqtt_send: Send, notify: Bell,
};
export const FLOW_ICON = Workflow;

// A new card's settings: filled in where there is an obvious choice
export function defaultParams(type: CardType): Record<string, unknown> {
  switch (type) {
    case "time": return { at: 7 * 60, days: [] };
    case "interval": return { minutes: 15 };
    case "sun": return { event: "sunset", offset: 0 };
    case "time_between": return { from: 22 * 60, to: 7 * 60 };
    case "days": return { days: [0, 1, 2, 3, 4] };
    case "sun_is": return { is: "down" };
    case "person_moves": return { person: 0, event: "arrives" };
    case "person_is": return { person: 0, is: "in" };
    case "delay": return { seconds: 60 };
    case "flow_enable": return { flow: 0, enabled: false };
    case "mqtt_send": return { payload: "" };
    case "notify": return { title: "", message: "" };
    case "area_power": return { what: "lights", on: false };
    case "device_changes": return { op: "becomes" };
    case "device_is": return { op: "is", value: "" };
    default: return {};
  }
}

// What "Control a device" can set: controls, not readings
export const canSet = (v: DeviceValue) => v.kind !== "text" && v.kind !== "online" && !(v.kind === "number" && v.scale === undefined);

// Ready to run: its settings, and the value they need (stored flows are read without this check, so an older unfinished
// card stays on its canvas). With the catalog known, a value to set must be in the control's range
export function isComplete(c: Pick<FlowCard, "type" | "params">, catalog: Catalog | null): boolean {
  if (!PARAMS[c.type].safeParse(c.params).success) return false;
  const p = c.params;
  if (c.type === "device_changes" || c.type === "device_is") {
    if (p.op === "changes") return true;
    return p.op === "above" || p.op === "below" ? numberOf(p.value) !== null : !!String(p.value ?? "").trim();
  }
  if (c.type === "device_set") {
    const v = catalog?.devices.find(d => d.ref === p.device)?.values.find(x => x.key === p.key);
    if (!v || v.kind === "button") return true;
    if (v.kind === "number") return typeof p.value === "number" && p.value >= (v.min ?? -Infinity) && p.value <= (v.max ?? Infinity);
    return p.value !== undefined;
  }
  return true;
}

const days = (list: unknown) => {
  const d = (list as number[] | undefined) ?? [];
  if (!d.length || d.length === 7) return "every day";
  if (d.length === 5 && [0, 1, 2, 3, 4].every(x => d.includes(x))) return "on weekdays";
  if (d.length === 2 && d.includes(5) && d.includes(6)) return "at weekends";
  return `on ${[...d].sort().map(x => DAY_NAMES[x]).join(", ")}`;
};

const OP_WORDS: Record<string, string> = { becomes: "becomes", changes: "changes", above: "goes above", below: "goes below", is: "is", is_not: "is not" };

// The card as a sentence ("Hall light: Power becomes on"); unfinished settings show what is missing
export function describe(c: Pick<FlowCard, "type" | "params">, catalog: Catalog | null, prefs: DateTimePrefs): string {
  const p = c.params as Record<string, unknown>;
  const device = catalog?.devices.find(d => d.ref === p.device);
  const value = device?.values.find(v => v.key === p.key);
  const READING = "Reading…";   // the names come a moment after the page
  const deviceText = () => {
    if (!p.device) return "Choose a device";
    if (!catalog) return READING;
    if (!device && catalog.unread.includes(Number(String(p.device).split(":")[0]))) return "Its integration isn't answering now";
    const name = device?.name ?? "A removed device";
    if (!p.key) return `${name}: choose what`;
    const label = value?.label ?? String(p.key);
    return { name, label };
  };
  const named = (what: "area" | "scene" | "flow", id: unknown) => !id ? `Choose ${what === "area" ? "an" : "a"} ${what}` : catalog ? `A removed ${what}` : READING;
  switch (c.type) {
    case "device_changes": case "device_is": {
      const t = deviceText();
      if (typeof t === "string") return t;
      const op = String(p.op);
      const wanted = op === "changes" ? "" : value && op !== "above" && op !== "below" ? valueText(value, p.value) || "…" : String(p.value || "…");
      return `${t.name}: ${t.label} ${OP_WORDS[op] ?? op}${wanted ? ` ${wanted}` : ""}${(op === "above" || op === "below") && value?.unit ? ` ${value.unit}` : ""}`;
    }
    case "device_set": {
      const t = deviceText();
      if (typeof t === "string") return t;
      if (value?.kind === "button") return `${t.name}: press ${t.label}`;
      if (value?.kind === "switch") return `${t.name}: ${p.value === "toggle" ? "toggle" : `turn ${p.value ? "on" : "off"}`} ${t.label}`;
      return `${t.name}: set ${t.label} to ${value ? valueText(value, p.value) || "…" : String(p.value ?? "…")}`;
    }
    case "time": return `At ${formatTimeOfDay(Number(p.at ?? 0), prefs)} ${days(p.days)}`;
    case "interval": return `Every ${p.minutes ?? "…"} minute${p.minutes === 1 ? "" : "s"}`;
    case "sun": {
      const o = Number(p.offset ?? 0);
      return `${o ? `${Math.abs(o)} min ${o < 0 ? "before" : "after"} ` : "At "}${p.event}${catalog && !catalog.home ? " (set Home in Zones)" : ""}`;
    }
    case "manual": return "When Test or another flow starts it";
    case "time_between": return `Between ${formatTimeOfDay(Number(p.from ?? 0), prefs)} and ${formatTimeOfDay(Number(p.to ?? 0), prefs)}`;
    case "days": return `Today is ${days(p.days).replace(/^on /, "")}`;
    case "sun_is": return `The sun is ${p.is}`;
    case "person_moves": case "person_is": {
      if (!p.zone) return "Choose a zone";
      const zone = catalog?.zones.find(z => z.id === p.zone)?.name ?? (catalog ? "a removed zone" : READING);
      const who = catalog?.people.find(x => x.id === p.person)?.name ?? (!catalog ? READING : "A removed person");
      if (c.type === "person_moves") return `${p.person ? who : "Anyone"} ${p.event === "leaves" ? "leaves" : "arrives at"} ${zone}`;
      return p.person ? `${who} is ${p.is === "in" ? "at" : "not at"} ${zone}` : `${p.is === "in" ? "Anyone" : "Nobody"} is at ${zone}`;
    }
    case "area_power": {
      const area = catalog?.areas.find(a => a.id === p.area);
      return area ? `${area.name}: turn ${p.what === "lights" ? "the lights" : p.what === "switches" ? "switches and plugs" : "everything"} ${p.on ? "on" : "off"}` : named("area", p.area);
    }
    case "scene": return catalog?.scenes.find(s => s.id === p.scene)?.name ?? named("scene", p.scene);
    case "delay": {
      if (p.seconds === undefined) return "Wait …";
      const s = Number(p.seconds ?? 0);
      return `Wait ${s >= 3600 && s % 3600 === 0 ? `${s / 3600} h` : s >= 60 && s % 60 === 0 ? `${s / 60} min` : `${s} s`}`;
    }
    case "flow_enable": {
      const name = !p.flow ? "This flow" : catalog?.flows.find(f => f.id === p.flow)?.name ?? named("flow", p.flow);
      return `${name}: turn ${p.enabled ? "on" : "off"}`;
    }
    case "flow_run": return catalog?.flows.find(f => f.id === p.flow)?.name ? `Start ${catalog.flows.find(f => f.id === p.flow)!.name}` : named("flow", p.flow);
    case "mqtt_message": case "mqtt_send": {
      if (!p.topic) return "Write the topic";
      const text = String(p.payload ?? "");
      return c.type === "mqtt_send" ? `Send ${text ? `“${text}”` : "an empty message"} to ${p.topic}` : `${text ? `“${text}”` : "Any message"} on ${p.topic}`;
    }
    case "notify": return p.message ? String(p.message) : "Write the message";
  }
}

// What the chat on the Flows page and in a flow is for (read out by screen readers)
export const FLOW_HINT = "Say what the flow should do";
