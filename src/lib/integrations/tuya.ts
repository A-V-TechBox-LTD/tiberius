import { shared } from "@/lib/shared";
import crypto from "crypto";
import { describeHttpFailure } from "@/lib/errors";
import { listIntegrations, type Integration, type TuyaConfig } from "./store";
import { linkData, localResult, saveLinkData, triedRecently, type TuyaLink, type TuyaSpec } from "./links";
import { discoverTuya, tuyaLocalControl, tuyaLocalStatus, TuyaLive, type TuyaVersion } from "./tuya-local";
import { lastFromCloud, refresh, type PushEmit } from "./hub";
import { RADIOS, TUYA_REGIONS, type Device, type DeviceControl, type DeviceKind, type DeviceReport, type Radio, type Reading } from "./types";
import { fetchAgain } from "./again";

// Tuya OpenAPI with a cloud project's Access ID and Secret. Every request is signed (HMAC-SHA256 over the method,
// the body's SHA-256, and the path with its query sorted); business calls also carry the project's access token.
// Docs: developer.tuya.com → Cloud Development → API Reference → Sign requests.
// The cloud sets the integration up and lists the devices with their local keys; each device found on the local
// network (tuya-local.ts) is then read and controlled there, and through the cloud only when it doesn't answer.

interface TuyaResponse<T> { success: boolean; code?: number; msg?: string; result: T; t: number }

const tokens = ((globalThis as { __tiberiusTuyaTokens?: Map<string, { token: string; expires: number }> }).__tiberiusTuyaTokens ??= new Map());

function hostFor(region: string) {
  const r = TUYA_REGIONS.find(x => x.key === region);
  if (!r) throw new Error(`Unknown Tuya data center "${region}"`);
  return r.host;
}

function sortedPath(path: string, query?: Record<string, string>) {
  const keys = Object.keys(query ?? {}).sort();
  return keys.length ? `${path}?${keys.map(k => `${k}=${query![k]}`).join("&")}` : path;
}

