import crypto from "crypto";
import https from "https";
import type { IncomingHttpHeaders } from "http";
import { like, type Column } from "drizzle-orm";
import { db } from "@/lib/db";
import { dashboards, device_areas, flows, scenes } from "@/lib/db/schema";
import { shared } from "@/lib/shared";
import type { PushEmit } from "./hub";
import { tracked } from "./coverage";
import { keepSocket } from "./socket";
import type { Integration, UnifiConfig } from "./store";
import type { Device, DeviceControl, DeviceReport, Reading } from "./types";
import { again } from "./again";

// A UniFi console (Cloud Gateway, Dream Machine, Cloud Key: UniFi OS), signed in to with a username and password as its own
// page does. Asked what UniFi's own pages use: /proxy/network/api/s/<site>/… for the state, and its events WebSocket, which
// sends a device or a client whenever something about it changes. Sign-in and commands are those of aiounifi
// (github.com/Kane610/aiounifi).

type Json = Record<string, unknown>;
interface State { devices: Map<string, Json>; clients: Map<string, Json>; users: Map<string, Json>; networks: Json[]; health: Json[]; missed: DeviceReport["missed"] }
const states = shared("unifi state", () => new Map<number, State>());

const num = (v: unknown) => { const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN; return Number.isFinite(n) ? n : undefined; };
const str = (v: unknown) => typeof v === "string" && v.trim() ? v.trim() : undefined;
const rows = (v: unknown) => Array.isArray(v) ? v as Json[] : [];
const base = (c: UnifiConfig) => `/proxy/network/api/s/${c.site}`;

interface Answer { status: number; headers: IncomingHttpHeaders; json: { data?: unknown; meta?: { msg?: string }; code?: string } | null }
function ask(c: UnifiConfig, method: "GET" | "POST" | "PUT", path: string, headers: Record<string, string>, body?: unknown): Promise<Answer> {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  return again(() => new Promise((resolve, reject) => {
    const req = https.request(`https://${c.host}${path}`, {
      method, timeout: 10_000, rejectUnauthorized: false,   // the console makes its own certificate
      headers: { ...headers, Accept: "application/json", ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}) },
    }, res => {
      const chunks: Buffer[] = [];
      res.on("data", (d: Buffer) => chunks.push(d));
      res.on("error", reject);
      res.on("end", () => {
        let json: Answer["json"] = null;
        try { json = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { /* a page, not the API */ }
        resolve({ status: res.statusCode ?? 0, headers: res.headers, json });
      });
    });
    req.on("timeout", () => req.destroy(new Error(`No answer from ${c.host} within 10 s`)));
    req.on("error", reject);
    req.end(payload);
  }), { repeat: method !== "POST" });
}

// ── Signing in ──
// One session for everything asked of a console, made once however many ask at the same time. A refused sign-in isn't tried
// again for a while (with other words it is, at once): the console locks out whoever keeps trying.

interface Session { headers: Promise<Record<string, string>>; retry?: number }
const sessions = shared("unifi sessions", () => new Map<string, Session>());
const REFUSED = 5 * 60_000;
const sessionKey = (c: UnifiConfig) => `${c.host}:${c.username}:${crypto.createHash("sha256").update(c.password).digest("hex")}`;

async function signIn(c: UnifiConfig): Promise<Record<string, string>> {
  const r = await ask(c, "POST", "/api/auth/login", {}, { username: c.username, password: c.password, rememberMe: true });
  const no = (message: string) => Object.assign(new Error(message), { refused: true });
  if (r.status === 499) throw no("This account asks for a second code at every sign-in. Use a local account of the console instead (UniFi OS → Admins & Users → Restrict to local access only)");
  if (r.status === 429) throw no("The console has had too many sign-ins and refuses more for a while. Tiberius tries again in 5 minutes");
  if (r.status === 400 || r.status === 401 || r.status === 403) throw no("The console refused the username or password");
  const cookie = (r.headers["set-cookie"] ?? []).map(x => x.split(";")[0]).join("; ");
  if (r.status !== 200 || !cookie) throw new Error(r.status === 200 || r.status === 404 ? "That address isn't a UniFi console" : `UniFi sign-in: HTTP ${r.status}`);
  const csrf = r.headers["x-updated-csrf-token"] ?? r.headers["x-csrf-token"];
  return { Cookie: cookie, ...(csrf ? { "X-CSRF-Token": String(csrf) } : {}) };
}

