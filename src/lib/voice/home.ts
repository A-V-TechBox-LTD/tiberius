// What the voice assistant is told about the home, and what it may do in it
import { buildScene, sceneDevices, type SceneDevices } from "@/lib/automations/scene-build";
import { getFlow, listFlows } from "@/lib/automations/flows";
import { testFlow } from "@/lib/automations/engine";
import { getScene, listScenes, runScene } from "@/lib/automations/scenes";
import { SCENE_ICONS } from "@/lib/automations/scene-icons";
import { settable, type SceneAction } from "@/lib/automations/scene-types";
import { logAudit } from "@/lib/audit";
import { readPeople } from "@/lib/dashboards/people";
import { getDateTimePrefs } from "@/lib/datetime-server";
import { formatDateTime, formatWeekday } from "@/lib/datetime";
import { describeError } from "@/lib/errors";
import { loadAllDevices } from "@/lib/integrations";
import { actionText } from "@/lib/integrations/history";
import { devices as lastRead } from "@/lib/integrations/hub";
import { clientConnected, isNetworkClient, settingsOf, shownValue } from "@/lib/integrations/state";
import { listIntegrations } from "@/lib/integrations/store";
import { isDeviceless, type Device, type DeviceControl, type IntegrationDevices } from "@/lib/integrations/types";
import { listAreas } from "@/lib/location/areas";
import type { VoicePlan } from "./types";

type Named = { id: number; name: string };
export interface HomeNow { devices: SceneDevices; areas: { name: string; devices: string[] }[]; scenes: Named[]; flows: Named[]; people: { name: string; state: string }[]; now: string }

// The devices as the hub has them: someone is waiting, and it is told of every change. Only what it doesn't have is read
export async function readHome(): Promise<HomeNow> {
  const known = (await listIntegrations()).filter(i => !isDeviceless(i.config.provider)).map(i => lastRead(i.id));
  const [groups, areas, scenes, flows, people, prefs] = await Promise.all([
    known.every(g => g !== null) ? known as IntegrationDevices[] : loadAllDevices(), listAreas(), listScenes(), listFlows(), readPeople(), getDateTimePrefs(),
  ]);
  const now = new Date();
  return {
    devices: sceneDevices(groups), areas: areas.map(a => ({ name: a.name, devices: a.devices })), scenes, flows,
    people: Object.values(people.devices).map(({ device: d }) => ({ name: d.name, state: d.person!.state })), now: `${formatWeekday(now, prefs)} ${formatDateTime(now, prefs)}`,
  };
}

// The names worth hearing right: rooms and scenes first, as only so many are taken
export const namesOf = (h: HomeNow) => [...h.areas, ...h.scenes, ...h.flows, ...h.people, ...[...h.devices.values()].map(d => d.device).filter(d => !isNetworkClient(d))].map(x => x.name);

// ---- What it is told ----

const quoted = (s: string) => JSON.stringify(s);
function control(c: DeviceControl): string {
  const name = `${c.key} ${quoted(c.label)}`;
  if (c.type === "switch") return `${name} switch=${c.on ? "on" : "off"}`;
  if (c.type === "button") return `${name} button`;
  if (c.type === "number") { const s = 10 ** (c.scale ?? 0); return `${name} number=${c.value === null ? "?" : shownValue(c, c.value)} from ${c.min / s} to ${c.max / s}`; }
  return `${name} option=${quoted(c.value)} of ${c.options.slice(0, 40).map(o => o.label === o.value ? quoted(o.value) : `${quoted(o.value)} (${o.label})`).join(", ")}`;
}

