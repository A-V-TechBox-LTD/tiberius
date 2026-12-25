// The icons a card can wear (its icon picker), and the one it wears by default: by what the entity is
import {
  Activity, AirVent, Armchair, Bath, BatteryMedium, BedDouble, Bell, Blinds, Bot, Box, Camera, Car, Cctv, CloudSun, CookingPot,
  DoorClosed, DoorOpen, Droplets, Fan, Flame, Gauge, Heater, House, Lamp, LampCeiling, Leaf, Lightbulb, Lock, LockOpen, Moon,
  Music, Palette, Plug, Power, Radar, Radio, Router, ShieldCheck, Siren, Sofa, Sparkles, Sun, Thermometer, ThermometerSun, Tv, Umbrella, UserRound, UsersRound,
  Video, Wifi, Wind, Zap,
} from "lucide-react";
import { attentionOf, trackedOf } from "@/lib/integrations/state";
import type { Resolved } from "@/lib/dashboards/entities";
import type { DeviceKind } from "@/lib/integrations/types";

export const ICONS: Record<string, React.ElementType> = {
  lightbulb: Lightbulb, lamp: Lamp, ceiling: LampCeiling, power: Power, plug: Plug, zap: Zap, fan: Fan, airvent: AirVent, heater: Heater,
  flame: Flame, thermometer: Thermometer, thermosun: ThermometerSun, droplets: Droplets, wind: Wind, sun: Sun, cloudsun: CloudSun, moon: Moon, umbrella: Umbrella,
  blinds: Blinds, door: DoorClosed, dooropen: DoorOpen, lock: Lock, unlock: LockOpen, shield: ShieldCheck, siren: Siren, bell: Bell,
  radar: Radar, cctv: Cctv, camera: Camera, video: Video, tv: Tv, music: Music, radio: Radio, wifi: Wifi, router: Router, battery: BatteryMedium,
  gauge: Gauge, activity: Activity, bot: Bot, car: Car, house: House, sofa: Sofa, armchair: Armchair, bed: BedDouble, bath: Bath,
  kitchen: CookingPot, leaf: Leaf, sparkles: Sparkles, palette: Palette, user: UserRound, users: UsersRound, box: Box,
};

// Cards saved while these two were in the list twice
const OLD: Record<string, string> = { UserRound: "user", UsersRound: "users" };

// The first icons offered for a card, by the kind of device
const COMMON = ["lightbulb", "lamp", "plug", "power", "thermometer", "house", "sofa", "bed"];
const LIKELY: Partial<Record<DeviceKind, string[]>> = {
  cover: ["blinds", "sun", "umbrella", "door", "house", "sofa", "bed"], light: ["lightbulb", "lamp", "ceiling", "sun", "sofa", "bed", "kitchen"],
  plug: ["plug", "power", "zap", "lamp", "tv", "fan", "heater"], sensor: ["thermometer", "droplets", "door", "radar", "gauge", "battery", "leaf"],
  network: ["router", "wifi", "tv", "power", "plug", "house"], person: ["user", "users", "house", "car", "bed", "sofa"], camera: ["cctv", "camera", "video", "shield", "car", "door", "house"], media: ["music", "radio", "tv", "sofa", "bed", "kitchen", "house"],
};
export const likelyIcons = (r: Resolved) => (r.entry && LIKELY[r.entry.device.kind]) ?? COMMON;

// By what it is: a door open or closed, a light, a temperature, a battery… (a key of ICONS)
export function defaultIcon(r: Resolved): string {
  const d = r.entry?.device;
  const words = `${r.reading?.key ?? ""} ${r.reading?.label ?? ""} ${r.control?.key ?? ""} ${r.control?.label ?? ""}`.toLowerCase();
  if (/door|window|contact/.test(words)) return r.attention ? "dooropen" : "door";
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
  return ({ light: "lightbulb", plug: "plug", switch: "power", cover: "blinds", sensor: "radar", camera: "cctv", remote: "radio", vacuum: "bot", media: "music", display: "tv", network: "router", person: "user", other: "box" } as const)[d.kind];
}

export function CardIcon({ icon, resolved, className }: { icon?: string; resolved: Resolved; className?: string }) {
  const own = icon && (OLD[icon] ?? icon);
  const Icon = ICONS[own && ICONS[own] ? own : defaultIcon(resolved)];
  return <Icon className={className} aria-hidden />;
}
