// Shared by the server and the pages (no Node imports): a floorplan, one picture with the devices and scenes placed
// on it. Made in Management → Floorplans; a dashboard's Floorplan card shows one of them.
import { z } from "zod";
import { isLight, powerSwitchesOf } from "@/lib/integrations/state";
import type { Resolved } from "@/lib/dashboards/entities";
import { switchOf } from "@/lib/dashboards/styles";
import { entityRef, type EntityRef } from "@/lib/dashboards/types";
import { home } from "./home";

export const MAX_PLACED = 200;
const percent = z.number().min(0).max(100), id = z.number().int().positive();

// A device (or one of its outlets) or a scene, where it is on the picture (percent from its left and top).
// press: what a press does, when it isn't what is usual for it (pressOf). light: what is lit while a light is on: a picture
// of the same plan with that light on, or nothing ("none"); left out, a glow around it, or on a home drawn in 3D its own light
// (drawn: the picture of what it adds, made by the page)
export const placed = z.object({
  id: z.string().min(1).max(40),
  entity: entityRef.optional(), sceneId: id.optional(),
  x: percent, y: percent,
  press: z.enum(["switch", "menu"]).optional(),
  icon: z.string().max(40).optional(),   // a key of ICONS; none: by what it is
  light: z.union([z.literal("none"), id]).optional(), drawn: id.optional(),
}).refine(p => !p.entity !== !p.sceneId, "A device or a scene");
export type Placed = z.infer<typeof placed>;

// ratio: the picture's width by its height, so that its place is known before it has loaded. home: what the picture was drawn from,
// when the AI made it (assistant.ts). sketch: the picture the household gave the AI
export const floorplan = z.object({ imageId: id.nullable(), ratio: z.number().min(0.05).max(20), items: z.array(placed).max(MAX_PLACED), home: home.optional(), sketch: id.optional() });
export type Floorplan = z.infer<typeof floorplan>;
export const planName = z.string().trim().min(1).max(100);
// number: its place in the list, which is its page's address
// drawn: told to a wall screen instead of the home itself
export type SavedPlan = Floorplan & { id: number; number: number; name: string; drawn?: boolean };
export const EMPTY_PLAN: Floorplan = { imageId: null, ratio: 1.5, items: [] };

export const planImages = (p: Floorplan) => [p.imageId, p.sketch, ...p.items.flatMap(i => [i.light, i.drawn])].filter(x => typeof x === "number");

// Whether what is placed is a light (that is on): also a relay named after one, or one given a light's icon
const LAMPS = ["lightbulb", "lamp", "ceiling", "desklamp", "floorlamp", "walllamp", "spotlight"];
export const isLamp = (r: Resolved, icon?: string) => !!r.entry && (isLight(r.entry.device, r.control?.label) || (r.on !== null && !!icon && LAMPS.includes(icon)));
export const isLit = (r: Resolved, icon?: string) => r.online && r.on === true && isLamp(r, icon);

// What a press does: a scene or a single button runs, a light or an outlet is switched, all else opens its menu. A garage
// door has a switch too, but one touch must not open it unless that was chosen
export function pressOf(item: Placed, r: Resolved): "scene" | "button" | "switch" | "menu" {
  if (item.sceneId) return "scene";
  if (r.control?.type === "button") return "button";
  if (!switchOf(r)) return "menu";
  return item.press ?? (r.entry!.device.kind === "cover" ? "menu" : "switch");
}

// What a device puts in the list of what can be placed: itself, or each of its outlets
export function placesOf(ref: EntityRef, r: Resolved): EntityRef[] {
  const switches = r.entry ? powerSwitchesOf(r.entry.device) : [];
  return switches.length > 1 ? switches.map(s => ({ ...ref, control: s.key })) : [ref];
}
