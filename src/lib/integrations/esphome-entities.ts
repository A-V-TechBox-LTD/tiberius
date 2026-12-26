import type { Fields, Message } from "./esphome-wire";
import { mediaControls, mediaReadings, parseMediaKey } from "./media";
import { LABELS, STATES, hsToRgb, rgbToHs } from "./mqtt-entities";
import { formatEnergy, formatPower, type Device, type DeviceControl, type DeviceKind, type MediaState, type Reading } from "./types";

// What an ESPHome device says it has (its entities), as controls and readings. The numbers are ESPHome's (api.proto):
// which message lists an entity, which one tells its state, and where in them its settings stand

type What = "binary_sensor" | "cover" | "fan" | "light" | "sensor" | "switch" | "text_sensor" | "climate" | "number" | "select" | "lock" | "button" | "media_player" | "event" | "valve" | "update";
interface Kind { what: What; state?: number; hidden: number; category: number; class?: number; part: number; statePart?: number }
export const LISTED: Record<number, Kind> = {
  12: { what: "binary_sensor", state: 21, hidden: 7, category: 9, class: 5, part: 10, statePart: 4 },
  13: { what: "cover", state: 22, hidden: 9, category: 11, class: 8, part: 13, statePart: 6 },
  14: { what: "fan", state: 23, hidden: 9, category: 11, part: 13, statePart: 8 },
  15: { what: "light", state: 24, hidden: 13, category: 15, part: 16, statePart: 14 },
  16: { what: "sensor", state: 25, hidden: 12, category: 13, class: 9, part: 14, statePart: 4 },
  17: { what: "switch", state: 26, hidden: 7, category: 8, class: 9, part: 10, statePart: 3 },
  18: { what: "text_sensor", state: 27, hidden: 6, category: 7, class: 8, part: 9, statePart: 4 },
  46: { what: "climate", state: 47, hidden: 18, category: 20, part: 26, statePart: 16 },
  49: { what: "number", state: 50, hidden: 9, category: 10, class: 13, part: 14, statePart: 4 },
  52: { what: "select", state: 53, hidden: 7, category: 8, part: 9, statePart: 4 },
  58: { what: "lock", state: 59, hidden: 6, category: 7, part: 12, statePart: 3 },
  61: { what: "button", hidden: 6, category: 7, class: 8, part: 9 },
  63: { what: "media_player", state: 64, hidden: 6, category: 7, part: 10, statePart: 5 },
  107: { what: "event", state: 108, hidden: 6, category: 7, class: 8, part: 10, statePart: 3 },
  109: { what: "valve", state: 110, hidden: 6, category: 7, class: 8, part: 12, statePart: 4 },
  116: { what: "update", state: 117, hidden: 6, category: 7, class: 8, part: 9, statePart: 11 },
};
export const STATE_PART: Record<number, number> = Object.fromEntries(Object.values(LISTED).flatMap(k => k.state ? [[k.state, k.statePart!]] : []));
// Listed too, and of no use here (yet): said on the device's page
export const UNUSED: Record<number, string> = { 41: "action", 43: "camera", 55: "siren", 94: "alarm panel", 97: "text", 100: "date", 103: "time", 112: "date and time", 132: "water heater", 135: "infrared", 148: "radio" };

export interface Entity { kind: Kind; id: string; about: Message }                     // id: the same after a restart
export interface State { message: Message; at: number }
export const entityId = (state: number | undefined, part: number, key: number) => `${state ?? "b"}_${part}_${key.toString(16)}`;
export const entityOf = (kind: Kind, about: Message): Entity => ({ kind, about, id: entityId(kind.state, about.num(kind.part), about.num(2)) });

export interface Command { type: number; body: Fields }
export type Send = (value: unknown) => Command;
export interface About { name: string; parts: Map<number, string>; voice: boolean }     // parts: a device may be several in one

