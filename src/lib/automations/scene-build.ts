// What the AI answers for a scene, checked against the devices and turned into the scene's actions. Values come as people
// say them (21.5, "on"); a scene stores them as the device takes them.
import { z } from "zod";
import { shownValue } from "@/lib/integrations/state";
import type { Device, IntegrationDevices } from "@/lib/integrations/types";
import { SCENE_ICONS } from "./scene-icons";
import { MAX_ACTIONS, sceneActions, settable, type SceneAction } from "./scene-types";

export interface SceneNow { name: string; icon: string; actions: SceneAction[] }

export const refOf = (a: { integrationId: number; deviceId: string }) => `${a.integrationId}:${a.deviceId}`;
export type SceneDevices = Map<string, { integrationId: number; device: Device }>;
export const sceneDevices = (groups: IntegrationDevices[]): SceneDevices =>
  new Map(groups.flatMap(g => g.devices.map(device => [`${g.integration.id}:${device.id}`, { integrationId: g.integration.id, device }] as const)));

const controlOf = (devices: SceneDevices, ref: string, key: string) => {
  const d = devices.get(ref)?.device;
  return d && settable(d).find(c => c.key === key);
};

// A stored value as the AI reads and writes it
export function spoken(devices: SceneDevices, a: SceneAction) {
  const c = controlOf(devices, refOf(a), a.key);
  return c?.type === "number" && typeof a.value === "number" ? a.value / 10 ** (c.scale ?? 0) : a.value;
}

const answer = z.object({
  name: z.string().trim().min(1).max(100),
  icon: z.string().refine(k => k in SCENE_ICONS, `icon must be one of: ${Object.keys(SCENE_ICONS).join(", ")}`),
  settings: z.array(z.object({ device: z.string(), key: z.string(), value: z.union([z.boolean(), z.string(), z.number()]).nullish() })).max(MAX_ACTIONS),
});

export function buildScene(input: unknown, devices: SceneDevices, now: SceneNow): { ok: true; scene: SceneNow } | { ok: false; errors: string[] } {
  const parsed = answer.safeParse(input);
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map(i => `${i.path.join(".") || "scene"}: ${i.message}`) };
  const { name, icon, settings } = parsed.data;
  const errors: string[] = [], perDevice = new Map<string, SceneAction[]>();
  for (const { device: ref, key, value } of settings) {
    const wrong = (why: string) => { errors.push(`${ref} ${key}: ${why}`); };
    const mine = perDevice.get(ref) ?? [];
    if (mine.some(a => a.key === key)) { wrong("set twice; a scene sets each thing once"); continue; }
    const add = (a: SceneAction) => perDevice.set(ref, [...mine, a]);
    const found = devices.get(ref), c = controlOf(devices, ref, key);
    if (!found || !c) {
      // Not read now (offline, its integration doesn't answer): what the scene has already stays
      const old = now.actions.find(a => refOf(a) === ref && a.key === key);
      if (old && String(value ?? "") === String(spoken(devices, old) ?? "")) add(old);
      else if (old) wrong("can't be read now, so it can't be changed: send it as it was, or leave it out");
      else wrong(found ? `no such setting. It has: ${settable(found.device).map(x => x.key).join(", ") || "nothing a scene can set"}` : "no such device");
      continue;
    }
    const base = { integrationId: found.integrationId, deviceId: found.device.id, deviceName: found.device.name, key, label: c.label };
    if (c.type === "button") add(base);
    else if (c.type === "switch") {
      const on = value === true || value === "on" ? true : value === false || value === "off" ? false : null;
      if (on === null) wrong("value must be true or false"); else add({ ...base, value: on });
    } else if (c.type === "select") {
      const o = c.options.find(x => x.value === String(value)) ?? c.options.find(x => x.label.toLowerCase() === String(value).toLowerCase());
      if (o) add({ ...base, value: o.value, valueLabel: o.label }); else wrong(`value must be one of: ${c.options.map(x => x.value).join(", ")}`);
    } else {
      const scale = 10 ** (c.scale ?? 0), n = typeof value === "string" && value.trim() ? Number(value) : value;
      if (typeof n !== "number" || !Number.isFinite(n) || n * scale < c.min - 1e-6 || n * scale > c.max + 1e-6) { wrong(`value must be a number from ${c.min / scale} to ${c.max / scale}`); continue; }
      const step = c.step || 1, v = Math.min(c.max, Number((c.min + Math.round((n * scale - c.min) / step) * step).toFixed(6)));
      add({ ...base, value: v, valueLabel: shownValue(c, v) });
    }
  }
  if (errors.length) return { ok: false, errors };
  // Each device's settings in its own order, as the editor keeps them
  const actions = sceneActions.safeParse([...perDevice].flatMap(([ref, list]) => {
    const device = devices.get(ref)?.device, order = device ? settable(device).map(c => c.key) : [];
    return list.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  }));
  return actions.success ? { ok: true, scene: { name, icon, actions: actions.data } } : { ok: false, errors: actions.error.issues.map(i => `${i.path.join(".")}: ${i.message}`) };
}