// Saved in the form: tried at once, whatever the last try said
export const signInAgain = (c: UnifiConfig) => { sessions.delete(sessionKey(c)); };

// stale: the headers a request was just refused with
async function session(c: UnifiConfig, stale?: Record<string, string>): Promise<Record<string, string>> {
  if (c.apiKey) return { "X-API-KEY": c.apiKey };   // added with a key, before v0.1.213
  const key = sessionKey(c), kept = sessions.get(key);
  if (kept && !(kept.retry && Date.now() > kept.retry) && (!stale || await kept.headers !== stale)) return kept.headers;
  const now = sessions.get(key);
  if (now && now !== kept) return now.headers;   // another request signed in meanwhile
  const fresh: Session = { headers: signIn(c) };
  sessions.set(key, fresh);
  fresh.headers.catch(err => {
    if ((err as { refused?: boolean }).refused) fresh.retry = Date.now() + REFUSED;
    else if (sessions.get(key) === fresh) sessions.delete(key);
  });
  return fresh.headers;
}

async function call(c: UnifiConfig, method: "GET" | "POST" | "PUT", path: string, body?: unknown): Promise<Json[]> {
  const address = `${base(c)}/${path}`;
  let headers = await session(c), r = await ask(c, method, address, headers, body);
  if (r.status === 401 && !c.apiKey) { headers = await session(c, headers); r = await ask(c, method, address, headers, body); }   // the session ended
  const { status, json } = r, csrf = r.headers["x-updated-csrf-token"];
  if (csrf && headers["X-CSRF-Token"]) headers["X-CSRF-Token"] = String(csrf);
  if (status === 401) throw new Error(c.apiKey ? "The console refused the API key" : "The console ended the sign-in");
  if (status === 403) throw new Error("The account isn't allowed to do this: it must be an admin of UniFi Network");
  if (json?.meta?.msg === "api.err.NoSiteContext") throw new Error(`There is no site "${c.site}" on this console`);
  if (status !== 200 || !Array.isArray(json?.data)) throw new Error(json?.meta?.msg ? `UniFi: ${json.meta.msg.replace(/^api\.err\./, "")}` : status === 200 || status === 404 ? "That address isn't a UniFi console" : `UniFi: HTTP ${status}`);
  return json.data as Json[];
}

// ── What it all says ──

const STATES: Record<number, string> = { 0: "Offline", 1: "Connected", 2: "Waiting for adoption", 4: "Updating", 5: "Applying settings", 6: "Not answering", 7: "Adopting", 9: "Adoption failed", 10: "Isolated", 11: "Isolated" };
const BANDS: Record<string, string> = { ng: "2.4 GHz", na: "5 GHz", "6e": "6 GHz", ad: "60 GHz" };
const speed = (mbit: number) => mbit >= 1000 ? `${mbit / 1000} Gbps` : `${mbit} Mbps`;
const rate = (bytes: number) => `${Math.round(bytes * 8 / 1e4) / 100} Mbps`;
const duration = (s: number) => s >= 86400 ? `${Math.floor(s / 86400)} d ${Math.floor(s % 86400 / 3600)} h` : `${Math.floor(s / 3600)} h ${Math.floor(s % 3600 / 60)} min`;
const isGateway = (d: Json) => /^(ugw|udm|uxg|ucg)/.test(String(d.type));

