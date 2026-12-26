// A device's state in words that pages share (no Node imports): what wants attention, what is on. Used by the device
// cards and by dashboards' alert badges.
import type { Device, DeviceControl, Reading } from "./types";

// A state that wants attention (a door left open, motion, an object in view) or that is all right; null: neither
const ATTENTION = /^(open|opened|detected|motion|alarm|leak|wet|smoke|on|yes|ringing|tamper(ed)?)$/i;
const CALM = /^(closed|clear|no motion|dry|off|no|ok|normal|idle)$/i;
export function attentionOf(r: Reading): boolean | null {
  if (r.quiet) return null;
  if (ATTENTION.test(r.value)) return true;
  if (CALM.test(r.value)) return false;
  if (/^\d+$/.test(r.value)) return Number(r.value) > 0;   // objects counted now (Frigate)
  return null;
}

// A phone, a computer… as UniFi tells of it: not the network's own hardware. There can be hundreds, so they have their own
// tab on the integration's page and their own group in flows, and stay out of cards, areas, scenes and the list of devices
export const isNetworkClient = (d: Pick<Device, "id" | "kind">) => d.kind === "network" && d.id.startsWith("client-");
export const NETWORK_CLIENTS = "Network clients";
// "Connected", "Not connected" or "Blocked"
export const clientState = (d: Device) => d.readings.find(r => r.key === "network")?.value ?? "Not connected";
export const clientConnected = (d: Device) => clientState(d) === "Connected";

// "6 devices"; a network's clients are counted by themselves: "6 devices, 18 clients"
// What a network client is connected to (an access point and its Wi-Fi, a switch's port)
export const whereOf = (d: Device) => d.readings.find(r => r.key === "where")?.value;
export function countOf(devices: Device[]) {
  const clients = devices.filter(isNetworkClient).length, n = devices.length - clients;
  return `${n} device${n === 1 ? "" : "s"}${clients ? `, ${clients} client${clients === 1 ? "" : "s"}` : ""}`;
}

// Readings that are states (door, motion, objects), not measurements or diagnostics
export const trackedOf = (d: Device) => d.readings.filter(r => r.track && r.group !== "diagnostic");

// A state in words: a count says what it counts ("Person 1"), any other state speaks for itself ("Open")
export const stateText = (r: Reading) => /^\d+$/.test(r.value) ? `${r.label} ${r.value}` : r.value;

// What wants attention on a device, in one phrase: "Entrance Door open", "Hall Camera: Person 1, Car 2"
export function attentionText(d: Device): string | null {
  const now = trackedOf(d).filter(r => attentionOf(r));
  if (!now.length) return null;
  return now.length === 1 && stateText(now[0]) === now[0].value ? `${d.name} ${now[0].value.toLowerCase()}` : `${d.name}: ${now.map(r => stateText(r) === r.value ? `${r.label} ${r.value.toLowerCase()}` : stateText(r)).join(", ")}`;
}

export const switchesOf = (d: Device) => d.controls.filter((c): c is Extract<DeviceControl, { type: "switch" }> => c.type === "switch");

// The switches that are the device's on / off (a camera's switches are settings: lights, alerts…; a media player's
// are mute and shuffle; a vacuum's are child lock and do not disturb; a wall display's are its screen's, but for its relay; a blind's motor direction is one too, but a
// garage door's "switch" opens it). A child lock is never one: a socket with its lock off is still fully on; nor is a
// setting ("set:…"): what its maker calls configuration
export const powerSwitchesOf = (d: Device) => d.kind === "camera" || d.kind === "media" || d.kind === "vacuum" ? []
  : switchesOf(d).filter(c => !/child_?lock|^set:/i.test(c.key) && ((d.kind !== "cover" && d.kind !== "display") || c.key.startsWith("switch")));

