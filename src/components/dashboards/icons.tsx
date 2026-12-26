// The icons a card can wear (its icon picker), and the one it wears by default: by what the entity is
import {
  Activity, AirVent, Armchair, Bath, BatteryMedium, BedDouble, Bell, Blinds, Bot, Box, Camera, Car, Cctv, CloudSun, Coffee, CookingPot,
  DoorClosed, DoorOpen, Droplets, EvCharger, Fan, Fence, Fish, Flame, Gamepad2, Gauge, Heater, House, Lamp, LampCeiling, LampDesk, LampFloor, LampWallDown, Laptop, Leaf, Lightbulb, Lock, LockOpen, Microwave, Monitor, Moon,
  Music, Palette, Plug, Power, Printer, Radar, Radio, Refrigerator, Router, ShieldCheck, ShowerHead, Siren, Sofa, Sparkles, Speaker, Spotlight, Sprout, Sun, Thermometer, ThermometerSun, Toilet, TreePine, Tv, Umbrella, UserRound, UsersRound,
  Video, Warehouse, WashingMachine, Waves, Wifi, Wind, Zap,
} from "lucide-react";
import { BlindsOpen, SocketEu, SocketUk } from "@/components/icons";
import { isOpenCover } from "@/lib/integrations/state";
import { defaultIcon } from "@/lib/dashboards/default-icon";
import type { Resolved } from "@/lib/dashboards/entities";
import type { DeviceKind } from "@/lib/integrations/types";
import { cn } from "@/lib/utils";

export const ICONS: Record<string, React.ElementType> = {
  lightbulb: Lightbulb, lamp: Lamp, ceiling: LampCeiling, desklamp: LampDesk, floorlamp: LampFloor, walllamp: LampWallDown, spotlight: Spotlight,
  socket: SocketUk, socketeu: SocketEu, plug: Plug, power: Power, zap: Zap, fan: Fan, airvent: AirVent, heater: Heater,
  flame: Flame, thermometer: Thermometer, thermosun: ThermometerSun, droplets: Droplets, wind: Wind, sun: Sun, cloudsun: CloudSun, moon: Moon, umbrella: Umbrella,
  blinds: Blinds, door: DoorClosed, dooropen: DoorOpen, garage: Warehouse, gate: Fence, lock: Lock, unlock: LockOpen, shield: ShieldCheck, siren: Siren, bell: Bell,
  radar: Radar, cctv: Cctv, camera: Camera, video: Video, tv: Tv, monitor: Monitor, laptop: Laptop, printer: Printer, gamepad: Gamepad2, music: Music, speaker: Speaker, radio: Radio, wifi: Wifi, router: Router, battery: BatteryMedium,
  gauge: Gauge, activity: Activity, bot: Bot, car: Car, house: House, sofa: Sofa, armchair: Armchair, bed: BedDouble, bath: Bath,
  kitchen: CookingPot, coffee: Coffee, microwave: Microwave, fridge: Refrigerator, washer: WashingMachine, shower: ShowerHead, toilet: Toilet, water: Waves,
  charger: EvCharger, aquarium: Fish, plant: Sprout, tree: TreePine, leaf: Leaf, sparkles: Sparkles, palette: Palette, user: UserRound, users: UsersRound, box: Box,
};

// Cards saved while these two were in the list twice
const OLD: Record<string, string> = { UserRound: "user", UsersRound: "users" };

// The first icons offered for a card, by the kind of device
const COMMON = ["lightbulb", "lamp", "socket", "power", "thermometer", "house", "sofa", "bed"];
const LIKELY: Partial<Record<DeviceKind, string[]>> = {
  cover: ["blinds", "garage", "gate", "door", "umbrella", "house", "sofa", "bed"], light: ["lightbulb", "ceiling", "lamp", "desklamp", "floorlamp", "walllamp", "spotlight"],
  plug: ["socket", "lightbulb", "tv", "coffee", "washer", "fridge", "fan"], switch: ["lightbulb", "ceiling", "socket", "power", "fan", "heater", "garage"], sensor: ["thermometer", "droplets", "door", "radar", "gauge", "battery", "leaf"],
  network: ["router", "wifi", "tv", "power", "plug", "house"], person: ["user", "users", "house", "car", "bed", "sofa"], camera: ["cctv", "camera", "video", "shield", "car", "door", "house"], media: ["music", "radio", "tv", "sofa", "bed", "kitchen", "house"],
};
export const likelyIcons = (r: Resolved) => (r.entry && LIKELY[r.entry.device.kind]) ?? COMMON;

// What it wears while it is open
const OPEN: Record<string, string> = { blinds: "blindsopen", door: "dooropen", lock: "unlock" };
const ALL: Record<string, React.ElementType> = { ...ICONS, blindsopen: BlindsOpen };

// Its icon as it is now: blinds drawn up, a door open, a bulb filled with light
export function CardIcon({ icon, resolved: r, className }: { icon?: string; resolved: Resolved; className?: string }) {
  const own = icon && (OLD[icon] ?? icon), key = own && ICONS[own] ? own : defaultIcon(r);
  const open = r.entry?.device.kind === "cover" ? isOpenCover(r.entry.device) : r.online && r.attention === true;
  const Icon = ALL[(open && OPEN[key]) || key];
  return <Icon className={cn(className, key === "lightbulb" && r.online && r.on && "fill-current")} aria-hidden />;
}