function networkDevice(raw: Json, s: State): Device {
  const t = tracked(raw, { ignore: /^(_id|site_id|adopt|cfgversion|config_|connect_request|known_cfg|license|setup_|syslog|two_phase|provisioned|x_|inform|discovered|stat\.|uplink_table|network_table|vap_table|ethernet|lldp|dhcp|wan\d|last_|start_|anomal|port_table|port_overrides|radio_table|radio_table_stats|scan_radio|outlet|shortcuts|fw|hw_|has_|hide_|guest|user-|bytes|tx_bytes|rx_bytes|sys_stats|uptime_stats|reported_networks|geo|speedtest)/ }), d = t.value;
  const controls: DeviceControl[] = [], readings: Reading[] = [];
  const say = (key: string, label: string, value: string | undefined, extra: Partial<Reading> = {}) => { if (value !== undefined) readings.push({ key, label, value, group: "sensor", ...extra }); };
  const diag = (key: string, label: string, value: string | undefined, track = false) => say(key, label, value, { group: "diagnostic", track });
  const percent = (v: unknown) => num(v) === undefined ? undefined : `${Math.round(num(v)!)} %`;
  const state = num(d.state) ?? 0, online = state !== 0 && state !== 6, gateway = isGateway(raw), stats = (d["system-stats"] ?? {}) as Json;

  say("state", "State", STATES[state] ?? "Unknown", { track: true, quiet: true });
  if (gateway) {
    const www = s.health.find(h => h.subsystem === "www") ?? {}, wan = s.health.find(h => h.subsystem === "wan") ?? {};
    if (www.status !== undefined) say("internet", "Internet", www.status === "ok" ? "Connected" : "Not connected", { track: true, quiet: true });
    if (num(www.latency)) say("latency", "Latency", `${num(www.latency)} ms`);
    if (num(wan["rx_bytes-r"]) !== undefined) say("download", "Download", rate(num(wan["rx_bytes-r"])!));
    if (num(wan["tx_bytes-r"]) !== undefined) say("upload", "Upload", rate(num(wan["tx_bytes-r"])!));
    if (num(www.xput_down)) diag("speedtest_down", "Speed test, download", `${Math.round(num(www.xput_down)!)} Mbps`);
    if (num(www.xput_up)) diag("speedtest_up", "Speed test, upload", `${Math.round(num(www.xput_up)!)} Mbps`);
    if (num(www.uptime)) diag("internet_uptime", "Internet uptime", duration(num(www.uptime)!));
  }
  if (num(d.num_sta) !== undefined) say("clients", "Clients", String(num(d.num_sta)));
  diag("cpu", "CPU usage", percent(stats.cpu));
  diag("memory", "Memory usage", percent(stats.mem));
  const temperatures = rows(raw.temperatures).filter(x => num(x.value));
  if (temperatures.length) for (const x of temperatures) diag(`temperature:${x.name}`, `${x.name} temperature`, `${Math.round(num(x.value)! * 10) / 10} °C`);
  else if (d.has_temperature === true && num(d.general_temperature)) diag("temperature", "Device temperature", `${num(d.general_temperature)} °C`);
  if (num(d.total_max_power)) diag("poe_budget", "PoE power available", `${num(d.total_max_power)} W`);
  if (num(d.uptime)) diag("uptime", "Uptime", duration(num(d.uptime)!));
  if (state) diag("firmware", "Firmware", d.upgradable === true ? `Update available${str(d.upgrade_to_firmware) ? `: ${d.upgrade_to_firmware}` : ""}` : "Up to date", true);

  // An access point's radios
  for (const r of rows(raw.radio_table_stats)) {
    const band = BANDS[String(r.radio)] ?? String(r.radio);
    if (num(r.channel)) diag(`radio:${r.radio}:channel`, `${band} channel`, String(r.channel));
    diag(`radio:${r.radio}:busy`, `${band} channel use`, percent(r.cu_total));
    if (num(r.num_sta) !== undefined) diag(`radio:${r.radio}:clients`, `${band} clients`, String(r.num_sta));
  }
  // A switch's ports: what is plugged in, and the power it gets
  let poe = 0;
  for (const p of rows(raw.port_table)) {
    const n = num(p.port_idx), name = str(p.name) ?? `Port ${n}`;
    if (!n) continue;
    diag(`port:${n}`, name, p.up === true ? num(p.speed) ? speed(num(p.speed)!) : "Connected" : "Not connected", true);
    if (p.port_poe !== true) continue;
    const watts = num(p.poe_power) ?? 0;
    poe += watts;
    controls.push({ type: "switch", key: `set:poe:${n}`, label: `${name} power (PoE)`, on: p.poe_mode !== "off" });
    if (p.poe_mode !== "off" && watts > 0) {
      say(`poe:${n}`, `${name} power`, `${Math.round(watts * 10) / 10} W`);
      controls.push({ type: "button", key: `sys:cycle:${n}`, label: `Restart what is on ${name}` });
    }
  }
  // The outlets of a power strip or a smart plug
  const outlets = rows(raw.outlet_table).filter(o => o.has_relay !== false && num(o.index));
  for (const o of outlets) {
    const name = str(o.name) ?? `Outlet ${o.index}`;
    controls.push({ type: "switch", key: `switch:outlet:${o.index}`, label: name, on: o.relay_state === true });
    if (num(o.outlet_power) !== undefined) say(`outlet:${o.index}`, `${name} power`, `${Math.round(num(o.outlet_power)! * 10) / 10} W`);
  }
  if (str(d.led_override)) controls.push({ type: "select", key: "set:led", label: "Status light", value: String(d.led_override), options: [{ value: "default", label: "As the site" }, { value: "on", label: "On" }, { value: "off", label: "Off" }] });
  controls.push({ type: "switch", key: "set:locate", label: "Blink to find it", on: d.locating === true });
  controls.push({ type: "button", key: "sys:restart", label: "Restart" });
  if (d.upgradable === true) controls.push({ type: "button", key: "sys:update", label: "Update firmware" });

  const model = str(d.model_name) ?? str(d.shortname) ?? str(d.model), uplink = (d.uplink ?? {}) as Json;
  const details = [["Model", model], ["Address", str(d.ip)], ["MAC", str(d.mac)], ["Firmware", str(d.version)], ["Serial number", str(d.serial)], ["Connected to", str(uplink.uplink_device_name)]].flatMap(([label, value]) => value ? [{ label: label!, value }] : []);
  return { id: String(raw.mac), name: str(d.name) ?? model ?? "UniFi device", model: model ? `UniFi ${model}` : "UniFi", kind: outlets.length ? "plug" : "network", online, ip: str(d.ip), via: "local", ...(poe ? { power: Math.round(poe * 10) / 10 } : {}), controls, readings, details, report: { more: t.left(), missed: s.missed } };
}

