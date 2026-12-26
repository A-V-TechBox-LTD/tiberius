// Shared by the server and the page (no Node imports): the file of Configuration → Settings → Backup. Readable JSON: the zones, areas,
// scenes, flows, dashboards and floorplans as they are saved, with their own numbers, and under "uses" the name of everything those
// numbers stand for, so that another Tiberius can find its own. Never a password, key or token.
import { z } from "zod";
import { areaInput } from "@/lib/location/area-types";
import { zoneInput } from "@/lib/location/zone-types";
import { flowInput, type FlowGraph } from "@/lib/automations/flow-types";
import { sceneInput } from "@/lib/automations/scene-input";
import type { SceneAction } from "@/lib/automations/scene-types";
import { floorplan, planName } from "@/lib/floorplan/types";
import { PEOPLE, gridLayout, type Card, type EntityRef } from "@/lib/dashboards/types";

export const KINDS = ["zones", "areas", "scenes", "flows", "dashboards", "floorplans"] as const;   // in the order they are imported
export type Kind = (typeof KINDS)[number];
export const KIND_NAMES: Record<Kind, string> = { zones: "Zones", areas: "Areas", scenes: "Scenes", flows: "Flows", dashboards: "Dashboards", floorplans: "Floorplans" };
export type Taken = Record<Kind, number[]>;

const id = z.number().int().positive();
const named = z.array(z.object({ id, name: z.string().max(255) })).max(2000).default([]);

// Each thing is read by itself: one that is wrong doesn't spoil the file
export const ITEMS = {
  zones: zoneInput.extend({ id }),
  areas: areaInput.extend({ id, devices: z.array(z.string().regex(/^\d+:.{1,100}$/)).max(2000) }),
  scenes: sceneInput.extend({ id }),
  flows: flowInput.extend({ id }),
  dashboards: gridLayout.extend({ id, name: z.string().trim().min(1).max(100) }),
  floorplans: floorplan.extend({ id, name: planName }),
} satisfies Record<Kind, z.ZodType>;

export const usesSchema = z.object({
  integrations: z.array(z.object({ id, name: z.string().max(255), provider: z.string().max(32) })).max(500).default([]),
  devices: z.array(z.object({ integration: id, id: z.string().min(1).max(100), name: z.string().max(255) })).max(10_000).default([]),
  people: named, zones: named, areas: named, scenes: named, flows: named, floorplans: named,
});
export type Uses = z.infer<typeof usesSchema>;

const list = z.array(z.unknown()).max(2000).default([]);
export const fileSchema = z.object({
  format: z.literal("tiberius"), version: z.number().int().positive(), exported: z.string().max(40).optional(),
  uses: usesSchema.prefault({}),
  zones: list, areas: list, scenes: list, flows: list, dashboards: list, floorplans: list,
  images: z.array(z.object({ id, dashboard: z.number().int().nonnegative(), data: z.string().max(8_000_000) })).max(500).default([]),   // the pictures on dashboards (base64); dashboard 0: on a floorplan
});
export const VERSION = 1;

export interface Item {
  zones: z.infer<typeof ITEMS.zones>;
  areas: z.infer<typeof ITEMS.areas>;
  scenes: z.infer<typeof ITEMS.scenes>;
  flows: Omit<z.infer<typeof ITEMS.flows>, "graph"> & { graph: FlowGraph };
  dashboards: z.infer<typeof ITEMS.dashboards>;
  floorplans: z.infer<typeof ITEMS.floorplans>;
}

// Everything an item refers to, one by one: what `to` answers takes its place
export interface To {
  device: (integrationId: number, deviceId: string, name?: string) => { integrationId: number; deviceId: string };
  integration: (id: number) => number;
  person: (id: number) => number;
  zone: (id: number) => number;
  area: (id: number) => number;
  scene: (id: number) => number;
  flow: (id: number) => number;
  plan: (id: number) => number;
  image: (id: number) => number | undefined;
}

const entity = (r: EntityRef, to: To): EntityRef => r.integrationId === PEOPLE ? { ...r, deviceId: String(to.person(Number(r.deviceId))) } : { ...r, ...to.device(r.integrationId, r.deviceId) };
const key = (k: string, to: To) => { const at = k.indexOf(":"), d = to.device(Number(k.slice(0, at)), k.slice(at + 1)); return `${d.integrationId}:${d.deviceId}`; };

function rewriteCard(c: Card, to: To): Card {
  return {
    ...c,
    ...(c.entity ? { entity: entity(c.entity, to) } : {}), ...(c.current ? { current: entity(c.current, to) } : {}), ...(c.graphOf ? { graphOf: entity(c.graphOf, to) } : {}),
    ...(c.entities ? { entities: c.entities.map(r => entity(r, to)) } : {}), ...(c.badges ? { badges: c.badges.map(b => ({ ...b, entity: entity(b.entity, to) })) } : {}),
    ...(c.sceneId ? { sceneId: to.scene(c.sceneId) } : {}), ...(c.planId ? { planId: to.plan(c.planId) } : {}), ...(c.imageId ? { imageId: to.image(c.imageId) } : {}),
  };
}

function rewriteParams(p: Record<string, unknown>, to: To) {
  const next = { ...p };
  if (typeof p.device === "string") next.device = key(p.device, to);
  if (typeof p.broker === "number") next.broker = to.integration(p.broker);
  if (p.person) next.person = to.person(Number(p.person));   // 0: anyone
  if (p.zone) next.zone = to.zone(Number(p.zone));
  if (p.area) next.area = to.area(Number(p.area));
  if (p.scene) next.scene = to.scene(Number(p.scene));
  if (p.flow) next.flow = to.flow(Number(p.flow));           // 0: this flow
  return next;
}

export const REWRITE: { [K in Kind]: (item: Item[K], to: To) => Item[K] } = {
  zones: z => z,
  areas: (a, to) => ({ ...a, devices: a.devices.map(k => key(k, to)) }),
  scenes: (s, to) => ({ ...s, actions: s.actions.map((x: SceneAction) => ({ ...x, ...to.device(x.integrationId, x.deviceId, x.deviceName) })) }),
  flows: (f, to) => ({ ...f, graph: { ...f.graph, cards: f.graph.cards.map(c => ({ ...c, params: rewriteParams(c.params, to) })) } }),
  dashboards: (d, to) => ({ ...d, pages: d.pages.map(p => ({ ...p, cards: p.cards.map(c => rewriteCard(c, to)) })) }),
  floorplans: (p, to) => ({
    ...p, imageId: p.imageId && (to.image(p.imageId) ?? null), sketch: p.sketch && to.image(p.sketch),
    items: p.items.map(i => ({ ...i, ...(i.entity ? { entity: entity(i.entity, to) } : {}), ...(i.sceneId ? { sceneId: to.scene(i.sceneId) } : {}), ...(typeof i.light === "number" ? { light: to.image(i.light) } : {}), ...(i.drawn ? { drawn: to.image(i.drawn) } : {}) })),
  }),
};

// What the page shows before an import. there: one with that name is here already; lost: things it uses that aren't here
export interface PreviewItem { id: number; name: string; there: boolean; lost: string[] }
export interface Preview {
  exported?: string;
  items: Record<Kind, PreviewItem[]>;
  integrations: { name: string; provider: string }[];   // used by the file, not here
  bad: string[];                                         // couldn't be read
}