const words = (s: string) => { const t = s.replace(/_/g, " ").trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const tidy = (n: number, digits = 3) => Math.round(n * 10 ** digits) / 10 ** digits;   // 0.97 comes as 0.9700000286
const number = (v: unknown) => { if (typeof v !== "number" || !Number.isFinite(v)) throw new Error("Unsupported action"); return v; };
const yesNo = (v: unknown) => { if (typeof v !== "boolean") throw new Error("Unsupported action"); return v; };

const CLIMATE = ["Off", "Heat and cool", "Cool", "Heat", "Fan only", "Dry", "Auto"], DOING = ["Off", "", "Cooling", "Heating", "Idle", "Drying", "Fan", "Defrosting"];
const FANS = ["On", "Off", "Auto", "Low", "Medium", "High", "Middle", "Focus", "Diffuse", "Quiet"], SWINGS = ["Off", "Both", "Vertical", "Horizontal"], PRESETS = ["None", "Home", "Away", "Boost", "Comfort", "Eco", "Sleep", "Activity"];
const LOCKS = ["", "Locked", "Unlocked", "Jammed", "Locking", "Unlocking", "Opening", "Open"];
// What a light can do, as bits of its color modes
const BRIGHT = 2, WARMTH = 8, COLD_WARM = 16, COLOR = 32;
export const MOMENT = 2000;                                                            // a press is shown for this long

const FIRST: DeviceKind[] = ["cover", "light", "plug", "switch", "other", "sensor", "remote"];

export function esphomeDevice(about: About, entities: Entity[], states: Map<string, State>, now = Date.now()): Pick<Device, "kind" | "controls" | "readings" | "power" | "energy" | "media"> & { sends: Map<string, Send>; more: { label: string; value: string }[] } {
  const controls: DeviceControl[] = [], readings: Reading[] = [], sends = new Map<string, Send>(), more: { label: string; value: string }[] = [], kinds: DeviceKind[] = [];
  let power: number | undefined, energy: number | undefined, media: MediaState | undefined;
  const control = (c: DeviceControl, send: Send) => { controls.push(c); sends.set(c.key, send); };
  const setting = (e: Entity) => e.about.num(e.kind.category) > 0;

  const build = (e: Entity) => {
    const { about: a, kind: k } = e, s = states.get(e.id), m = s?.message, part = a.num(k.part), aside = setting(e), classed = k.class ? a.text(k.class) : "";
    const key: Fields = { 1: { fixed: a.num(2) } }, id = e.id;
    const to = (type: number, partField: number, fields: Fields): Command => ({ type, body: { ...key, ...fields, ...(part ? { [partField]: part } : {}) } });
    const label = (otherwise: string) => {
      const own = a.text(3).trim(), of = about.parts.get(part);
      const name = !own || own.toLowerCase() === about.name.toLowerCase() ? classed && k.what !== "switch" && k.what !== "button" ? LABELS[classed] ?? words(classed) : otherwise : words(own);
      return of && !name.toLowerCase().startsWith(of.toLowerCase()) ? `${of}: ${name}` : name;
    };
    const say = (what: string, name: string, value: string, extra: Partial<Reading> = {}) => readings.push({ key: `${what}:${id}`, label: name, value, group: a.num(k.category) === 2 ? "diagnostic" : "sensor", ...extra });
    const kind = (x: DeviceKind) => { if (!aside) kinds.push(x); };
    const flip = (what: string, name: string, on: boolean, send: (v: boolean) => Command) => control({ type: "switch", key: `${aside ? "set:" : ""}${what}:${id}`, label: name, on }, v => send(yesNo(v)));
    const press = (what: string, name: string, send: () => Command) => control({ type: "button", key: what, label: name }, send);
    const pick = (what: string, name: string, value: string, options: string[], send: (v: string) => Command) => {
      if (options.length) control({ type: "select", key: `${aside ? "set:" : ""}${what}:${id}`, label: name, value, options: (value && !options.includes(value) ? [...options, value] : options).map(v => ({ value: v, label: words(v) })) },
        v => { if (!options.includes(String(v))) throw new Error("Unsupported action"); return send(String(v)); });
    };
    const slide = (what: string, name: string, value: number | null, [min, max, step]: [number, number, number], unit: string, send: (v: number) => Command) => {
      const scale = Math.min(4, Math.max(...[step, min].map(v => (String(tidy(v, 4)).split(".")[1] ?? "").length))), f = 10 ** scale;
      control({ type: "number", key: `${aside ? "set:" : ""}${what}`, label: name, value: value === null || !Number.isFinite(value) ? null : Math.round(value * f), min: Math.round(min * f), max: Math.round(max * f), step: Math.max(1, Math.round(step * f)), ...(unit ? { unit } : {}), ...(scale ? { scale } : {}) },
        v => send(clamp(number(v) / f, min, max)));
    };

    // Kept out of sight by the device's maker: on the device's page only
    if (a.bool(k.hidden)) {
      const v = !m ? "" : k.what === "sensor" ? m.bool(3) ? "" : `${tidy(m.float(2))} ${a.text(6)}`.trim() : k.what === "text_sensor" ? m.text(2) : k.what === "binary_sensor" ? m.bool(2) ? "On" : "Off" : "";
      if (v && v.length < 200) more.push({ label: label(words(k.what)), value: v });
      return;
    }

    switch (k.what) {
      case "binary_sensor": {
        kind("sensor");
        if (!m || m.bool(3)) return;
        const [yes, no, loud] = STATES[classed] ?? ["On", "Off"];
        return say(STATES[classed] ? classed : "state", label("State"), m.bool(2) ? yes : no, { track: true, ...(loud ? {} : { quiet: true }) });
      }
      case "sensor": {
        kind("sensor");
        const v = m?.float(2);
        if (v === undefined || m!.bool(3) || !Number.isFinite(v)) return;
        const unit = a.text(6), digits = a.num(7);
        if (classed === "power" && /^k?W$/.test(unit)) { const w = unit === "kW" ? v * 1000 : v; if (!aside) power = (power ?? 0) + w; return say("sensor", label("Power"), formatPower(w)); }
        if (classed === "energy" && /^[kM]?Wh$/.test(unit)) { const wh = v * ({ Wh: 1, kWh: 1000, MWh: 1e6 }[unit] ?? 1); if (!aside) energy ??= wh; return say("sensor", label("Energy"), formatEnergy(wh)); }
        return say(classed === "battery" ? "battery" : "sensor", label("Value"), `${tidy(v, clamp(digits, 0, 6))}${unit ? ` ${unit}` : ""}`);
      }
      case "text_sensor": {
        kind("sensor");
        const v = m && !m.bool(3) ? m.text(2).trim() : "";
        if (v) say("text", label("State"), v.length > 200 ? `${v.slice(0, 200)}…` : v, classed === "timestamp" || v.length > 60 || aside ? {} : { track: true, quiet: true });
        return;
      }
      case "switch":
        kind(classed === "outlet" ? "plug" : "switch");
        return flip("switch", label("Power"), !!m?.bool(2), v => to(33, 3, { 2: v }));
      case "button":
        kind("remote");
        return press(`${aside || classed || /restart|reboot|reset/i.test(a.text(3)) ? "sys:" : ""}button:${id}`, label(classed ? words(classed) : "Press"), () => to(62, 2, {}));
      case "number":
        kind("other");
        return slide(`number:${id}`, label("Value"), m && !m.bool(3) ? m.float(2) : null, [a.float(6), a.float(7), a.float(8) || 1].map(v => tidy(v, 4)) as [number, number, number], a.text(11), v => to(51, 3, { 2: { float: v } }));
      case "select":
        kind("other");
        return pick("select", label("Option"), m && !m.bool(3) ? m.text(2) : "", a.texts(6), v => to(54, 3, { 2: v }));
      case "lock":
        kind("other");
        press(`lock:${id}`, label("Lock") === "Lock" ? "Lock" : `${label("Lock")}: lock`, () => to(60, 5, { 2: 1 }));
        if (a.bool(10)) more.push({ label: label("Lock"), value: "Opens only with a code, which Tiberius doesn't send" });
        else press(`unlock:${id}`, label("Lock") === "Lock" ? "Unlock" : `${label("Lock")}: unlock`, () => to(60, 5, { 2: 0 }));
        if (m && LOCKS[m.num(2)]) say("lock_state", label("Lock"), LOCKS[m.num(2)], { track: true });
        return;
      case "cover": case "valve": {
        const cover = k.what === "cover", type = cover ? 30 : 111, partField = cover ? 9 : 5, place = cover ? 4 : 2;
        kind(cover ? "cover" : "other");
        const many = (n: string) => label("") ? `${label("")}: ${n.toLowerCase()}` : n, at = m ? m.float(cover ? 3 : 2) : null, doing = m?.num(cover ? 5 : 3);
        const move = (v: number) => to(type, partField, { [place]: true, [place + 1]: { float: v } });
        press(`cover:${id}:open`, many("Open"), () => move(1));
        if (a.bool(cover ? 12 : 11)) press(`cover:${id}:stop`, many("Stop"), () => to(type, partField, { [cover ? 8 : 4]: true }));
        press(`cover:${id}:close`, many("Close"), () => move(0));
        if (a.bool(cover ? 6 : 10)) slide(`cover:${id}:position`, many("Position"), at === null ? null : Math.round(at * 100), [0, 100, 1], "%", v => move(v / 100));
        if (cover && a.bool(7)) slide(`cover:${id}:slat`, many("Slat position"), m ? Math.round(m.float(4) * 100) : null, [0, 100, 1], "%", v => to(30, 9, { 6: true, 7: { float: v / 100 } }));
        const door = /garage|door|gate/.test(classed);
        if (at !== null) say(door ? "door" : "cover", many("State"), doing === 1 ? "Opening" : doing === 2 ? "Closing" : at <= 0 ? "Closed" : at < 1 ? "Partly open" : "Open", { track: true, ...(door ? {} : { quiet: true }) });
        return;
      }
      case "fan": {
        kind("other");
        flip("switch", label("Power"), !!m?.bool(2), v => to(31, 14, { 2: true, 3: v }));
        const speeds = a.num(8);
        if (a.bool(6) && speeds > 0) slide(`speed:${id}`, "Speed", m ? Math.round(m.num(6) / speeds * 100) : null, [0, 100, 1], "%", v => v ? to(31, 14, { 2: true, 3: true, 10: true, 11: Math.ceil(v / 100 * speeds) }) : to(31, 14, { 2: true, 3: false }));
        if (a.bool(5)) control({ type: "switch", key: `set:oscillation:${id}`, label: "Oscillation", on: !!m?.bool(3) }, v => to(31, 14, { 6: true, 7: yesNo(v) }));
        if (a.bool(7)) pick("direction", "Direction", m?.num(5) ? "reverse" : "forward", ["forward", "reverse"], v => to(31, 14, { 8: true, 9: v === "reverse" ? 1 : 0 }));
        return pick("preset", "Mode", m?.text(7) ?? "", a.texts(12), v => to(31, 14, { 12: true, 13: v }));
      }
      case "light": {
        kind("light");
        const modes = a.nums(12), can = modes.reduce((x, y) => x | y, 0), modeFor = (bit: number) => modes.find(x => x & bit), mode = (bit: number) => modeFor(bit) === undefined ? {} : { 22: true, 23: modeFor(bit)! };
        flip("light", label("Light"), !!m?.bool(2), v => to(32, 28, { 2: true, 3: v }));
        const lit = (fields: Fields) => to(32, 28, { 2: true, 3: true, ...fields });
        if (can & BRIGHT) slide(`${id}:brightness`, "Brightness", m ? clamp(Math.round(m.float(3) * 100), 1, 100) : null, [1, 100, 1], "%", v => lit({ 4: true, 5: { float: v / 100 } }));
        if (can & (WARMTH | COLD_WARM) && a.float(9) > 0 && a.float(10) > a.float(9)) {
          const min = Math.ceil(1e6 / a.float(10) / 50) * 50, max = Math.floor(1e6 / a.float(9) / 50) * 50, v = m?.float(8);
          slide(`warmth:${id}`, "Color temperature", v ? clamp(Math.round(1e6 / v / 50) * 50, min, max) : null, [min, max, 50], "K", kelvin => lit({ ...mode(can & WARMTH ? WARMTH : COLD_WARM), 12: true, 13: { float: 1e6 / kelvin } }));
        }
        if (can & COLOR) {
          const [hue, saturation] = m ? rgbToHs([4, 5, 6].map(f => Math.round(m.float(f) * 255))) : [null, null];
          const paint = (h: number, sat: number) => { const [r, g, b] = hsToRgb(h, sat); return lit({ ...mode(COLOR), 20: true, 21: { float: 1 }, 6: true, 7: { float: r / 255 }, 8: { float: g / 255 }, 9: { float: b / 255 } }); };
          slide(`hue:${id}`, "Hue", hue, [0, 360, 1], "°", v => paint(Math.round(v), saturation || 100));
          slide(`saturation:${id}`, "Saturation", saturation, [0, 100, 1], "%", v => paint(hue ?? 0, Math.round(v)));
        }
        return pick("effect", "Effect", m?.text(9) ?? "", a.texts(11), v => lit({ 18: true, 19: v }));
      }
      case "climate": {
        kind("other");
        const unit = a.num(28) === 1 ? "°F" : a.num(28) === 2 ? "K" : "°C", bits = a.num(27), step = tidy(a.float(10) || 0.5, 2), range: [number, number, number] = [tidy(a.float(8), 2), tidy(a.float(9), 2), step];
        const heard = (f: number) => { const v = m?.float(f); return v !== undefined && Number.isFinite(v) ? v : null; };
        if ((a.bool(5) || bits & 1) && heard(3) !== null) say("temperature", "Temperature", `${tidy(heard(3)!, 1)} ${unit}`);
        if ((a.bool(22) || bits & 8) && heard(14) !== null) say("humidity", "Humidity", `${tidy(heard(14)!, 0)} %`);
        if ((a.bool(12) || bits & 32) && m && DOING[m.num(8)]) say("action", "Now", DOING[m.num(8)], { track: true, quiet: true });
        if (a.bool(6) || bits & 6) {
          slide(`setpoint_low:${id}`, "Heat to", heard(5), range, unit, v => to(48, 24, { 6: true, 7: { float: v } }));
          slide(`setpoint_high:${id}`, "Cool to", heard(6), range, unit, v => to(48, 24, { 8: true, 9: { float: v } }));
        } else slide(`setpoint:${id}`, "Set to", heard(4), range, unit, v => to(48, 24, { 4: true, 5: { float: v } }));
        if (a.bool(23) || bits & 16) slide(`target_humidity:${id}`, "Target humidity", heard(15), [a.float(24) || 0, a.float(25) || 100, 1], "%", v => to(48, 24, { 22: true, 23: { float: v } }));
        const named = (what: string, name: string, all: string[], list: number, now: number, has: number) => pick(what, name, m ? all[m.num(now)] ?? "" : "", a.nums(list).flatMap(n => all[n] ?? []), v => to(48, 24, { [has]: true, [has + 1]: all.indexOf(v) }));
        named("mode", "Mode", CLIMATE, 7, 2, 2);
        named("fan_mode", "Fan", FANS, 13, 9, 12);
        named("swing_mode", "Swing", SWINGS, 14, 10, 14);
        named("preset_mode", "Preset", PRESETS, 16, 12, 18);
        pick("own_fan_mode", "Fan mode", m?.text(11) ?? "", a.texts(15), v => to(48, 24, { 16: true, 17: v }));
        return pick("own_preset", "Own preset", m?.text(13) ?? "", a.texts(17), v => to(48, 24, { 20: true, 21: v }));
      }
      case "media_player": {
        // One player to a device: another one's volume is a control like any other
        const volume = (v: number) => to(65, 10, { 4: true, 5: { float: v / 100 } }), level = m ? Math.round(m.float(3) * 100) : null;
        const order = (n: number) => to(65, 10, { 2: true, 3: n });
        control({ type: "switch", key: `set:mute:${id}`, label: media ? `${label("Player")}: mute` : "Mute", on: !!m?.bool(4) }, v => order(yesNo(v) ? 3 : 4));
        if (media) { slide(`volume:${id}`, `${label("Player")}: volume`, level, [0, 100, 1], "%", volume); return; }
        const state = m?.num(2) ?? 0;
        media = { state: state === 2 || state === 4 ? "playing" : state === 3 ? "paused" : state === 5 ? "off" : "idle", ...(state === 4 ? { title: "Speaking" } : {}), volume: level ?? undefined, supports: ["volume", ...(a.bool(8) && (state === 2 || state === 3) ? ["play", "pause"] as const : [])] };
        for (const c of mediaControls(media)) control(c, v => {
          const what = parseMediaKey(c.key);
          return what === "volume" ? volume(clamp(number(v), 0, 100)) : order(what === "pause" ? 1 : 0);
        });
        readings.push(...mediaReadings(media));
        return;
      }
      case "event": {
        kind("remote");
        const fresh = !!s && now - s.at < MOMENT;
        return say("event", label("Event"), fresh ? words(m!.text(2)) : classed === "motion" ? "None" : "Not pressed", { track: true, quiet: true });
      }
      case "update": {
        if (!m || m.bool(2)) return;
        const has = m.text(6), latest = m.text(7), newer = !!latest && latest !== has;
        readings.push({ key: `update:${id}`, label: label("Firmware"), value: m.bool(3) ? "Updating…" : newer ? `Update available: ${latest}` : "Up to date", group: "diagnostic", track: true });
        if (newer && !m.bool(3)) press(`sys:update:${id}`, "Update firmware", () => to(118, 3, { 2: 1 }));
        return;
      }
    }
  };
  [...entities].sort((x, y) => Number(setting(x)) - Number(setting(y))).forEach(build);
  // Two things by the same name are told apart
  for (const list of [controls, readings]) for (const x of list) { const same = (list as { label: string }[]).filter(y => y.label === x.label); if (same.length > 1) same.forEach((y, n) => { y.label = `${y.label} ${n + 1}`; }); }
  return {
    kind: about.voice || media ? "media" : FIRST.find(k => kinds.includes(k)) ?? "other", controls, readings, sends, more,
    ...(power !== undefined ? { power } : {}), ...(energy !== undefined ? { energy } : {}), ...(media ? { media } : {}),
  };
}