// Every Wi-Fi network, each on or off. "set:" keeps them off cards and out of "turn this area off"
function wifiDevice(s: State): Device[] {
  if (!s.networks.length) return [];
  return [{
    id: "wifi", name: "Wi-Fi networks", model: "UniFi Network", kind: "network", online: true, via: "local",
    controls: s.networks.map(n => ({ type: "switch" as const, key: `set:wlan:${n._id}`, label: str(n.name) ?? "Wi-Fi", on: n.enabled !== false })),
    readings: s.networks.map(n => ({ key: `clients:${n._id}`, label: `${str(n.name) ?? "Wi-Fi"} clients`, value: String([...s.clients.values()].filter(c => c.is_wired !== true && c.essid === n.name).length), group: "sensor" as const })),
    details: [{ label: "Networks", value: String(s.networks.length) }],
  }];
}

// A phone, a computer, a thing: connected or not, which its Network reading says. One that is away isn't a fault, so none counts as offline
function clientDevice(mac: string, s: State): Device {
  const now = s.clients.get(mac), user = s.users.get(mac) ?? {}, about = { ...user, ...now } as Json, blocked = user.blocked === true || now?.blocked === true;
  const wired = about.is_wired === true, place = now && s.devices.get(String(wired ? now.sw_mac : now.ap_mac)), where = str(place?.name);
  const readings: Reading[] = [{ key: "network", label: "Network", value: blocked ? "Blocked" : now ? "Connected" : "Not connected", group: "sensor", track: true, quiet: true }];
  if (where) readings.push({ key: "where", label: "Connected to", value: wired && num(now!.sw_port) ? `${where}, port ${num(now!.sw_port)}` : where, group: "sensor" });
  const last = now ? undefined : num(user.last_seen);
  const more = !now ? [] : [["Signal", num(now.signal) === undefined ? undefined : `${num(now.signal)} dBm`], ["Band", BANDS[String(now.radio)]], ["Channel", num(now.channel)?.toString()], ["Connected for", num(now.uptime) === undefined ? undefined : duration(num(now.uptime)!)]].flatMap(([label, value]) => value ? [{ label: label!, value }] : []);
  return {
    id: `client-${mac}`, name: str(about.name) ?? str(about.hostname) ?? str(about.oui) ?? mac, model: str(about.dev_name) ?? str(about.oui) ?? "Network client", kind: "network", online: true, ip: str(now?.ip) ?? str(about.last_ip), via: "local", ...(last ? { seen: new Date(last * 1000).toISOString() } : {}),
    controls: [{ type: "switch", key: "set:allowed", label: "Allowed on the network", on: !blocked }, ...(now && !wired ? [{ type: "button" as const, key: "sys:reconnect", label: "Reconnect" }] : [])],
    readings, details: [["MAC", mac], ["Maker", str(about.oui)], ["Connection", now ? wired ? "Cable" : "Wi-Fi" : undefined]].flatMap(([label, value]) => value ? [{ label: label!, value }] : []), report: { more, missed: [] },
  };
}

