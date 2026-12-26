import { attentionOf, isLight, powerSwitchesOf, trackedOf } from "@/lib/integrations/state";
import type { Resolved } from "./entities";

// By what it is: a door open or closed, a light, a temperature, a battery… (a key of ICONS)
export function defaultIcon(r: Resolved): string {
  const d = r.entry?.device;
  const words = `${r.reading?.key ?? ""} ${r.reading?.label ?? ""} ${r.control?.key ?? ""} ${r.control?.label ?? ""}`.toLowerCase();
  if (/door|window|contact/.test(words)) return r.attention ? "dooropen" : "door";
  // On and off is what the device is, not a reading of its power: a relay that switches a light is a light
  if (d && !r.reading && (!r.control || powerSwitchesOf(d).some(c => c.key === r.control!.key))) {
    if (isLight(d, r.control?.label)) return "lightbulb";
    if (r.control && ["plug", "switch"].includes(d.kind)) return d.kind === "plug" ? "socket" : "power";
  }
  if (/temp/.test(words)) return "thermometer";
  if (/humid/.test(words)) return "droplets";
  if (/battery/.test(words)) return "battery";
  if (/power|energy|current|voltage/.test(words)) return "zap";
  if (/motion|occupan|presence|person/.test(words)) return "radar";
  if (/siren|alarm/.test(words)) return "siren";
  if (/wi-?fi|signal|rssi/.test(words)) return "wifi";
  if (/rain/.test(words)) return "umbrella";
  if (/wind|gust/.test(words)) return "wind";
  if (/bright|sun|uv index/.test(words)) return "sun";
  if (/position|percent/.test(words)) return "blinds";
  if (!d) return "box";
  if (d.weather) return "cloudsun";
  if (!r.reading && !r.control) {   // the whole device: the same icon as on its card (DeviceIcon)
    const states = trackedOf(d), door = states.find(x => /door|window|contact/i.test(`${x.key} ${x.label}`));
    if (door) return attentionOf(door) ? "dooropen" : "door";
    if (d.kind === "sensor" && !states.some(x => attentionOf(x) !== null) && d.readings.some(x => /temperature/i.test(x.label) && !/device|cpu|chip/i.test(x.label))) return "thermometer";
  }
  if (d.kind === "cover") return /garage|γκαράζ/i.test(d.name) ? "garage" : /\bgate\b/i.test(d.name) ? "gate" : /\bdoor\b/i.test(d.name) ? "door" : "blinds";
  return ({ light: "lightbulb", plug: "socket", switch: "power", sensor: "radar", camera: "cctv", remote: "radio", vacuum: "bot", media: "music", display: "tv", network: "router", person: "user", other: "box" } as const)[d.kind];
}