// What its maker calls configuration, on a device that has a lot of it (a voice speaker has over a hundred: its microphones,
// its lights…): apart from what is used every day. Few of them stand with the rest
const MANY = 8;
export function settingsOf(d: Device): DeviceControl[] {
  const all = d.controls.filter(c => c.key.startsWith("set:"));
  return all.length > MANY ? all : [];
}

// A blind, curtain, gate or garage door that isn't fully closed: what its state says ("Partly open"), else its position
export function isOpenCover(d: Device): boolean {
  if (d.kind !== "cover" || !d.online) return false;
  const states = d.readings.filter(r => /state/i.test(`${r.key} ${r.label}`));
  if (states.some(r => /\bopen(ed|ing)?\b|^closing$/i.test(r.value))) return true;
  if (states.some(r => /^closed$/i.test(r.value))) return false;
  return d.controls.some(c => c.type === "number" && /position|percent_control/i.test(c.key) && !/slat|tilt/i.test(c.key) && c.value !== null && c.value > c.min);
}

export const isOn = (d: Device) => d.online && powerSwitchesOf(d).some(c => c.on);

// A relay named after the light it switches is a light to the person looking for it
const LIGHT = /light(s|ing)?\b|\b(lamps?|bulbs?|chandeliers?|spots?|leds?)\b|φως|φώτ|φωτ|λάμπ|λαμπ/i;
export const isLight = (d: Pick<Device, "kind" | "name">, control = "") => d.kind === "light" || (["switch", "plug"].includes(d.kind) && LIGHT.test(`${d.name} ${control}`));

// Something wrong that a device tells itself: a fault, an error, or its battery nearly empty; null: nothing
const WRONG = /^(problem|fault|error|jammed|stuck|critical|low battery|wheels jammed|robot trapped)$/i, NOTHING = /^(none|no|ok|normal|off|clear|fine|0|—|no (error|fault|problem)s?)?$/i;
export function faultOf(d: Device): string | null {
  const r = d.readings.find(x => WRONG.test(x.value) || (/^(fault|faults|error|problem|dock)$/i.test(x.label) && !NOTHING.test(x.value))
    || (/^battery( level)?$/i.test(x.label) && (/^low$/i.test(x.value) || (/^\d+(\.\d+)? ?%$/.test(x.value) && parseFloat(x.value) <= 15))));
  return r ? `${r.label} ${r.value}` : null;
}

// When a dashboard card counts on its page's button: auto (whatever is on, wants attention or is wrong), when it is on,
// when it is off, when it is offline, or never
export const ALERT_RULES = [
  { value: "auto", label: "On, open, detected or something wrong" },
  { value: "on", label: "When it is on or open" },
  { value: "off", label: "When it is off" },
  { value: "offline", label: "When it goes offline" },
  { value: "never", label: "Never" },
] as const;
export type AlertRule = (typeof ALERT_RULES)[number]["value"];

export function alerting(d: Device | undefined, rule: AlertRule): boolean {
  if (!d || rule === "never") return false;
  if (rule === "offline") return !d.online;
  if (!d.online) return false;
  const attention = trackedOf(d).some(r => attentionOf(r) === true);
  if (rule === "on") return isOn(d) || attention || trackedOf(d).some(r => r.quiet && /open/i.test(r.value));
  if (rule === "off") return powerSwitchesOf(d).length > 0 && !isOn(d);
  return attention || (d.kind === "light" && isOn(d));
}

// The first buttons of a remote or a vacuum, as its cards have them
export const firstButtons = (d: Device) => d.controls.filter(c => c.type === "button" && !c.key.startsWith("sys:")).slice(0, 4);

// The value as shown: device units ÷ 10^scale, with the unit
export function shownValue(c: Extract<DeviceControl, { type: "number" }>, v: number | null) {
  if (v === null) return "—";
  return `${Math.round(v / 10 ** (c.scale ?? 0) * 1000) / 1000}${c.unit ? ` ${c.unit}` : ""}`;
}