async function call<T>(c: TuyaConfig, method: "GET" | "POST", path: string, opts: { query?: Record<string, string>; body?: unknown; token?: string } = {}): Promise<T> {
  const url = sortedPath(path, opts.query);
  const body = opts.body === undefined ? "" : JSON.stringify(opts.body);
  const t = String(Date.now());
  const stringToSign = [method, crypto.createHash("sha256").update(body).digest("hex"), "", url].join("\n");
  const sign = crypto.createHmac("sha256", c.accessSecret).update(c.accessId + (opts.token ?? "") + t + stringToSign).digest("hex").toUpperCase();

  const res = await fetchAgain(`https://${hostFor(c.region)}${url}`, {
    method,
    headers: {
      // English names and texts where the platform has them (not part of the signature)
      client_id: c.accessId, sign, t, sign_method: "HMAC-SHA256", lang: "en",
      ...(opts.token ? { access_token: opts.token } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body || undefined,
  }, { wait: 10_000 });
  if (!res.ok) throw new Error(await describeHttpFailure(res));
  const json = await res.json() as TuyaResponse<T>;
  if (!json.success) {
    const err = new Error(`Tuya: ${json.msg ?? "request failed"}${json.code ? ` (${json.code})` : ""}`) as Error & { tuyaCode?: number };
    err.tuyaCode = json.code;
    throw err;
  }
  return json.result;
}

async function token(c: TuyaConfig, fresh = false): Promise<string> {
  const cacheKey = `${c.region}:${c.accessId}`;
  const cached = tokens.get(cacheKey);
  if (!fresh && cached && cached.expires > Date.now()) return cached.token;
  const r = await call<{ access_token: string; expire_time: number }>(c, "GET", "/v1.0/token", { query: { grant_type: "1" } });
  // Renew a minute early
  tokens.set(cacheKey, { token: r.access_token, expires: Date.now() + (r.expire_time - 60) * 1000 });
  return r.access_token;
}

// A business call with the cached token; an expired or revoked token (1010, 1011) is renewed once
async function api<T>(c: TuyaConfig, method: "GET" | "POST", path: string, opts: { query?: Record<string, string>; body?: unknown } = {}): Promise<T> {
  try {
    return await call<T>(c, method, path, { ...opts, token: await token(c) });
  } catch (err) {
    const code = (err as { tuyaCode?: number }).tuyaCode;
    if (code !== 1010 && code !== 1011) throw err;
    return call<T>(c, method, path, { ...opts, token: await token(c, true) });
  }
}

interface TuyaDevice {
  id: string; name: string; online: boolean; category?: string; product_id?: string; product_name?: string; local_key?: string; sub?: boolean;
  status?: { code: string; value: unknown }[];
}

// Boolean on/off datapoints: switch, switch_1…switch_6, switch_led, switch_usb1…
const SWITCH_CODE = /^switch(_\d+|_led|_usb\d+)?$/;

function switchLabel(code: string) {
  if (code === "switch" || code === "switch_1") return "Power";
  if (code === "switch_led") return "Light";
  const usb = code.match(/^switch_usb(\d+)$/);
  if (usb) return `USB ${usb[1]}`;
  return `Outlet ${code.replace("switch_", "")}`;
}

// Tuya product categories (developer.tuya.com → Standard instruction set): what kind of device, and its English name
const CATEGORIES: Record<string, [DeviceKind, string]> = {
  cz: ["plug", "Socket"], pc: ["plug", "Power strip"], kg: ["switch", "Switch"], tdq: ["switch", "Breaker"], dlq: ["switch", "Circuit breaker"],
  dj: ["light", "Light"], dd: ["light", "Light strip"], xdd: ["light", "Ceiling light"], fwd: ["light", "Ambient light"], dc: ["light", "String lights"], tgq: ["light", "Dimmer"], tgkg: ["light", "Dimmer switch"],
  cl: ["cover", "Curtain"], clkg: ["cover", "Curtain switch"], ckmkzq: ["cover", "Garage door opener"],
  sp: ["camera", "Camera"], dghsxj: ["camera", "Camera"], cdsxj: ["camera", "Camera"], wnykq: ["remote", "IR remote"], infrared_ac: ["remote", "Air conditioner remote"],
  wsdcg: ["sensor", "Temperature and humidity sensor"], mcs: ["sensor", "Door sensor"], pir: ["sensor", "Motion sensor"], ywbj: ["sensor", "Smoke detector"],
  rqbj: ["sensor", "Gas detector"], sj: ["sensor", "Water leak sensor"], ldcg: ["sensor", "Light sensor"], co2bj: ["sensor", "CO2 detector"], zd: ["sensor", "Vibration sensor"],
  wk: ["other", "Thermostat"], wkf: ["other", "Radiator valve"], kt: ["other", "Air conditioner"], fs: ["other", "Fan"], cs: ["other", "Dehumidifier"], jsq: ["other", "Humidifier"],
  qn: ["other", "Heater"], kj: ["other", "Air purifier"], sd: ["other", "Robot vacuum"], ms: ["other", "Lock"], wg2: ["other", "Gateway"], zndb: ["other", "Energy meter"], bh: ["other", "Kettle"],
};

// English names for the standard datapoint codes; a name from the platform is used when it is in a Latin script
const LABELS: Record<string, string> = {
  child_lock: "Child lock", relay_status: "Power-on state", light_mode: "Indicator light", countdown: "Countdown", cycle_time: "Cycle timer",
  random_time: "Random timer", switch_inching: "Inching", cur_current: "Current", cur_power: "Power", cur_voltage: "Voltage", add_ele: "Energy",
  overcharge_switch: "Overcharge protection", fault: "Fault", bright_value: "Brightness", temp_value: "Color temperature", work_mode: "Mode",
  colour_data: "Color", scene_data: "Scene", percent_state: "Position", control_back_mode: "Motor direction", control_back: "Motor direction",
  work_state: "State", va_temperature: "Temperature", temp_current: "Temperature", va_humidity: "Humidity", humidity_value: "Humidity",
  battery_percentage: "Battery", battery_state: "Battery", doorcontact_state: "Door", pir: "Motion", smoke_sensor_status: "Smoke", watersensor_state: "Water leak",
  temp_unit_convert: "Temperature unit", backlight_switch: "Backlight", led_type: "LED type", brightness_min: "Minimum brightness", border: "Limit",
  situation_set: "Mode", time_total: "Travel time", temp_set: "Target temperature", mode: "Mode", fan_speed_enum: "Fan speed", eco: "Eco",
};
// Datapoints only cameras have (Tuya's IPC set): a camera of a type not listed above, or a device with a camera in it
const CAMERA_CODE = /^(basic_(private|osd|nightvision|wdr|anti_flicker)|nightvision_mode|movement_detect_pic|ipc_\w+|ptz_\w+|wireless_awake)$/;
// Their names and option words (Tuya's IPC set gives codes and numbers): these win over the platform's own name
const CAMERA_LABELS: Record<string, string> = {
  basic_flip: "Flip picture", basic_osd: "Time on picture", basic_private: "Privacy mode", basic_nightvision: "Night vision", nightvision_mode: "Night vision", basic_wdr: "Wide dynamic range", basic_anti_flicker: "Anti-flicker", basic_indicator: "Indicator light", basic_device_volume: "Volume",
  motion_switch: "Motion detection", motion_sensitivity: "Motion sensitivity", motion_tracking: "Motion tracking", motion_record: "Record motion", motion_area_switch: "Motion area on", motion_area: "Motion area", decibel_switch: "Sound detection", decibel_sensitivity: "Sound sensitivity",
  record_switch: "Recording", record_mode: "Recording mode", siren_switch: "Siren", ipc_auto_siren: "Automatic siren", siren_sound: "Siren sound", sd_storge: "SD card", sd_status: "SD card status", sd_format: "Erase SD card", sd_format_state: "SD card erasing",
};
const CAMERA_OPTIONS: Record<string, Record<string, string>> = {
  basic_nightvision: { 0: "Automatic", 1: "Off", 2: "On" }, basic_anti_flicker: { 0: "Off", 1: "50 Hz", 2: "60 Hz" }, motion_sensitivity: { 0: "Low", 1: "Medium", 2: "High" },
  decibel_sensitivity: { 0: "Low", 1: "High" }, record_mode: { 1: "Events only", 2: "Always" }, nightvision_mode: { auto: "Automatic", ir_mode: "Infrared", color_mode: "Color" },
};
const SD_STATUS: Record<string, string> = { 1: "Fine", 2: "Faulty", 3: "Full", 4: "Being erased", 5: "No card" };

// A camera's values that are codes, in words (raw: total|used|free, one area per region in % of the picture); null: any other value
function cameraWords(code: string, value: unknown): string | null {
  if (code === "sd_status") return SD_STATUS[String(value)] ?? null;
  if (code === "sd_format_state" && typeof value === "number") return value === -2002 ? "No card" : value === -2000 || (value > 0 && value < 100) ? `Erasing${value > 0 ? ` ${value}%` : ""}` : value < 0 ? "Failed" : "Not erasing";
  if (code === "sd_storge" && /^\d+\|\d+\|\d+$/.test(String(value))) {
    const [total, used] = String(value).split("|").map(Number), size = total > 2 ** 31 ? 1e9 : 1e6;   // KB by the standard; some send bytes
    return total ? `${(used / size).toFixed(1)} of ${(total / size).toFixed(1)} GB used` : "No card";
  }
  if (code !== "motion_area") return null;
  try {
    const { num, ...areas } = JSON.parse(String(value)) as { num: number } & Record<string, { x: number; y: number; xlen: number; ylen: number }>;
    const whole = Object.values(areas).some(a => a?.x === 0 && a.y === 0 && a.xlen >= 100 && a.ylen >= 100);
    return typeof num !== "number" ? null : whole ? "Whole picture" : `${num} area${num === 1 ? "" : "s"}`;
  } catch { return null; }
}
const optionLabel = (code: string, v: string) => CAMERA_OPTIONS[code]?.[v] ?? codeLabel(v);
const nonLatin = (s: string) => /[^\u0000-\u024f\u2000-\u206f]/.test(s);
const codeLabel = (code: string) => code.charAt(0).toUpperCase() + code.slice(1).replace(/_/g, " ");

function labelOf(code: string, name?: string) {
  if (CAMERA_LABELS[code]) return CAMERA_LABELS[code];
  if (name?.trim() && !nonLatin(name)) return name.trim();
  const n = code.match(/^(.*?)_(\d+)$/);
  if (n && LABELS[n[1]]) return `${LABELS[n[1]]} ${n[2]}`;
  return LABELS[code] ?? codeLabel(code);
}

// The product's name, or (when it isn't in a Latin script) the category's English name with any Latin part kept: 插座(T34) → Socket (T34)
function modelOf(product?: string, category?: string) {
  if (!product || !nonLatin(product)) return product;
  const latin = product.replace(/[^\u0020-\u024f]/g, "").replace(/\s+/g, " ").trim();
  const name = CATEGORIES[category ?? ""]?.[1];
  return [name, latin].filter(Boolean).join(" ") || undefined;
}

// Each device's datapoints as last read (raw): the device page builds its controls from these
const lastValues = ((globalThis as { __tiberiusTuyaValues?: Map<string, Record<string, unknown>> }).__tiberiusTuyaValues ??= new Map());

// Covers (standard instruction set, category cl): control = open / stop / close, percent_control = where to go,
// percent_state = where it is (many motors have percent_control only). _2 / _3 are a second and third curtain on the
// same device. Tiberius always shows and takes 0 = closed, 100 = open.
const COVER_CONTROL = /^control(_\d)?$/;
const COVER_POSITION = /^percent_control(_\d)?$/;

// Most motors count the other way (0 = open, 100 = closed); a curtain switch (clkg) does unless its motor direction is
// "back". Products known to differ, from Home Assistant's list (tuya-device-handlers, docs/inverted-covers.md):
// reversed "never", or only in one motor direction
const REVERSED: Partial<Record<string, "never" | "forward" | "back">> = {
  "68nvbio9": "never", cf1sl3tj: "never", dqy15zxy: "never", nfq1essvr99qsvvd: "never", crfwyri5jzt5cxec: "forward", csgb8eqhczvjaetl: "back",
};
const NO_POSITION = new Set(["xyakonle1azq2xgn"]);      // always reports 0
const TARGET_ONLY = new Set(["b9oa3zocv4qq47iy"]);      // its percent_state never moves
type CoverInfo = { category?: string; product_id?: string };

// The device's own number for a position, and back (the same sum both ways)
function coverPosition(d: CoverInfo, values: Record<string, unknown>, position: number) {
  const rule = REVERSED[d.product_id ?? ""] ?? (d.category === "clkg" ? "forward" : "always");
  const direction = values.control_back_mode === "back" ? "back" : "forward";
  return rule === "always" || rule === direction ? 100 - position : position;
}

// A cover's buttons, its position slider (where it is now) and its state, worked out from the position: work_state is
// only the motor's last direction and stays "opening" long after the cover has stopped. `used`: the datapoints these
// stand for, not listed again
function coverOf(d: CoverInfo, status: { code: string; value: unknown }[]) {
  const values = Object.fromEntries(status.map(s => [s.code, s.value]));
  const controls: DeviceControl[] = [];
  const readings: Reading[] = [];
  const used = new Set<string>();
  for (const s of status) {
    const control = s.code.match(COVER_CONTROL);
    if (control) {
      const suffix = control[1] ? ` ${control[1].slice(1)}` : "";
      for (const v of ["open", "stop", "close"]) controls.push({ type: "button", key: `${s.code}:${v}`, label: `${codeLabel(v)}${suffix}` });
    }
    const position = s.code.match(COVER_POSITION);
    if (!position || typeof s.value !== "number") continue;
    const n = position[1] ?? "";
    used.add(s.code);
    if (NO_POSITION.has(d.product_id ?? "")) { used.add(`percent_state${n}`); continue; }
    const now = values[`percent_state${n}`];
    const value = Math.min(100, Math.max(0, coverPosition(d, values, typeof now === "number" && !TARGET_ONLY.has(d.product_id ?? "") ? now : s.value)));
    const suffix = n ? ` ${n.slice(1)}` : "";
    controls.push({ type: "number", key: s.code, label: `Position${suffix}`, value, min: 0, max: 100, step: 1, unit: "%" });
    readings.push({ key: `work_state${n}`, label: `State${suffix}`, value: value === 0 ? "Closed" : value === 100 ? "Open" : "Partly open", track: true, quiet: true });
    for (const code of ["percent_state", "work_state", "situation_set"]) used.add(`${code}${n}`);
  }
  return { controls, readings, used };
}

const CONTACT = /^(door|window)?_?contact(_state)?(_\d+)?$/;   // true: open (Tuya's standard set for door sensors)

// A value as a reading: a door's contact as Open/Closed, other booleans as On/Off; words (states like "open", "standby") are tracked in the history,
// numbers (measurements) are not, nor long texts (encoded data, not a state). Empty values (unset timers) are left out.
function toReading(code: string, value: unknown): Reading {
  const said = cameraWords(code, value);
  if (said !== null) return { key: code, label: labelOf(code), value: said, group: "diagnostic" };
  const text = typeof value === "boolean" ? CONTACT.test(code) ? (value ? "Open" : "Closed") : (value ? "On" : "Off") : String(value);
  const word = typeof value === "string" && value.length <= 40;
  return { key: code, label: labelOf(code), value: word ? codeLabel(value) : text, track: typeof value === "boolean" || word };
}

// An energy meter's phase: 8 packed bytes (voltage ÷ 10, current in mA, power in W), as Home Assistant reads them
function phaseOf(code: string, value: unknown): Reading[] {
  const m = code.match(/^phase_([abc])$/);
  const b = m && typeof value === "string" ? Buffer.from(value, "base64") : null;
  if (!m || !b || b.length < 8) return [];
  const name = `Phase ${m[1].toUpperCase()}`;
  return [
    { key: `${code}:voltage`, label: `${name} voltage`, value: `${b.readUInt16BE(0) / 10} V` },
    { key: `${code}:current`, label: `${name} current`, value: `${b.readUIntBE(2, 3) / 1000} A` },
    { key: `${code}:power`, label: `${name} power`, value: `${b.readUIntBE(5, 3)} W` },
  ];
}

// Every datapoint that no control or reading shows, as it came: raw data, empty values, and those without a name
function reportOf(device: Device, missed: DeviceReport["missed"] = []): DeviceReport {
  const shown = new Set([...device.controls, ...device.readings].map(x => x.key.split(":")[0]));
  const more = Object.entries(lastValues.get(device.id) ?? {}).filter(([code]) => !shown.has(code)).map(([code, value]) => {
    const text = value === null || value === undefined || value === "" ? "—" : typeof value === "object" ? JSON.stringify(value) : String(value);
    return { label: UNNAMED.test(code) ? `Datapoint ${code.slice(3)} (no name)` : `${labelOf(code)} (${code})`, value: text.length > 120 ? `${text.slice(0, 120)}…` : text };
  });
  return { more, missed };
}

function toDevice(d: TuyaDevice, via: "local" | "cloud"): Device {
  const status = d.status ?? [];
  const switches = status.filter(s => SWITCH_CODE.test(s.code) && typeof s.value === "boolean");
  const cover = coverOf(d, status);
  const controls: DeviceControl[] = [
    ...switches.map(s => ({ type: "switch" as const, key: s.code, label: switches.length === 1 ? "Power" : switchLabel(s.code), on: s.value as boolean })),
    ...cover.controls,
  ];
  const phases = status.flatMap(s => phaseOf(s.code, s.value));
  const controlled = new Set([...controls.map(c => c.key.split(":")[0]), ...cover.used, ...phases.map(r => r.key.split(":")[0]), ...status.filter(s => UNNAMED.test(s.code)).map(s => s.code)]);
  // Every other datapoint as reported, but not data for programs ({…}: in the report only) (numbers are scaled with the specification, when known)
  const readings = [...cover.readings, ...phases, ...status.filter(s => !controlled.has(s.code) && ["string", "number", "boolean"].includes(typeof s.value) && s.value !== "" && (cameraWords(s.code, s.value) !== null || !/^[{[]/.test(String(s.value)))).map(s => toReading(s.code, s.value))];
  const category = CATEGORIES[d.category ?? ""];
  const details = [
    ...(d.product_name ? [{ label: "Product", value: modelOf(d.product_name, d.category)! }] : []),
    ...(d.category ? [{ label: "Category", value: category ? `${category[1]} (${d.category})` : d.category }] : []),
    { label: "Device id", value: d.id },
  ];
  const camera = category?.[0] === "camera" || status.some(s => CAMERA_CODE.test(s.code));
  const kind = category?.[0] ?? (camera ? "camera" : undefined) ?? (controls.length ? "switch" : readings.length ? "sensor" : "other");
  lastValues.set(d.id, Object.fromEntries(status.map(s => [s.code, s.value])));
  return { id: d.id, name: d.name, model: modelOf(d.product_name, d.category), kind, online: d.online, via, controls, readings, details, ...(camera ? { live: true } : {}) };
}

// ── Cloud inventory, local first ──

async function cloudDevices(c: TuyaConfig): Promise<TuyaDevice[]> {
  const devices: TuyaDevice[] = [];
  let lastRowKey = "";
  // Pages of 50; capped so a misbehaving cursor can never loop forever
  for (let page = 0; page < 40; page++) {
    const r = await api<{ devices: TuyaDevice[]; has_more: boolean; last_row_key?: string }>(c, "GET", "/v1.0/iot-01/associated-users/devices", {
      query: { size: "50", ...(lastRowKey ? { last_row_key: lastRowKey } : {}) },
    });
    devices.push(...r.devices);
    if (!r.has_more || !r.last_row_key) break;
    lastRowKey = r.last_row_key;
  }
  return devices;
}

const INVENTORY_AGE = 10 * 60_000;     // read again in the background when older
const refreshing = shared("tuya refreshing", () => new Set<number>());
const scanning = shared("tuya scanning", () => new Set<number>());

// Devices behind a hub: their address there. Without it (the project may not have that service) they are just "Hub"
async function nodesOf(c: TuyaConfig, ids: string[]) {
  const nodes = new Map<string, string>();
  for (let n = 0; n < ids.length; n += 20) {
    try {
      const r = await api<{ list?: { id: string; node_id?: string }[] }>(c, "GET", "/v1.3/iot-03/devices", { query: { device_ids: ids.slice(n, n + 20).join(","), page_size: "20" } });
      for (const d of r.list ?? []) if (d.node_id) nodes.set(d.id, d.node_id);
    } catch { break; }
  }
  return nodes;
}

// Tuya has no field for the radio. The product's name may say it; else the address: 64 bits is a Zigbee address, 48 bits
// (a MAC) a Bluetooth one
function radioOf(d: TuyaLink): Radio | undefined {
  if (!d.sub) return undefined;
  if (/zigbee/i.test(d.product ?? "")) return "zigbee";
  if (/bluetooth|\bble\b/i.test(d.product ?? "")) return "bluetooth";
  return /^[\da-f]{16}$/i.test(d.node ?? "") ? "zigbee" : /^([\da-f]{2}:?){5}[\da-f]{2}$/i.test(d.node ?? "") ? "bluetooth" : "hub";
}

// The cloud list, merged into the inventory: what was learned locally (address, version, datapoint numbers) is kept
async function refreshInventory(i: Integration, c: TuyaConfig) {
  const cloud = await cloudDevices(c);
  const data = await linkData(i.id);
  const old = new Map((data.tuya ?? []).map(d => [d.id, d]));
  const nodes = await nodesOf(c, cloud.filter(d => d.sub && !old.get(d.id)?.node).map(d => d.id));
  const tuya: TuyaLink[] = cloud.map(d => ({
    ...old.get(d.id), id: d.id, name: d.name, category: d.category, product: d.product_name, productId: d.product_id, key: d.local_key || undefined, sub: !!d.sub, node: d.sub ? nodes.get(d.id) ?? old.get(d.id)?.node : undefined,
    // A new local key (the device was paired again) invalidates what was found with the old one
    ...(old.get(d.id)?.key && old.get(d.id)?.key !== d.local_key ? { ip: undefined, version: undefined } : {}),
  }));
  await saveLinkData(i.id, { ...(await linkData(i.id)), tuya, inventoryAt: Date.now() });
  return { cloud: new Map(cloud.map(d => [d.id, d])), tuya };
}

const dpNumbers = (l: TuyaLink) => new Map([...(l.status ?? []), ...(l.functions ?? [])].filter(x => x.dp_id !== undefined).map(x => [x.code, String(x.dp_id)]));

// The device's datapoints read on the local network, as codes; null when it can't be reached there
async function readLocal(l: TuyaLink): Promise<{ code: string; value: unknown }[] | null> {
  if (!l.ip || !l.version || !l.key || l.sub) return null;
  const numbers = dpNumbers(l);
  if (!numbers.size) return null;
  // Kept open (push): what it last sent, without a new connection
  const live = lives.get(l.id);
  if (live?.open && live.target.ip === l.ip) return codesOf(l, live.dps!);
  try {
    return codesOf(l, await tuyaLocalStatus({ id: l.id, ip: l.ip, key: l.key, version: l.version as TuyaVersion, dps: [...new Set(numbers.values())] }));
  } catch { return null; }
}

const UNNAMED = /^dp_\d+$/;

// Datapoints by number → by code, over the last known values
function codesOf(l: TuyaLink, dps: Record<string, unknown>) {
  const values = { ...lastValues.get(l.id) };
  const known = dpNumbers(l);
  for (const [code, dp] of known) if (dp in dps) values[code] = translate(l, code, dps[dp], "standard");
  // A datapoint the cloud gave no name for is kept by its number: it is in the device's report, never dropped
  const named = new Set(known.values());
  for (const [dp, value] of Object.entries(dps)) if (!named.has(dp)) values[`dp_${dp}`] = value;
  for (const code of Object.keys(values)) if (UNNAMED.test(code) && named.has(code.slice(3))) delete values[code];
  return Object.entries(values).map(([code, value]) => ({ code, value }));
}

// Datapoint numbers (needed to talk to the device locally): the v1.1 specifications carry them as dp_id; else the
// things data model (v2.0) as abilityId
async function datapoints(c: TuyaConfig, id: string): Promise<{ functions: TuyaSpec[]; status: TuyaSpec[] } | null> {
  const path = encodeURIComponent(id);
  const spec = await api<{ functions?: TuyaSpec[]; status?: TuyaSpec[] }>(c, "GET", `/v1.1/devices/${path}/specifications`).catch(() => null);
  if (spec && [...(spec.functions ?? []), ...(spec.status ?? [])].some(x => x.dp_id !== undefined)) return { functions: spec.functions ?? [], status: spec.status ?? [] };
  return modelSpecs(c, id).catch(() => null);
}

// Every datapoint of the device's own data model (null when it has none)
async function modelSpecs(c: TuyaConfig, id: string): Promise<{ functions: TuyaSpec[]; status: TuyaSpec[] } | null> {
  const r = await api<{ model?: string }>(c, "GET", `/v2.0/cloud/thing/${encodeURIComponent(id)}/model`);
  try {
    const model = JSON.parse(r?.model ?? "") as { services?: { properties?: { abilityId: number; code: string; accessMode?: string; name?: string; typeSpec?: Record<string, unknown> & { type?: string } }[] }[] };
    const TYPES: Record<string, string> = { bool: "Boolean", enum: "Enum", value: "Integer", string: "String", raw: "Raw", bitmap: "Bitmap", json: "Json" };
    const all = (model.services ?? []).flatMap(x => x.properties ?? []).map(p => {
      const { type, ...rest } = p.typeSpec ?? {};
      return { code: p.code, dp_id: p.abilityId, type: TYPES[type ?? ""] ?? "String", values: JSON.stringify(rest), name: p.name, writable: (p.accessMode ?? "").includes("w") };
    });
    if (!all.length) return null;
    const plain = (x: (typeof all)[number]) => ({ code: x.code, dp_id: x.dp_id, type: x.type, values: x.values, name: x.name });
    return { functions: all.filter(x => x.writable).map(plain), status: all.map(plain) };
  } catch { return null; }
}

// The specification (v1.1) gives the cloud's standard option names; on the local network the device uses its own,
// from the things data model: relay_status is power_off / power_on / last in the cloud but off / on / memory on most
// sockets. Each enum whose names differ is kept as { code: the device's names }, matched by datapoint number.
//
// The specification also lists only the standard datapoints; the model has all of them, so the rest are added from it.
type Learned = Pick<TuyaLink, "native" | "functions" | "status" | "full">;
async function learnModel(c: TuyaConfig, l: TuyaLink): Promise<Learned> {
  const known = new Set(dpNumbers(l).values());
  const codes = new Set(dpNumbers(l).keys());
  const all = await modelSpecs(c, l.id);
  const fresh = (list: TuyaSpec[]) => list.filter(x => !known.has(String(x.dp_id)) && !codes.has(x.code));
  return {
    native: l.native ?? await nativeOptions(c, l), full: true,
    functions: [...(l.functions ?? []), ...fresh(all?.functions ?? [])], status: [...(l.status ?? []), ...fresh(all?.status ?? [])],
  };
}

async function nativeOptions(c: TuyaConfig, l: TuyaLink): Promise<Record<string, string[]>> {
  const enums = [...(l.functions ?? []), ...(l.status ?? [])].filter(x => x.type === "Enum" && x.dp_id !== undefined);
  if (!enums.length) return {};
  const r = await api<{ model?: string }>(c, "GET", `/v2.0/cloud/thing/${encodeURIComponent(l.id)}/model`);
  const model = JSON.parse(r.model ?? "{}") as { services?: { properties?: { abilityId: number; typeSpec?: { type?: string; range?: unknown[] } }[] }[] };
  const byDp = new Map((model.services ?? []).flatMap(x => x.properties ?? []).map(p => [p.abilityId, p.typeSpec]));
  const native: Record<string, string[]> = {};
  for (const e of enums) {
    const own = byDp.get(e.dp_id!);
    const standard = rangeOf(e).range?.map(String) ?? [];
    if (own?.type !== "enum" || !Array.isArray(own.range)) continue;
    const names = own.range.map(String);
    if (names.length === standard.length && names.some((v, n) => v !== standard[n])) native[e.code] = names;
  }
  return native;
}

// One option between the device's own name and the cloud's standard one (same position in both lists)
const PAIRS: Record<string, string> = { off: "power_off", on: "power_on", memory: "last" };
function translate(l: TuyaLink, code: string, value: unknown, to: "standard" | "native"): unknown {
  const own = l.native?.[code];
  if (!own || typeof value !== "string") return value;
  const spec = [...(l.functions ?? []), ...(l.status ?? [])].find(x => x.code === code);
  const standard = spec ? rangeOf(spec).range?.map(String) ?? [] : [];
  const [from, into] = to === "standard" ? [own, standard] : [standard, own];
  const at = from.indexOf(value);
  if (at >= 0 && into[at] !== undefined) return into[at];
  // Lists in another order: the known renames
  const pair = to === "standard" ? PAIRS[value] : Object.keys(PAIRS).find(k => PAIRS[k] === value);
  return pair && into.includes(pair) ? pair : value;
}

// What each device's datapoints are, read once in the background: the units, scales and options of a device only the
// cloud reaches (without them its list values are raw: 235 for 23.5 °C), and the data model of one found locally; one that fails
// is tried again after a few hours (the free cloud plan allows few calls)
const naming = shared("tuya naming", () => new Set<number>());
const modelFailed = shared("tuya modelFailed", () => new Map<string, { at: number; why: string }>());
const MODEL_RETRY = 6 * 3600_000;
function learnNativeOptions(i: Integration, c: TuyaConfig, tuya: TuyaLink[]) {
  const cloudOnly = (d: TuyaLink) => !d.functions && !d.status;
  const todo = tuya.filter(d => (cloudOnly(d) || (!d.full && dpNumbers(d).size && d.ip)) && Date.now() - (modelFailed.get(d.id)?.at ?? 0) > MODEL_RETRY);
  if (!todo.length || naming.has(i.id)) return;
  naming.add(i.id);
  (async () => {
    const learned = new Map<string, Learned>();
    for (const d of todo) {
      try { learned.set(d.id, cloudOnly(d) ? await datapoints(c, d.id) ?? await specification(c, d.id) : await learnModel(c, d)); modelFailed.delete(d.id); }
      catch (err) { modelFailed.set(d.id, { at: Date.now(), why: err instanceof Error ? err.message : String(err) }); }
    }
    if (!learned.size) return;
    const data = await linkData(i.id);
    await saveLinkData(i.id, { ...data, tuya: (data.tuya ?? []).map(d => learned.has(d.id) ? { ...d, ...learned.get(d.id) } : d) });
    refresh(i.id);   // what it added shows at once
  })().catch(() => {}).finally(() => naming.delete(i.id));
}

// Other integrations' device addresses: the networks worth scanning
async function knownAddresses() {
  const known: string[] = [];
  for (const o of await listIntegrations()) {
    if (o.config.provider === "broadlink") known.push(...o.config.hosts);
    if (o.config.provider === "reolink" || o.config.provider === "frigate") known.push(o.config.host.replace(/:\d+$/, ""));
    if (o.config.provider === "rtsp") known.push(...o.config.cameras.map(x => new URL(x.url.replace(/^rtsp/, "http")).hostname));
    if (o.config.provider === "shelly") known.push(...((await linkData(o.id)).shelly ?? []).flatMap(d => d.ip ? [d.ip] : []));
  }
  return known;
}

export const searchingLocally = (integrationId: number) => scanning.has(integrationId);

// Searches the local network for the devices not found there yet, then reads their datapoint numbers from the cloud
// once. Runs by itself only once, after the integration is added; after that only from the integration's Search for
// Devices button (a search takes about half a minute and touches every address on the network, so it isn't repeated
// in the background). Gives what it found in one line, for that button.
async function searchLocally(i: Integration, c: TuyaConfig, missing: TuyaLink[]): Promise<{ found: number; line: string }> {
  if (scanning.has(i.id)) return { found: 0, line: "A search is already running" };
  scanning.add(i.id);
  refresh(i.id);   // open pages show "searching the local network…"
  try {
    let line = "";
    const found = await discoverTuya(missing.map(d => ({ id: d.id, key: d.key! })), await knownAddresses(), l => { line = l; });
    const data = await linkData(i.id);
    if (!data.tuya) return { found: 0, line: "The account changed during the search" };   // nothing to keep it with
    const tuya = await Promise.all(data.tuya.map(async d => {
      const f = found.get(d.id);
      if (!f) return d;
      const known = dpNumbers(d).size > 0;
      const spec = known ? null : await datapoints(c, d.id);
      const next = { ...d, ip: f.ip, version: f.version, ...(spec ?? {}) };
      return next.full ? next : { ...next, ...await learnModel(c, next).catch(() => ({})) };
    }));
    await saveLinkData(i.id, { ...data, tuya, scannedAt: Date.now() });
    for (const d of missing) if (found.has(d.id)) localResult(i.id, d.id, true);   // try it locally on the next read
    return { found: found.size, line };
  } finally {
    scanning.delete(i.id);
    refresh(i.id);   // what it found shows at once
  }
}

// The integration's Search for Devices button: the cloud's device list is read again (devices added in the app since),
// then the local network is searched for every device with a local key that isn't reached there yet
export async function searchTuyaDevices(i: Integration): Promise<string> {
  const c = i.config as TuyaConfig;
  const before = new Set(((await linkData(i.id)).tuya ?? []).map(d => d.id));
  const { tuya } = await refreshInventory(i, c);
  const added = tuya.filter(d => !before.has(d.id)).length;
  const reachedLocally = await Promise.all(tuya.map(async d => !!(d.ip && d.version && d.key && !d.sub) && !!(await readLocal(d))));
  const missing = tuya.filter((d, n) => d.key && !d.sub && !reachedLocally[n]);
  const cloudPart = added ? `${added} new device${added === 1 ? "" : "s"} in the Tuya account` : "No new devices in the Tuya account";
  if (!missing.length) return `${cloudPart}; every device with a local key is already reached on the local network`;
  const { found, line } = await searchLocally(i, c, missing);
  return `${cloudPart}; found ${found} of ${missing.length} on the local network${line ? ` (${line})` : ""}`;
}

// Why a device is (or isn't) reached on the local network: shown with its details
function connectionNote(d: TuyaLink, local: boolean, searching: boolean) {
  if (local) return `Local network: ${d.ip}`;
  const radio = radioOf(d);
  if (radio) return `${radio === "hub" ? "Hub (Zigbee or Bluetooth)" : RADIOS[radio]}: its hub passes on what it says, through the Tuya cloud`;
  if (!d.key) return "Cloud: the cloud gave no local key for it";
  if (searching) return "Cloud for now: searching the local network…";
  if (!d.ip) return "Cloud: not found on the local network";
  if (!dpNumbers(d).size) return `Cloud: found at ${d.ip}, but the cloud gave no datapoint numbers`;
  return `Cloud: found at ${d.ip}, but it didn't answer there (tried again in a few minutes)`;
}

export async function listTuyaDevices(i: Integration): Promise<Device[]> {
  const c = i.config as TuyaConfig;
  const data = await linkData(i.id);
  let tuya = data.tuya;
  let cloud: Promise<Map<string, TuyaDevice>> | null = null;
  if (!tuya) {
    const fresh = await refreshInventory(i, c);
    tuya = fresh.tuya;
    cloud = Promise.resolve(fresh.cloud);
  } else if (Date.now() - (data.inventoryAt ?? 0) > INVENTORY_AGE && !refreshing.has(i.id)) {
    refreshing.add(i.id);
    refreshInventory(i, c).catch(() => {}).finally(() => refreshing.delete(i.id));
  }
  const reachable = (d: TuyaLink) => !!(d.ip && d.version && d.key && !d.sub) && !triedRecently(i.id, d.id);
  // The cloud list only for devices that don't answer locally: started at once when some are known not to
  const viaCloud = () => {
    if (!cloud) { cloud = cloudDevices(c).then(list => new Map(list.map(d => [d.id, d]))); cloud.catch(() => {}); }
    return cloud;
  };
  if (tuya.some(d => !reachable(d))) viaCloud();
  const local = await Promise.all(tuya.map(async d => {
    if (!reachable(d)) return null;
    const values = await readLocal(d);
    localResult(i.id, d.id, !!values);
    return values;
  }));
  // The cloud failing is only an error when no device answered locally either
  let failure = "";
  const fromCloud = local.some(x => !x) ? await viaCloud().catch((err: unknown) => { if (!local.some(Boolean)) throw err; failure = err instanceof Error ? err.message : String(err); return null; }) : null;
  // Devices with a local key not answering locally: searched for once, right after the integration is added (then
  // only from the Search for Devices button)
  const missing = tuya.filter((d, n) => d.key && !d.sub && !local[n]);
  if (missing.length && !(await linkData(i.id)).scannedAt) searchLocally(i, c, missing).catch(err => console.error(`[integration:tuya] ${i.name}: local search failed: ${err instanceof Error ? err.message : err}`));
  learnNativeOptions(i, c, tuya);
  const searching = scanning.has(i.id);
  syncs.get(i.id)?.(tuya);
  return tuya.map((d, n) => (failure && !local[n] ? lastFromCloud(i.id, d.id, failure) : undefined) ?? deviceOf(d, local[n], fromCloud?.get(d.id), searching)).sort((a, b) => a.name.localeCompare(b.name));
}

function deviceOf(d: TuyaLink, local: { code: string; value: unknown }[] | null, cloud: TuyaDevice | undefined, searching: boolean): Device {
  const base = { id: d.id, name: d.name, category: d.category, product_id: d.productId, product_name: d.product };
  const device = local
    ? withSpec(toDevice({ ...base, online: true, status: local }, "local"), d)
    : withSpec(toDevice(cloud ?? { ...base, online: false }, "cloud"), d);
  const protocol = d.version ? [{ label: "Protocol", value: d.version }] : [];
  const failed = !d.full && modelFailed.get(d.id);
  const missed = failed ? [{ what: "Names of the device's own datapoints", why: failed.why }] : [];
  const radio = radioOf(d);
  return { ...device, ...(local ? { ip: d.ip } : {}), ...(radio ? { radio } : {}), details: [...device.details, { label: "Connection", value: connectionNote(d, !!local, searching) }, ...protocol], report: reportOf(device, missed) };
}

// ── Pushes: a connection kept open to each device found on the local network ──

const lives = ((globalThis as { __tiberiusTuyaLive?: Map<string, TuyaLive> }).__tiberiusTuyaLive ??= new Map());
const syncs = ((globalThis as { __tiberiusTuyaSync?: Map<number, (links: TuyaLink[]) => void> }).__tiberiusTuyaSync ??= new Map());

// Every device with an address, a local key and datapoint numbers gets its connection; each change it sends becomes
// that device's state at once (no read, no cloud call). The connections follow the inventory: a device found at a new
// address after a search is connected there on the next read.
export function watchTuya(i: Integration, emit: PushEmit) {
  const mine = new Map<string, TuyaLive>();
  const report = () => emit.covers([...mine].filter(([, l]) => l.open).map(([id]) => id));
  const sync = (links: TuyaLink[]) => {
    const wanted = new Map(links.filter(l => l.ip && l.version && l.key && !l.sub && dpNumbers(l).size).map(l => [l.id, l]));
    for (const [id, live] of mine) {
      const l = wanted.get(id);
      if (!l || l.ip !== live.target.ip || l.version !== live.target.version || l.key !== live.target.key) {
        live.stop();
        mine.delete(id);
        if (lives.get(id) === live) lives.delete(id);
      }
    }
    for (const [id, l] of wanted) {
      if (mine.has(id)) continue;
      const target = { id, ip: l.ip!, key: l.key!, version: l.version as TuyaVersion, dps: [...new Set(dpNumbers(l).values())] };
      const live = new TuyaLive(target, async dps => {
        const link = (await linkData(i.id)).tuya?.find(x => x.id === id) ?? l;
        localResult(i.id, id, true);
        emit.devices([deviceOf(link, codesOf(link, dps), undefined, scanning.has(i.id))]);
      }, () => { report(); emit.changed(); });   // opened or closed: read once (the integration's status, the others)
      mine.set(id, live);
      lives.get(id)?.stop();
      lives.set(id, live.start());
    }
    report();
  };
  syncs.set(i.id, sync);
  linkData(i.id).then(d => { if (syncs.get(i.id) === sync) sync(d.tuya ?? []); }).catch(() => {});
  return () => {
    if (syncs.get(i.id) === sync) syncs.delete(i.id);
    for (const [id, live] of mine) { live.stop(); if (lives.get(id) === live) lives.delete(id); }
    mine.clear();
  };
}

interface Spec { code: string; type: string; values: string; name?: string }
type Range = { range?: unknown[]; label?: unknown[]; unit?: string; scale?: number; min?: number; max?: number; step?: number };

function rangeOf(spec: Spec): Range {
  try { return JSON.parse(spec.values) as Range; } catch { return {}; }
}

// With the specification already known (devices found locally): scaled values in the list too
function withSpec(device: Device, l: TuyaLink): Device {
  return l.functions || l.status ? applySpec(device, { functions: l.functions, status: l.status }) : device;
}

// The specification gives each datapoint's unit and scale (shown value = raw ÷ 10^scale), the on/off datapoints the
// list didn't recognise as switches, every option list (Enum) and every adjustable number (Integer) with its range.
// Raw and Json datapoints (timers, schedules) are only in the device's report. Power (cur_power) and energy (add_ele) become the device's.
function applySpec(device: Device, r: { functions?: Spec[]; status?: Spec[] }): Device {
  const raw = lastValues.get(device.id) ?? {};
  const status = new Map((r.status ?? []).map(x => [x.code, x]));
  const known = new Set(device.controls.map(x => x.key.split(":")[0]));
  const extra: DeviceControl[] = [];
  const hidden = new Set([...(r.status ?? []), ...(r.functions ?? [])].filter(x => x.type === "Raw" || x.type === "Json").map(x => x.code));
  for (const f of r.functions ?? []) {
    if (known.has(f.code) || hidden.has(f.code) || (COVER_POSITION.test(f.code) && raw[f.code] !== undefined)) continue;
    const label = labelOf(f.code, f.name);
    const range = rangeOf(f);
    if (f.type === "Boolean") {
      if (typeof raw[f.code] === "boolean") extra.push({ type: "switch", key: f.code, label, on: raw[f.code] as boolean });
    } else if (f.type === "Enum" && Array.isArray(range.range) && range.range.length) {
      const values = range.range.map(String);
      // A cover's open / stop / close are buttons, not a list
      if (values.includes("open") && values.includes("close")) {
        for (const v of values.filter(v => ["open", "stop", "close"].includes(v))) extra.push({ type: "button", key: `${f.code}:${v}`, label: `${label}: ${codeLabel(v)}` });
      } else {
        // A value the device reports outside the list is offered too, so the list never shows blank
        const current = raw[f.code] === undefined ? "" : String(raw[f.code]);
        const options = current && !values.includes(current) ? [...values, current] : values;
        extra.push({ type: "select", key: f.code, label, value: current, options: options.map(v => ({ value: v, label: optionLabel(f.code, v) })) });
      }
    } else if (f.type === "Integer" && typeof range.min === "number" && typeof range.max === "number") {
      extra.push({ type: "number", key: f.code, label, value: typeof raw[f.code] === "number" ? raw[f.code] as number : null, min: range.min, max: range.max, step: range.step || 1, unit: range.unit || undefined, scale: range.scale || 0 });
    }
  }
  const controlled = new Set(extra.map(x => x.key.split(":")[0]));
  let power = device.power, energy = device.energy;
  const readings = device.readings.filter(x => !controlled.has(x.key) && !hidden.has(x.key)).map(x => {
    const spec = status.get(x.key);
    const v = raw[x.key];
    if (x.quiet || x.key.startsWith("phase_") || cameraWords(x.key, v) !== null) return x;   // worked out: not the datapoint's own value or name
    const labelled = { ...x, label: labelOf(x.key, spec?.name) };
    // Faults are one bit each, named by the specification
    if (spec?.type === "Bitmap" && typeof v === "number") {
      const names = rangeOf(spec).label ?? [];
      const on = Array.from({ length: 31 }, (_, n) => n).filter(n => v & (1 << n)).map(n => codeLabel(String(names[n] ?? `Fault ${n + 1}`)));
      return { ...labelled, value: on.length ? on.join(", ") : "None", track: true };
    }
    if (spec?.type !== "Integer" || typeof v !== "number") return labelled;
    const { unit, scale } = rangeOf(spec);
    const value = Math.round(v / 10 ** (scale ?? 0) * 1000) / 1000;
    if (x.key === "cur_power" && (!unit || unit === "W")) power = value;
    if (x.key === "add_ele" && (!unit || unit === "kwh" || unit === "kWh")) energy = value * 1000;
    return { ...labelled, value: `${value}${unit ? ` ${unit}` : ""}` };
  });
  return { ...device, power, energy, controls: [...device.controls.filter(x => !controlled.has(x.key)), ...extra], readings };
}

// One device's page: the specification the local search already read, else the cloud's (IoT Core's, else the older
// Smart Home one)
export async function withTuyaSpecification(i: Integration, device: Device): Promise<Device> {
  const l = (await linkData(i.id)).tuya?.find(x => x.id === device.id);
  // Read through the cloud: its list has only the standard datapoints; the device's page asks for all of them
  const missed: DeviceReport["missed"] = [];
  const all = device.via === "cloud" ? await api<{ properties?: { code: string; dp_id?: number; value: unknown }[] }>(i.config as TuyaConfig, "GET", `/v2.0/cloud/thing/${encodeURIComponent(device.id)}/shadow/properties`)
    .catch((err: unknown) => { missed.push({ what: "The device's own datapoints", why: err instanceof Error ? err.message : String(err) }); return null; }) : null;
  if (all?.properties) lastValues.set(device.id, { ...Object.fromEntries(all.properties.map(p => [p.code, p.value])), ...lastValues.get(device.id) });
  // Applied in the list already; again with what the device's own datapoints added
  const known = l?.functions || l?.status ? { functions: l.functions, status: l.status } : null;
  if (known && !all?.properties) return { ...device, report: reportOf(device, missed) };
  const full = applySpec(device, known ?? await specification(i.config as TuyaConfig, device.id));
  return { ...full, report: reportOf(full, missed) };
}

// The cloud's specification (IoT Core's, else the older Smart Home one): no datapoint numbers
async function specification(c: TuyaConfig, id: string): Promise<{ functions?: Spec[]; status?: Spec[] }> {
  const path = encodeURIComponent(id);
  return api<{ functions?: Spec[]; status?: Spec[] }>(c, "GET", `/v1.0/iot-03/devices/${path}/specification`)
    .catch(() => api<{ functions?: Spec[]; status?: Spec[] }>(c, "GET", `/v1.0/devices/${path}/specifications`));
}

// The address of a camera's stream, for one viewing. The cloud project needs Tuya's video service for it
export async function tuyaStream(i: Integration, deviceId: string, type: "rtsp" | "hls"): Promise<string> {
  const r = await api<{ url?: string }>(i.config as TuyaConfig, "POST", `/v1.0/devices/${encodeURIComponent(deviceId)}/stream/actions/allocate`, { body: { type } }).catch((err: unknown) => {
    const why = err instanceof Error ? err.message : String(err);
    if (!/permission|subscri|authori[sz]ed/i.test(why)) throw err;
    throw Object.assign(new Error(`The Tuya cloud project can't give video. Add the "IoT Video Live Stream" service to it (Tuya Developer Platform → Cloud → the project → Service API). ${why}`), { final: true });
  });
  if (!r?.url || !/^(rtsps?|https):\/\//.test(r.url)) throw new Error("the cloud gave no stream address");
  return r.url;
}

// One datapoint: a switch (true/false), an option or a number; a button's key carries its value (control:open).
// On the local network when the device answers there, else through the cloud.
export async function tuyaAction(i: Integration, deviceId: string, key: string, value: unknown) {
  const m = key.match(/^([A-Za-z0-9_]{1,50})(?::([A-Za-z0-9_]{1,30}))?$/);
  let command = m?.[2] !== undefined && value === undefined ? m[2] : value;
  if (!m || !["boolean", "string", "number"].includes(typeof command)) throw new Error("Unsupported action");
  const l = (await linkData(i.id)).tuya?.find(x => x.id === deviceId);
  if (COVER_POSITION.test(m[1]) && typeof command === "number") command = coverPosition({ category: l?.category, product_id: l?.productId }, lastValues.get(deviceId) ?? {}, command);
  const dp = l ? dpNumbers(l).get(m[1]) : undefined;
  if (l?.ip && l.version && l.key && dp) {
    const live = lives.get(l.id);
    if (live?.open) {
      try { await live.control({ [dp]: translate(l, m[1], command, "native") }); return; } catch { /* a new connection, else the cloud */ }
    }
    try {
      await tuyaLocalControl({ id: l.id, ip: l.ip, key: l.key, version: l.version as TuyaVersion }, { [dp]: translate(l, m[1], command, "native") });
      return;
    } catch { /* through the cloud */ }
  }
  await api(i.config as TuyaConfig, "POST", `/v1.0/iot-03/devices/${encodeURIComponent(deviceId)}/commands`, { body: { commands: [{ code: m[1], value: command }] } });
}