// Everything on the network now or in the last month. Longer gone: only what is blocked (to be allowed again) and what a flow,
// a scene, a dashboard or an area uses, so that a phone back from a long trip still starts its flow; the rest leaves by itself
const inUse = shared("unifi clients in use", () => ({ at: 0, ids: new Set<string>() }));
async function clientsInUse(): Promise<Set<string>> {
  if (Date.now() - inUse.at < 5 * 60_000) return inUse.ids;
  const has = (c: Column) => like(c, "%client-%");
  const texts = (await Promise.all([
    db.select({ v: flows.graph }).from(flows).where(has(flows.graph)), db.select({ v: scenes.actions }).from(scenes).where(has(scenes.actions)),
    db.select({ v: dashboards.layout }).from(dashboards).where(has(dashboards.layout)), db.select({ v: device_areas.deviceId }).from(device_areas).where(has(device_areas.deviceId)),
  ])).flat();
  inUse.ids = new Set(texts.flatMap(t => t.v.match(/client-[0-9a-f:]{17}/g) ?? []));
  inUse.at = Date.now();
  return inUse.ids;
}
const MONTH = 30 * 86400;
async function clientsOf(s: State): Promise<string[]> {
  const now = Date.now() / 1000, used = await clientsInUse();
  return [...new Set([...s.clients.keys(), ...[...s.users].filter(([mac, u]) => u.blocked === true || used.has(`client-${mac}`) || now - (num(u.last_seen) ?? 0) < MONTH).map(([mac]) => mac)])];
}

export async function listUnifiDevices(i: Integration, c: UnifiConfig): Promise<Device[]> {
  const missed: DeviceReport["missed"] = [];
  const optional = (what: string, path: string) => call(c, "GET", path).catch((err: Error) => { missed.push({ what, why: err.message }); return [] as Json[]; });
  const byMac = (list: Json[]) => new Map(list.filter(x => x.mac).map(x => [String(x.mac), x]));
  const [devices, clients, networks, health, users] = await Promise.all([call(c, "GET", "stat/device"), optional("Clients", "stat/sta"), optional("Wi-Fi networks", "rest/wlanconf"), optional("Internet", "stat/health"), optional("Known clients", "rest/user")]);
  const s: State = { devices: byMac(devices), clients: byMac(clients), users: byMac(users), networks, health, missed };
  states.set(i.id, s);
  const order = (d: Device) => isGateway(s.devices.get(d.id) ?? {}) ? 0 : 1;
  return [
    ...devices.filter(d => d.mac).map(d => networkDevice(d, s)).sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name)),
    ...wifiDevice(s),
    ...(await clientsOf(s)).map(mac => clientDevice(mac, s)).sort((a, b) => a.name.localeCompare(b.name)),
  ];
}

