import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { reloadFlowsSurely } from "@/lib/automations/engine";
import { describeError } from "@/lib/errors";
import { db } from "@/lib/db";
import { areas, dashboard_images, dashboards, device_areas, floorplans, flows, people_zones, scenes, users, zones } from "@/lib/db/schema";
import { IMAGE_MAX, imageType, newToken, stored } from "@/lib/dashboards/store";
import { loadAllDevices } from "@/lib/integrations";
import { providerInfo, type IntegrationDevices } from "@/lib/integrations/types";
import { planImagesOf } from "@/lib/floorplan/store";
import { EMPTY_PLAN, floorplan, planImages } from "@/lib/floorplan/types";
import { dashboardChanged, floorplanChanged } from "@/lib/live";
import { learnZone, peopleChanged } from "@/lib/location/people";
import { everything, signInName } from "./export";
import { ITEMS, KINDS, REWRITE, VERSION, fileSchema, type Item, type Kind, type Preview, type PreviewItem, type Taken, type To, type Uses } from "./file";

type Items = { [K in Kind]: Item[K][] };
export interface FileRead { items: Items; uses: Uses; images: z.infer<typeof fileSchema>["images"]; exported?: string; bad: string[] }

// The file, or what is wrong with it
export function readFile(raw: unknown): FileRead | string {
  const f = fileSchema.safeParse(raw);
  if (!f.success) return (raw as { format?: unknown } | null)?.format === "tiberius" ? "This file is damaged" : "This isn't a file exported from Tiberius";
  if (f.data.version > VERSION) return "This file is from a newer Tiberius. Update this one first";
  const bad: string[] = [];
  const items = Object.fromEntries(KINDS.map(k => [k, f.data[k].flatMap(x => {
    const item = ITEMS[k].safeParse(x);
    if (!item.success) bad.push(String((x as { name?: unknown } | null)?.name ?? k).slice(0, 100));
    return item.success ? [item.data] : [];
  })])) as unknown as Items;
  return { items, uses: f.data.uses, images: f.data.images, exported: f.data.exported, bad };
}

// What isn't here gets a number nothing ever has: the card or the flow is kept and says so, until something else is chosen
const NOWHERE = 2_000_000_000;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

interface World { groups: IntegrationDevices[]; here: Items; people: { id: number; name: string }[] }
async function world(): Promise<World> {
  const [groups, here, all] = await Promise.all([loadAllDevices(), everything(), db.select().from(users)]);
  return { groups, here, people: all.map(u => ({ id: u.id, name: signInName(u) })) };
}

// Each of the file's integrations with the one here: by its name, by the devices it has, or the only one of its kind
function matchIntegrations(uses: Uses, groups: IntegrationDevices[]) {
  const found = new Map<number, IntegrationDevices>(), taken = new Set<IntegrationDevices>();
  const free = (provider: string) => groups.filter(g => g.integration.provider === provider && !taken.has(g));
  const take = (id: number, g?: IntegrationDevices) => { if (g) { found.set(id, g); taken.add(g); } };
  const left = () => uses.integrations.filter(i => !found.has(i.id));
  for (const i of left()) {
    const own = new Set(uses.devices.filter(d => d.integration === i.id).map(d => d.id));
    const shared = (g: IntegrationDevices) => g.devices.filter(d => own.has(d.id)).length;
    // "camera" is the device of every Reolink camera: it doesn't tell them apart
    const sure = free(i.provider).filter(g => g.devices.some(d => own.has(d.id) && d.id.length > 8));
    take(i.id, sure.sort((a, b) => shared(b) - shared(a))[0]);
  }
  for (const i of left()) take(i.id, free(i.provider).find(g => same(g.integration.name, i.name)));
  for (const i of left()) { const g = free(i.provider); if (g.length === 1 && left().filter(x => x.provider === i.provider).length === 1) take(i.id, g[0]); }
  return found;
}

// The thing here that an imported one stands for: Home is Home whatever its name
function matchItems(file: FileRead, here: Items) {
  const pairs = Object.fromEntries(KINDS.map(k => [k, new Map<number, number>()])) as Record<Kind, Map<number, number>>;
  for (const k of KINDS) {
    const free = [...here[k]] as { id: number; name: string; home?: boolean }[];
    const take = (id: number, at: number) => { if (at >= 0) pairs[k].set(id, free.splice(at, 1)[0].id); };
    const list = file.items[k] as { id: number; name: string; home?: boolean }[];
    for (const x of list) if (x.home) take(x.id, free.findIndex(y => y.home));
    for (const x of list) if (!pairs[k].has(x.id)) take(x.id, free.findIndex(y => same(y.name, x.name)));
  }
  return pairs;
}