function line(ref: string, d: Device, area: string | undefined, all = false): string {
  const parts = [ref, d.name, d.kind, area ?? "no area", ...(d.online ? [] : ["OFFLINE"])];
  const readings = d.readings.filter(r => all || r.group !== "diagnostic").map(r => `${quoted(r.label)}: ${r.value}`);
  if (d.power !== undefined && !d.readings.some(r => r.key === "power")) readings.push(`"Power": ${d.power} W`);
  if (d.media?.title) readings.push(`"Playing": ${d.media.title}${d.media.artist ? ` by ${d.media.artist}` : ""}`);
  const days = d.weather?.days.map(x => `${x.date} ${x.min} to ${x.max} °C, rain ${x.rain ?? "?"} %`);
  const apart = settingsOf(d), controls = settable(d).filter(c => all || !apart.includes(c)).map(control);
  if (apart.length && !all) readings.push(`and ${apart.length} settings of its own: look shows them`);
  return `${parts.join(" | ")} | ${[...controls, ...readings, ...(days ? [`"Next days": ${days.join("; ")}`] : [])].join("; ") || "nothing"}`;
}

const areaOf = (h: HomeNow, ref: string) => h.areas.find(a => a.devices.includes(ref))?.name;
const names = (list: Named[]) => list.map(x => `${x.id} ${x.name}`).join("; ") || "none";

export function described(h: HomeNow): string {
  const all = [...h.devices], clients = all.filter(([, { device }]) => isNetworkClient(device));
  return `<home>
Now: ${h.now}
Devices (ref | name | kind | area | what can be set and what it shows):
${all.filter(([, { device }]) => !isNetworkClient(device)).map(([ref, { device }]) => line(ref, device, areaOf(h, ref))).join("\n") || "none"}
Scenes: ${names(h.scenes)}
Flows: ${names(h.flows)}
People: ${h.people.map(p => `${p.name}: ${p.state}`).join("; ") || "none"}
On the network now: ${clients.filter(([, { device }]) => clientConnected(device)).map(([, { device }]) => device.name).join("; ") || "nothing known"}
</home>`;
}

// Everything a few devices say, also about themselves (battery, signal, firmware)
export const everything = (h: HomeNow, refs: string[]) => refs.map(ref => { const d = h.devices.get(ref)?.device; return d ? line(ref, d, areaOf(h, ref), true) : `${ref}: no such device`; }).join("\n");

// ---- What it may do ----

const NO_SCENE = { name: "Voice", icon: Object.keys(SCENE_ICONS)[0] };

// What the AI wants, checked against the home as it is
export function planOf(h: HomeNow, input: { settings?: unknown; scenes?: number[]; flows?: number[] }): { plan: VoicePlan } | { errors: string[] } {
  const { scenes = [], flows = [] } = input;
  const errors = [...scenes.filter(id => !h.scenes.some(s => s.id === id)).map(id => `scene ${id}: no such scene`), ...flows.filter(id => !h.flows.some(f => f.id === id)).map(id => `flow ${id}: no such flow`)];
  const built = buildScene({ ...NO_SCENE, settings: input.settings ?? [] }, h.devices, { ...NO_SCENE, actions: [] });
  if (!built.ok) errors.push(...built.errors);
  if (errors.length || !built.ok) return { errors };
  if (!built.scene.actions.length && !scenes.length && !flows.length) return { errors: ["nothing to do: give settings, scenes or flows, or answer in words"] };
  if (built.scene.actions.length > 100) return { errors: ["too much at once: up to 100 settings"] };
  return { plan: { actions: built.scene.actions, scenes: [...new Set(scenes)], flows: [...new Set(flows)] } };
}