// The console's own events: a device or a client as it is now. What is gone (a phone that left) is only seen by reading,
// so its devices are read now and then all the same (POLL in hub.ts)
export function watchUnifi(i: Integration, c: UnifiConfig, emit: PushEmit) {
  const socket = keepSocket({
    name: `UniFi ${c.host}`,
    url: async () => `wss://${c.host}/proxy/network/wss/s/${c.site}/events?clients=v2`,
    headers: () => session(c),
    insecure: true,
    onMessage: text => {
      const s = states.get(i.id);
      let m: { meta?: { message?: string }; data?: unknown };
      try { m = JSON.parse(text); } catch { return; }
      const about = String(m.meta?.message ?? "");
      // Its log says at once who left ("EVT_WU_Disconnected")
      if (/^(wlanconf|user):/.test(about) || (about === "events" && /disconnected/i.test(text))) { emit.changed(); return; }
      if (!s || (about !== "device:sync" && about !== "sta:sync")) return;
      const into = about === "device:sync" ? s.devices : s.clients, told = rows(m.data).filter(x => x.mac), fresh = told.some(x => !into.has(String(x.mac)));
      for (const x of told) into.set(String(x.mac), { ...into.get(String(x.mac)), ...x });
      if (fresh) emit.changed();
      else if (about === "device:sync") emit.devices(told.map(x => networkDevice(into.get(String(x.mac))!, s)));
      else emit.devices(told.map(x => clientDevice(String(x.mac), s)));
    },
  });
  return () => socket.close();
}
export const forgetUnifi = (id: number) => { states.delete(id); };

export async function unifiAction(i: Integration, c: UnifiConfig, deviceId: string, key: string, value: unknown) {
  if (deviceId === "wifi") {
    const id = key.match(/^set:wlan:([0-9a-f]{24})$/)?.[1];
    if (!id || typeof value !== "boolean") throw new Error("Unsupported action");
    await call(c, "PUT", `rest/wlanconf/${id}`, { enabled: value });
    return;
  }
  if (deviceId.startsWith("client-")) {
    const mac = deviceId.slice(7), cmd = key === "sys:reconnect" ? "kick-sta" : key === "set:allowed" && typeof value === "boolean" ? value ? "unblock-sta" : "block-sta" : null;
    if (!cmd || !/^[0-9a-f:]{17}$/.test(mac)) throw new Error("Unsupported action");
    await call(c, "POST", "cmd/stamgr", { cmd, mac });
    return;
  }
  const [d] = (await call(c, "GET", "stat/device")).filter(x => x.mac === deviceId);
  if (!d) throw new Error("The console doesn't know this device any more");
  const mac = deviceId, [, what, port] = key.match(/^(?:set|sys|switch):(\w+)(?::(\d+))?$/) ?? [], n = Number(port);
  if (what === "restart") await call(c, "POST", "cmd/devmgr", { cmd: "restart", mac, reboot_type: "soft" });
  else if (what === "update") await call(c, "POST", "cmd/devmgr", { cmd: "upgrade", mac });
  else if (what === "locate" && typeof value === "boolean") await call(c, "POST", "cmd/devmgr", { cmd: value ? "set-locate" : "unset-locate", mac });
  else if (what === "led" && ["default", "on", "off"].includes(String(value))) await call(c, "PUT", `rest/device/${d._id}`, { led_override: value });
  else if (what === "cycle" && n) await call(c, "POST", "cmd/devmgr", { cmd: "power-cycle", mac, port_idx: n });
  else if (what === "poe" && n && typeof value === "boolean") {
    // The device's own port settings are sent back whole, with this one changed
    const row = rows(d.port_table).find(p => num(p.port_idx) === n), overrides = rows(d.port_overrides).map(o => ({ ...o })), own = overrides.find(o => num(o.port_idx) === n), mode = value ? "auto" : "off";
    if (!row) throw new Error("There is no such port");
    if (own) own.poe_mode = mode;
    else overrides.push({ port_idx: n, poe_mode: mode, ...(row.portconf_id ? { portconf_id: row.portconf_id } : {}) });
    await call(c, "PUT", `rest/device/${d._id}`, { port_overrides: overrides });
  } else if (what === "outlet" && n && typeof value === "boolean") {
    const row = rows(d.outlet_table).find(o => num(o.index) === n), overrides = rows(d.outlet_overrides).map(o => ({ ...o })), own = overrides.find(o => num(o.index) === n);
    if (!row) throw new Error("There is no such outlet");
    if (own) own.relay_state = value; else overrides.push({ index: n, name: row.name ?? "", relay_state: value });
    await call(c, "PUT", `rest/device/${d._id}`, { outlet_overrides: overrides });
  } else throw new Error("Unsupported action");
}