// Finds what an item refers to here. ids: what the imported things themselves became
function resolver(file: FileRead, w: World, pairs: ReturnType<typeof matchItems>, ids: Record<Exclude<Kind, "dashboards">, Map<number, number>>, lost: Set<string>): To {
  const matched = matchIntegrations(file.uses, w.groups);
  const nameOf = (list: { id: number; name: string }[], id: number) => list.find(x => x.id === id)?.name;
  const missing = (what: string) => { lost.add(what); return NOWHERE; };
  const integration = (id: number) => matched.get(id)?.integration.id ?? missing(nameOf(file.uses.integrations, id) ?? "an integration");
  const item = (k: "zones" | "areas" | "scenes" | "flows" | "floorplans", word: string) => (id: number) => {
    const name = nameOf(file.uses[k], id);
    return ids[k].get(id) ?? pairs[k].get(id) ?? (name === undefined ? undefined : (w.here[k] as { id: number; name: string }[]).find(x => same(x.name, name))?.id) ?? missing(name ? `${word} ${name}` : `${word === "area" ? "an" : "a"} ${word}`);
  };
  return {
    integration,
    device: (integrationId, deviceId) => {
      const g = matched.get(integrationId), name = file.uses.devices.find(d => d.integration === integrationId && d.id === deviceId)?.name;
      if (!g) { lost.add(name ?? nameOf(file.uses.integrations, integrationId) ?? "a device"); return { integrationId: NOWHERE, deviceId }; }
      const own = { integrationId: g.integration.id, deviceId };
      if (g.devices.some(d => d.id === deviceId)) return own;
      // Added anew there, a device can have another id: the only one with its name
      const named = name ? g.devices.filter(d => same(d.name, name)) : [];
      if (named.length === 1) return { ...own, deviceId: named[0].id };
      if (!g.error) lost.add(name ?? "a device");   // an integration that doesn't answer now can't tell
      return own;
    },
    person: id => { const name = nameOf(file.uses.people, id); return w.people.find(p => name !== undefined && same(p.name, name))?.id ?? missing(name ?? "a person"); },
    zone: item("zones", "zone"), area: item("areas", "area"), scene: item("scenes", "scene"), flow: item("flows", "flow"), plan: item("floorplans", "floorplan"),
    image: () => undefined,
  };
}

const rewrite = <K extends Kind>(k: K, item: Item[K], to: To) => REWRITE[k](item, to);

export async function preview(file: FileRead): Promise<Preview> {
  const w = await world(), pairs = matchItems(file, w.here);
  // Everything in the file counts as here: most of it will be
  const all = Object.fromEntries(KINDS.map(k => [k, new Map((file.items[k] as { id: number }[]).map(x => [x.id, x.id]))])) as Record<Kind, Map<number, number>>;
  const items = Object.fromEntries(KINDS.map(k => [k, (file.items[k] as Item[Kind][]).map((x): PreviewItem => {
    const lost = new Set<string>();
    rewrite(k, x as never, resolver(file, w, pairs, all, lost));
    return { id: x.id, name: x.name, there: pairs[k].has(x.id), lost: [...lost] };
  })])) as Record<Kind, PreviewItem[]>;
  const matched = matchIntegrations(file.uses, w.groups);
  return { exported: file.exported, items, bad: file.bad, integrations: file.uses.integrations.filter(i => !matched.has(i.id)).map(i => ({ name: i.name, provider: providerInfo(i.provider)?.label ?? i.provider })) };
}

