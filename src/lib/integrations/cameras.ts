import { and, asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { ai_talks, dashboards, device_areas, device_events, device_states, flows, integrations, sample_series, scenes } from "@/lib/db/schema";
import { decrypt, encrypt } from "@/lib/encryption";
import { shared } from "@/lib/shared";
import { createIntegration, getIntegration, listIntegrations, updateIntegration, type EsphomeDevice, type Integration, type RtspCamera } from "./store";
import { providerInfo } from "./types";

// Cameras, and ESPHome devices, by their address are the devices of one integration, however many there are: the first makes
// it, the others join it

const NAME = providerInfo("rtsp")!.label;
const MOST = 100;
const REMEMBERED = [device_states, device_events, device_areas, sample_series] as const;

// One change at a time: two saved at once would undo each other
const turn = shared("cameras turn", () => ({ last: Promise.resolve() as Promise<unknown> }));
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const run = turn.last.catch(() => {}).then(job);
  turn.last = run;
  return run;
}

const newId = (letter: string) => `${letter}${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36).padStart(2, "0")}`;

export const addCamera = (camera: Omit<RtspCamera, "id">) => inTurn(async () => {
  const i = (await listIntegrations()).find(x => x.config.provider === "rtsp"), added = { id: newId("c"), ...camera };
  if (i?.config.provider !== "rtsp") return { id: await createIntegration(NAME, { provider: "rtsp", method: "local", cameras: [added] }), camera: added };
  if (i.config.cameras.length >= MOST) throw new Error(`There is room for ${MOST} cameras`);
  await updateIntegration(i.id, { config: { ...i.config, cameras: [...i.config.cameras, added] } });
  return { id: i.id, camera: added };
});

export const changeCamera = (id: number, cameraId: string, change: (was: RtspCamera) => RtspCamera | null) => inTurn(async () => {
  const c = (await getIntegration(id))?.config;
  if (c?.provider !== "rtsp") throw new Error("Not found");
  await updateIntegration(id, { config: { ...c, cameras: c.cameras.flatMap(x => x.id === cameraId ? change(x) ?? [] : x) } });
});

export const addEsphome = (device: Omit<EsphomeDevice, "id">) => inTurn(async () => {
  const i = (await listIntegrations()).find(x => x.config.provider === "esphome"), added = { id: newId("e"), ...device };
  if (i?.config.provider !== "esphome") return { id: await createIntegration(providerInfo("esphome")!.label, { provider: "esphome", method: "local", devices: [added] }), device: added };
  if (i.config.devices.some(d => d.host === device.host)) throw new Error("This device is here already");
  if (i.config.devices.length >= MOST) throw new Error(`There is room for ${MOST} devices`);
  await updateIntegration(i.id, { config: { ...i.config, devices: [...i.config.devices, added] } });
  return { id: i.id, device: added };
});

export const changeEsphome = (id: number, deviceId: string, change: (was: EsphomeDevice) => EsphomeDevice | null) => inTurn(async () => {
  const c = (await getIntegration(id))?.config;
  if (c?.provider !== "esphome") throw new Error("Not found");
  await updateIntegration(id, { config: { ...c, devices: c.devices.flatMap(x => x.id === deviceId ? change(x) ?? [] : x) } });
});

// Removed: with its history, graphs and area
async function forgetDevice(id: number, deviceId: string) {
  for (const t of REMEMBERED) await db.delete(t).where(and(eq(t.integrationId, id), eq(t.deviceId, deviceId)));
}
export async function removeCamera(i: Integration, cameraId: string) {
  await changeCamera(i.id, cameraId, () => null);
  await forgetDevice(i.id, cameraId);
}
export async function removeEsphome(i: Integration, deviceId: string) {
  await changeEsphome(i.id, deviceId, () => null);
  await forgetDevice(i.id, deviceId);
}

// ── Until v0.1.220 each camera was an integration of its own, with one device "camera" ──

type Move = { from: number; to: number; device: string };

// The same JSON with every mention of a moved camera changed: { integrationId, deviceId } and "integration:device"
export function moved(value: unknown, moves: Map<number, Move>): unknown {
  if (typeof value === "string") {
    const m = value.match(/^(\d+):camera(:.*)?$/), to = m && moves.get(Number(m[1]));
    return to ? `${to.to}:${to.device}${m[2] ?? ""}` : value;
  }
  if (Array.isArray(value)) return value.map(v => moved(v, moves));
  if (!value || typeof value !== "object") return value;
  const o = value as Record<string, unknown>, to = o.deviceId === "camera" ? moves.get(Number(o.integrationId)) : undefined;
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, to && k === "integrationId" ? to.to : to && k === "deviceId" ? to.device : moved(v, moves)]));
}

// Brings them together in the first one, at startup: all of it or nothing
export async function joinCameras() {
  const rows = (await db.select().from(integrations).where(eq(integrations.provider, "rtsp")).orderBy(asc(integrations.id))).flatMap(row => {
    // Unreadable (another encryption key): left as it is
    try { return [{ row, c: JSON.parse(decrypt(row.config)) as Partial<RtspCamera> & { cameras?: RtspCamera[] } }]; } catch { return []; }
  });
  const old = rows.filter(r => !r.c.cameras && r.c.url);
  if (!old.length) return;
  const target = rows.find(r => r.c.cameras) ?? old[0], cameras = [...target.c.cameras ?? []], moves = new Map<number, Move>();
  for (const { row, c } of old) {
    const device = `c${row.id}`;
    cameras.push({ id: device, name: row.name, url: c.url!, username: c.username ?? "", password: c.password ?? "" });
    moves.set(row.id, { from: row.id, to: target.row.id, device });
  }
  await db.transaction(async tx => {
    for (const m of moves.values()) {
      for (const t of REMEMBERED) await tx.update(t).set({ integrationId: m.to, deviceId: m.device }).where(and(eq(t.integrationId, m.from), eq(t.deviceId, "camera")));
    }
    const change = (text: string) => {
      try { const now = JSON.stringify(moved(JSON.parse(text), moves)); return now === JSON.stringify(JSON.parse(text)) ? null : now; } catch { return null; }
    };
    for (const d of await tx.select({ id: dashboards.id, text: dashboards.layout }).from(dashboards)) { const layout = change(d.text); if (layout) await tx.update(dashboards).set({ layout }).where(eq(dashboards.id, d.id)); }
    for (const s of await tx.select({ id: scenes.id, text: scenes.actions }).from(scenes)) { const actions = change(s.text); if (actions) await tx.update(scenes).set({ actions }).where(eq(scenes.id, s.id)); }
    for (const f of await tx.select({ id: flows.id, text: flows.graph }).from(flows)) { const graph = change(f.text); if (graph) await tx.update(flows).set({ graph }).where(eq(flows.id, f.id)); }
    for (const t of await tx.select().from(ai_talks)) { const messages = change(t.messages); if (messages) await tx.update(ai_talks).set({ messages }).where(and(eq(ai_talks.kind, t.kind), eq(ai_talks.targetId, t.targetId))); }
    await tx.update(integrations).set({ config: encrypt(JSON.stringify({ method: "local", cameras })), ...(target.c.cameras ? {} : { name: NAME }) }).where(eq(integrations.id, target.row.id));
    for (const { row } of old) if (row.id !== target.row.id) await tx.delete(integrations).where(eq(integrations.id, row.id));
  });
  const { forgetLinks } = await import("./links");
  for (const { row } of old) await forgetLinks(row.id);
  console.log(`[integration:rtsp] ${old.length} camera${old.length === 1 ? "" : "s"} brought together in one integration`);
}