// What lets someone in, or turns off what keeps them out, is never done on words alone: a voice on the TV, or a name heard
// wrong, could open it. By the names people give them, in the languages of the user; a light by the door is only a light
const WAY_IN = /(?<!\p{L})(doors?|gates?|garage|locks?|unlock|latch|alarm|porta|porte|portail|puerta|port[oó]n|cancello|serratura|\p{L}*tür|tor|garagentor|schloss|alarmanlage)(?!\p{L})|γκαρ[αά]ζ|π[οό]ρτα|πορτ[αά]κι|κλειδ|συναγερμ/iu;
const LIGHT = /(?<!\p{L})(lights?|lamps?|bulbs?|licht|lampe|luz|luce|lumi[eè]re)(?!\p{L})|φ[ωώ]ς|φ[ωώ]τα|λ[αά]μπα|child/iu;
const BLIND = /(?<!\p{L})(blinds?|curtains?|shades?|awning)(?!\p{L})|ρολ[οόά]|κουρτ[ίι]ν|τ[έε]ντα/iu;
const SETTING = /(?<!\p{L})(volume|sound|tone|brightness|child|bell|doorbell|ένταση)(?!\p{L})/iu;
const MAY_BE = new Set<Device["kind"]>(["cover", "switch", "plug", "remote", "other"]);
export function letsIn(d: Pick<Device, "name" | "kind">, label: string): boolean {
  // Whatever the device is, what is set may be one: a speaker or a light with a relay for the gate on it
  if (WAY_IN.test(label) && !LIGHT.test(label) && !SETTING.test(label) && !(d.kind === "cover" && BLIND.test(`${d.name} ${label}`))) return true;
  const name = `${d.name} ${label}`;
  return MAY_BE.has(d.kind) && WAY_IN.test(name) && !(d.kind === "cover" ? BLIND : LIGHT).test(name);
}

const asks = (h: HomeNow, a: Pick<SceneAction, "integrationId" | "deviceId" | "deviceName" | "label">) =>
  letsIn({ name: a.deviceName, kind: h.devices.get(`${a.integrationId}:${a.deviceId}`)?.device.kind ?? "other" }, a.label);

// What of it a person has to agree to, in words; none: it can be done. A scene or a flow asks when something in it does
export async function toConfirm(h: HomeNow, plan: VoicePlan): Promise<string[]> {
  const scene = async (id: number) => (await getScene(id))?.actions.some(a => asks(h, a)) ?? false;
  const flow = async (id: number, depth = 0): Promise<boolean> => {
    for (const { type, params } of (await getFlow(id))?.graph.cards ?? []) {
      const p = params as { device?: string; key?: string; scene?: number; flow?: number };
      if (type === "device_set") {
        const d = h.devices.get(p.device ?? "")?.device;
        if (d && letsIn(d, d.controls.find(c => c.key === p.key)?.label ?? "")) return true;
      }
      if (type === "scene" && p.scene && await scene(p.scene)) return true;
      if (type === "flow_run" && p.flow && depth < 5 && await flow(p.flow, depth + 1)) return true;
    }
    return false;
  };
  const named = (list: Named[], id: number, what: string) => `${what} ${list.find(x => x.id === id)?.name}`;
  return [
    ...plan.actions.filter(a => asks(h, a)).map(said),
    ...(await Promise.all(plan.scenes.map(async id => await scene(id) ? [named(h.scenes, id, "Scene")] : []))).flat(),
    ...(await Promise.all(plan.flows.map(async id => await flow(id) ? [named(h.flows, id, "Flow")] : []))).flat(),
  ];
}

const said = (a: SceneAction) => `${a.deviceName}: ${actionText(a.label, a.value, a.valueLabel)}`;

// Does it. A flow goes on by itself: it can take hours
export async function carryOut(plan: VoicePlan, email: string, ip?: string): Promise<{ done: string[]; failed: string[] }> {
  const by = `Voice by ${email}`, done: string[] = [], failed: string[] = [];
  const bad = await runScene({ actions: plan.actions }, by, ip);
  failed.push(...bad);
  done.push(...plan.actions.filter(a => !bad.some(b => b.startsWith(`${a.deviceName}: `))).map(said));
  for (const id of plan.scenes) {
    const s = await getScene(id);
    if (!s) { failed.push("This scene was removed"); continue; }
    const missed = await runScene(s, `Scene: ${s.name} by ${email}`, ip);
    if (missed.length) failed.push(...missed); else done.push(`Scene ${s.name}`);
  }
  for (const id of plan.flows) {
    const f = await getFlow(id);
    if (!f) { failed.push("This flow was removed"); continue; }
    testFlow(f.id, by).catch(err => console.error(`[flows] ${f.name}: voice: ${describeError(err)}`));
    await logAudit({ userEmail: email, action: "run", resource: "flow", detail: f.name, ip });
    done.push(`Flow ${f.name} started`);
  }
  return { done, failed };
}