// Imports what was chosen: what is here already by that name is replaced, everything else is added. All of it or nothing
export async function importFile(file: FileRead, take: Taken) {
  const w = await world(), pairs = matchItems(file, w.here);
  const items = Object.fromEntries(KINDS.map(k => [k, (file.items[k] as { id: number }[]).filter(x => take[k].includes(x.id))])) as unknown as Items;
  const ids = Object.fromEntries(KINDS.map(k => [k, new Map<number, number>()])) as Record<Kind, Map<number, number>>;
  const off: string[] = [], now = () => new Date();
  let replaced = 0;
  const was = (k: Kind, id: number) => { const own = pairs[k].get(id); if (own) replaced++; return own; };

  await db.transaction(async tx => {
    for (const { id, ...z } of items.zones) {
      const own = was("zones", id);
      if (z.home) await tx.update(zones).set({ home: false }).where(eq(zones.home, true));   // only one Home
      if (own) {
        await tx.update(zones).set(z).where(eq(zones.id, own));
        await tx.delete(people_zones).where(eq(people_zones.zoneId, own));   // who is in it is learned anew
      }
      ids.zones.set(id, own ?? (await tx.insert(zones).values(z))[0].insertId);
    }
    for (const a of items.areas) {
      const own = was("areas", a.id), row = { name: a.name, icon: a.icon };
      if (own) await tx.update(areas).set(row).where(eq(areas.id, own));
      ids.areas.set(a.id, own ?? (await tx.insert(areas).values(row))[0].insertId);
    }
    for (const s of items.scenes) ids.scenes.set(s.id, was("scenes", s.id) ?? (await tx.insert(scenes).values({ name: s.name, icon: s.icon, actions: "[]", updatedAt: now() }))[0].insertId);
    // Flows can start one another: each has its number before any is written
    for (const f of items.flows) ids.flows.set(f.id, was("flows", f.id) ?? (await tx.insert(flows).values({ name: f.name, enabled: false, graph: JSON.stringify({ cards: [], wires: [] }), updatedAt: now() }))[0].insertId);

    for (const p of items.floorplans) ids.floorplans.set(p.id, was("floorplans", p.id) ?? (await tx.insert(floorplans).values({ name: p.name, plan: JSON.stringify(EMPTY_PLAN), updatedAt: now() }))[0].insertId);

    const lost = new Set<string>(), to = resolver(file, w, pairs, ids, lost);
    for (const a of items.areas) {
      const areaId = ids.areas.get(a.id)!;
      await tx.delete(device_areas).where(eq(device_areas.areaId, areaId));
      for (const k of new Set(rewrite("areas", a, to).devices)) {
        const integrationId = Number(k.slice(0, k.indexOf(":"))), deviceId = k.slice(k.indexOf(":") + 1);
        if (integrationId === NOWHERE) continue;
        await tx.delete(device_areas).where(and(eq(device_areas.integrationId, integrationId), eq(device_areas.deviceId, deviceId)));   // a device is in one area
        await tx.insert(device_areas).values({ integrationId, deviceId, areaId });
      }
    }
    for (const s of items.scenes) {
      const { name, icon, actions } = rewrite("scenes", s, to);
      await tx.update(scenes).set({ name, icon, actions: JSON.stringify(actions), updatedAt: now() }).where(eq(scenes.id, ids.scenes.get(s.id)!));
    }
    for (const f of items.flows) {
      lost.clear();
      const { name, enabled, graph } = rewrite("flows", f, to);
      if (enabled && lost.size) off.push(name);
      await tx.update(flows).set({ name, enabled: enabled && !lost.size, graph: JSON.stringify(graph), updatedAt: now() }).where(eq(flows.id, ids.flows.get(f.id)!));
    }
    const addImages = async (dashboardId: number, own: (i: FileRead["images"][number]) => boolean) => {
      const added = new Map<number, number>();
      for (const i of file.images.filter(own)) {
        const data = Buffer.from(i.data, "base64"), type = imageType(data);
        if (type && data.length <= IMAGE_MAX) added.set(i.id, (await tx.insert(dashboard_images).values({ dashboardId, type, data: data.toString("base64"), createdAt: now() }))[0].insertId);
      }
      return added;
    };
    for (const d of items.dashboards) {
      const own = was("dashboards", d.id);
      const id = own ?? (await tx.insert(dashboards).values({ name: d.name, token: newToken(), layout: "{}", updatedAt: now() }))[0].insertId;
      ids.dashboards.set(d.id, id);
      const images = await addImages(id, i => i.dashboard === d.id);
      const { pages, bar } = rewrite("dashboards", d, { ...to, image: x => images.get(x) });
      await tx.update(dashboards).set({ name: d.name, layout: stored({ pages, ...(bar === false ? { bar } : {}) }), updatedAt: now() }).where(eq(dashboards.id, id));
    }
    for (const p of items.floorplans) {
      const id = ids.floorplans.get(p.id)!, mine = planImages(p);
      const images = await addImages(planImagesOf(id), i => i.dashboard === 0 && mine.includes(i.id));
      const plan = floorplan.parse(rewrite("floorplans", p, { ...to, image: x => images.get(x) }));
      await tx.update(floorplans).set({ name: p.name, plan: JSON.stringify(plan), updatedAt: now() }).where(eq(floorplans.id, id));
    }
  });

  // It is all saved: nothing from here on makes the import fail
  await reloadFlowsSurely();
  for (const id of ids.zones.values()) await learnZone(id).catch(err => console.error(`[transfer] zone ${id}: ${describeError(err)}`));
  if (ids.zones.size) peopleChanged();
  for (const id of ids.dashboards.values()) dashboardChanged(id);
  if (items.floorplans.length) floorplanChanged();
  return { imported: KINDS.reduce((n, k) => n + items[k].length, 0), replaced, off };
}
