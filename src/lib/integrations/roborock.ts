import { shared } from "@/lib/shared";
import crypto from "node:crypto";
import { refresh, type PushEmit } from "./hub";
import { describeError } from "@/lib/errors";
import { logProblem } from "./log";
import { linkData, localResult, saveLinkData, triedRecently } from "./links";
import { localCalls, listenBroadcasts, RoborockLocal, RoborockMqtt, scanRoborock, type Channel, type RoborockVersion } from "./roborock-local";
import { parseRRMap, renderRRMap, roomColor, vacuumRoom } from "./roborock-map";
import type { Integration } from "./store";
import { subnetsToScan } from "./tuya-local";
import { tracked } from "./coverage";
import type { Device, DeviceControl, DeviceReport, Reading } from "./types";
import { fetchAgain } from "./again";

// Roborock vacuums: the Roborock account (signed in with a code sent by email) lists them with their local keys;
// each is then read and controlled on the local network, and through the Roborock cloud (MQTT) when it doesn't
// answer there. Requests follow python-roborock, the library Home Assistant uses.

export interface RoborockUser {
  rriot: { u: string; s: string; h: string; k: string; r: { r?: string; a: string; m: string; l?: string } };
  token: string;
  rruid?: string;
  region?: string;
  country?: string;
  countrycode?: string;
}
export type RoborockConfig = { method: "code"; email: string; baseUrl: string; user: RoborockUser };

// What the cloud inventory gives for each vacuum, with where it was found on the local network
export interface RoborockLink {
  duid: string; name: string; key?: string; pv?: string; model?: string; product?: string; fw?: string; sn?: string;
  online?: boolean; ip?: string; version?: RoborockVersion;
}

const BASE_URLS = ["https://usiot.roborock.com", "https://euiot.roborock.com", "https://cniot.roborock.com", "https://ruiot.roborock.com"];
const INVENTORY_AGE = 10 * 60_000;
const SCAN_AGE = 30 * 60_000;

type Reply = { code?: number; msg?: string; data?: unknown };

// The app sends an id per installation; one derived from the email keeps the code request and the sign-in together
function clientId(email: string) {
  const device = crypto.createHash("sha256").update(`tiberius:${email}`).digest("base64url").slice(0, 22);
  return crypto.createHash("md5").update(email + device).digest("base64");
}

async function call(url: string, init: Omit<RequestInit, "signal"> = {}): Promise<Reply> {
  const res = await fetchAgain(url, init, { wait: 15_000 });
  try { return await res.json() as Reply; } catch { throw new Error(`Roborock answered ${res.status} ${res.statusText}`); }
}

const form = (data: Record<string, string | number>) => new URLSearchParams(Object.entries(data).map(([k, v]) => [k, String(v)])).toString();

// The regional server holding the account, with its country (the sign-in needs both)
async function accountServer(email: string, bases = BASE_URLS) {
  for (const base of bases) {
    const r = await call(`${base}/api/v1/getUrlByEmail?${form({ email, needtwostepauth: "false" })}`, { method: "POST" });
    if (r.code === 2003) throw new Error("That email address isn't valid");
    if (r.code !== 200) throw new Error(`Roborock: ${r.msg ?? "no answer"} (${r.code})`);
    const d = r.data as { url: string; country?: string | null; countrycode?: string | null };
    if (d.country || d.countrycode) return { base, url: d.url, country: d.country ?? "", countryCode: d.countrycode ?? "" };
  }
  throw new Error("No Roborock account uses this email");
}

// Step 1 of the sign-in: Roborock emails a code; baseUrl is passed back to roborockLogin
export async function roborockSendCode(email: string): Promise<{ baseUrl: string }> {
  let bases = BASE_URLS;
  for (;;) {
    const server = await accountServer(email, bases);
    const r = await call(`${server.url}/api/v4/email/code/send`, {
      method: "POST",
      headers: { header_clientid: clientId(email), "Content-Type": "application/x-www-form-urlencoded", header_clientlang: "en" },
      body: form({ email, type: "login", platform: "" }),
    });
    if (r.code === 200) return { baseUrl: server.url };
    if (r.code === 2008) throw new Error("No Roborock account uses this email");
    if (r.code === 9002) throw new Error("Too many codes asked for: try again later");
    // The account lives on another region's server
    const next = bases.indexOf(server.base) + 1;
    if (r.code === 3030 && next < bases.length) { bases = bases.slice(next); continue; }
    throw new Error(`Roborock: ${r.msg ?? "the code wasn't sent"} (${r.code})`);
  }
}

// Step 2: the emailed code signs in; the result is the integration's config
export async function roborockLogin(email: string, code: string, baseUrl: string): Promise<RoborockConfig> {
  const r0 = await call(`${baseUrl}/api/v1/getUrlByEmail?${form({ email, needtwostepauth: "false" })}`, { method: "POST" });
  const d0 = (r0.data ?? {}) as { country?: string; countrycode?: string };
  if (r0.code !== 200 || !d0.country) throw new Error(`Roborock: ${r0.msg ?? "no answer"} (${r0.code})`);
  const headers = { header_clientid: clientId(email) };
  // The sign-in request is signed with a key the server issues for a random string
  const s = Array.from(crypto.randomBytes(16), b => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"[b % 62]).join("");
  const signed = await call(`${baseUrl}/api/v3/key/sign?${form({ s })}`, { method: "POST", headers });
  const k = (signed.data as { k?: string } | undefined)?.k;
  if (signed.code !== 200 || !k) throw new Error(`Roborock: ${signed.msg ?? "the sign-in key wasn't issued"} (${signed.code})`);
  // The current user agreement version (the sign-in is refused with an old one)
  let agreement = { majorVersion: 14, minorVersion: 0 };
  try {
    const a = await call(`${baseUrl}/api/v3/app/agreement/latest?${form({ country: d0.country })}`, { headers: { header_clientlang: "en" } });
    const v = a.data as { majorVersion?: unknown; minorVersion?: unknown } | undefined;
    if (a.code === 200 && Number.isInteger(v?.majorVersion) && Number.isInteger(v?.minorVersion)) agreement = { majorVersion: v!.majorVersion as number, minorVersion: v!.minorVersion as number };
  } catch { /* the usual version */ }
  const r = await call(`${baseUrl}/api/v4/auth/email/login/code`, {
    method: "POST",
    headers: {
      ...headers, "x-mercy-ks": s, "x-mercy-k": k, "Content-Type": "application/x-www-form-urlencoded", header_clientlang: "en",
      header_appversion: "4.54.02", header_phonesystem: "iOS", header_phonemodel: "iPhone16,1",
    },
    body: form({ country: d0.country, countryCode: d0.countrycode ?? "", email, code: code.trim(), ...agreement }),
  });
  if (r.code === 2018) throw new Error("That code isn't right: check it, or send a new one");
  if (r.code === 3009) throw new Error("Accept the user agreement in the Roborock app first");
  if (r.code === 3006) throw new Error("Accept the user agreement again in the Roborock app (a Mi Home account can't be used)");
  if (r.code === 3039) throw new Error("No Roborock account uses this email in its region");
  const user = r.data as RoborockUser | undefined;
  if (r.code !== 200 || !user?.rriot?.r?.a || !user.token) throw new Error(`Roborock: ${r.msg ?? "the sign-in failed"} (${r.code})`);
  const { rriot, token, rruid, region, country, countrycode } = user;
  return { method: "code", email, baseUrl, user: { rriot, token, rruid, region, country, countrycode } };
}

// Requests to the device server are signed (Hawk) with the account's keys
function hawk(rriot: RoborockUser["rriot"], path: string, ts = Math.floor(Date.now() / 1000), nonce = crypto.randomBytes(6).toString("base64url")) {
  const md5 = (x: string) => crypto.createHash("md5").update(x).digest("hex");
  const mac = crypto.createHmac("sha256", rriot.h).update([rriot.u, rriot.s, nonce, String(ts), md5(path), "", ""].join(":")).digest("base64");
  return `Hawk id="${rriot.u}",s="${rriot.s}",ts="${ts}",nonce="${nonce}",mac="${mac}"`;
}

interface HomeDevice { duid: string; name: string; localKey?: string; productId?: string; online?: boolean; pv?: string; fv?: string; sn?: string }
interface HomeData { products?: { id: string; name?: string; model?: string }[]; devices?: HomeDevice[]; receivedDevices?: HomeDevice[]; rooms?: { id: number; name: string }[] }

async function homeData(c: RoborockConfig): Promise<HomeData> {
  const r = await call(`${c.baseUrl}/api/v1/getHomeDetail`, { headers: { Authorization: c.user.token, header_clientid: clientId(c.email) } });
  if (r.code === 2010) throw new Error("The Roborock sign-in has expired: sign in again");
  const homeId = (r.data as { rrHomeId?: number } | undefined)?.rrHomeId;
  if (r.code !== 200 || !homeId) throw new Error(`Roborock: ${r.msg ?? "no home found"} (${r.code})`);
  let last: unknown;
  // The newest version first; older servers only have the earlier ones
  for (const prefix of ["/v3", "/v2", ""]) {
    const path = `${prefix}/user/homes/${homeId}`;
    try {
      const res = await fetchAgain(c.user.rriot.r.a.replace(/\/$/, "") + path, { headers: { Authorization: hawk(c.user.rriot, path) } }, { wait: 15_000 });
      const j = await res.json() as { success?: boolean; result?: HomeData; msg?: string };
      if (j.success && j.result) return j.result;
      last = new Error(`Roborock: ${j.msg ?? `the device list wasn't given (${res.status})`}`);
    } catch (err) { last = err; }
  }
  throw last instanceof Error ? last : new Error("Roborock: the device list wasn't given");
}

async function refreshInventory(i: Integration, c: RoborockConfig): Promise<RoborockLink[]> {
  const home = await homeData(c);
  const products = new Map((home.products ?? []).map(p => [p.id, p]));
  const data = await linkData(i.id);
  const old = new Map((data.roborock ?? []).map(d => [d.duid, d]));
  const roborock = [...(home.devices ?? []), ...(home.receivedDevices ?? [])].map((d): RoborockLink => {
    const p = d.productId ? products.get(d.productId) : undefined;
    const before = old.get(d.duid);
    return {
      duid: d.duid, name: d.name, key: d.localKey, pv: d.pv, model: p?.name, product: p?.model, fw: d.fv, sn: d.sn,
      online: d.online, ip: before?.ip, version: before?.version,
    };
  });
  // The home's room names, by their cloud id (a vacuum's map numbers its rooms; get_room_mapping pairs the two)
  const roborockRooms = Object.fromEntries((home.rooms ?? []).map(r => [String(r.id), r.name]));
  await saveLinkData(i.id, { ...data, roborock, roborockRooms, inventoryAt: Date.now() });
  return roborock;
}

const refreshing = ((globalThis as { __tiberiusRoborockRefresh?: Set<number> }).__tiberiusRoborockRefresh ??= new Set());
const scanning = ((globalThis as { __tiberiusRoborockScan?: Set<number> }).__tiberiusRoborockScan ??= new Set());
// The do-not-disturb hours last read, to switch it back on with the same hours
const dndHours = ((globalThis as { __tiberiusRoborockDnd?: Map<string, number[]> }).__tiberiusRoborockDnd ??= new Map());

const inventoryTried = shared("roborock tried", () => new Map<number, number>());

export const roborockSearching = (integrationId: number) => scanning.has(integrationId);

// Saves one vacuum's address (from a broadcast, the cloud or a scan) without losing a refresh made meanwhile
async function saveAddresses(integrationId: number, found: Map<string, { ip: string; version?: RoborockVersion }>, scanned = false) {
  const data = await linkData(integrationId);
  const roborock = (data.roborock ?? []).map(d => {
    const f = found.get(d.duid);
    return f ? { ...d, ip: f.ip, version: f.version ?? (f.ip === d.ip ? d.version : undefined) } : d;
  });
  await saveLinkData(integrationId, { ...data, roborock, ...(scanned ? { scannedAt: Date.now() } : {}) });
}

// Searches the local network for the vacuums not answering there: their broadcasts, then TCP 58867 on the
// networks known (Tiberius' own and the addresses the cloud reported)
function searchLocally(i: Integration, missing: RoborockLink[], known: string[]) {
  if (scanning.has(i.id)) return;
  scanning.add(i.id);
  (async () => {
    const found = new Map<string, { ip: string; version?: RoborockVersion }>();
    const heard = await listenBroadcasts(12_000);
    for (const d of missing) { const h = heard.get(d.duid); if (h) found.set(d.duid, h); }
    const left = missing.filter(d => !found.has(d.duid) && d.key);
    if (left.length) {
      const taken = new Set([...found.values()].map(f => f.ip));
      const hosts = subnetsToScan(known).flatMap(net => Array.from({ length: 254 }, (_, n) => `${net}.${n + 1}`)).filter(ip => !taken.has(ip));
      const scan = await scanRoborock(hosts, left.map(d => ({ duid: d.duid, key: d.key! })));
      for (const [duid, f] of scan.found) found.set(duid, f);
      console.log(`[integration:roborock] ${i.name}: local search: heard ${heard.size} broadcast${heard.size === 1 ? "" : "s"}; ${scan.open.length} address${scan.open.length === 1 ? "" : "es"} answer on TCP 58867; found ${found.size} of ${missing.length}`);
    }
    await saveAddresses(i.id, found, true);
    for (const duid of found.keys()) localResult(i.id, duid, true);
  })().catch(err => console.error(`[integration:roborock] ${i.name}: local search failed: ${err instanceof Error ? err.message : err}`))
    .finally(() => { scanning.delete(i.id); refresh(i.id); });   // what it found shows at once
}

function cloudChannel(c: RoborockConfig, d: RoborockLink) {
  const { u, s, k, r } = c.user.rriot;
  const md5 = (x: string) => crypto.createHash("md5").update(x).digest("hex");
  const user = md5(`${u}:${k}`).slice(2, 10);
  const security = { endpoint: crypto.createHash("md5").update(k).digest().subarray(8, 14).toString("base64"), nonce: crypto.randomBytes(16).toString("hex") };
  return new RoborockMqtt({ url: r.m, user, password: md5(`${s}:${k}`).slice(16), inTopic: `rr/m/i/${u}/${user}/${d.duid}`, outTopic: `rr/m/o/${u}/${user}/${d.duid}` }, d.key!, security);
}

// What one read asks a vacuum: get_status is required, the rest is what the model has
const READS: [string, unknown?][] = [["get_status"], ["get_consumable"], ["get_clean_summary"], ["get_child_lock_status"], ["get_dnd_timer"], ["get_sound_volume"]];
type Values = (unknown | Error)[];

// The last cleaning (asked again only when the summary lists a newer one): each vacuum's, by the record's id
const LAST = READS.length;
const lastCleans = shared("roborock lastCleans", () => new Map<string, { id: number; record: unknown }>());
async function withLastClean(duid: string, values: Values, call: (method: string, params: unknown) => Promise<unknown>): Promise<Values> {
  const summary = values[2] as { records?: number[] } | unknown[] | Error | undefined;
  const id = summary instanceof Error || !summary ? undefined : (Array.isArray(summary) ? summary[3] as number[] | undefined : summary.records)?.[0];
  if (!id) return values;
  if (lastCleans.get(duid)?.id !== id) {
    const record = await call("get_clean_record", [id]).catch(() => null);
    if (record && !(record instanceof Error)) lastCleans.set(duid, { id, record });
  }
  const out = [...values];
  out[LAST] = lastCleans.get(duid)?.id === id ? lastCleans.get(duid)!.record : undefined;
  return out;
}

async function readCloud(c: RoborockConfig, d: RoborockLink, askAddress: boolean): Promise<{ values: Values; ip?: string }> {
  const ch = cloudChannel(c, d);
  await ch.open();
  try {
    const values: Values = [];
    for (const [method, params] of READS) {
      values.push(await ch.rpc(method, params).catch((e: unknown) => e instanceof Error ? e : new Error(String(e))));
      if (values[0] instanceof Error) throw values[0];      // it is off: the rest isn't asked
    }
    const net = askAddress ? await ch.rpc("get_network_info").catch(() => null) as { ip?: string } | null : null;
    return { values: await withLastClean(d.duid, values, (m, p) => ch.rpc(m, p)), ip: net?.ip };
  } finally { ch.close(); }
}

const usable = (d: RoborockLink) => d.pv === "1.0" && !!d.key;

// force: search the local network now (the integration's Check), not only every half hour
export async function listRoborockDevices(i: Integration, force = false): Promise<Device[]> {
  const c = i.config as RoborockConfig;
  const data = await linkData(i.id);
  let links = data.roborock;
  if (!links) links = await refreshInventory(i, c);
  else if (Date.now() - Math.max(data.inventoryAt ?? 0, (inventoryTried.get(i.id) ?? 0) + 1_800_000 - INVENTORY_AGE) > INVENTORY_AGE && !refreshing.has(i.id)) {
    refreshing.add(i.id);
    // Not again before another half an hour when it fails: this runs on every read
    refreshInventory(i, c).then(() => logProblem(`${i.id} inventory`, "", null), err => logProblem(`${i.id} inventory`, `[integration:roborock] ${i.name}: the list of vacuums wasn't read`, describeError(err)))
      .finally(() => { refreshing.delete(i.id); });
    inventoryTried.set(i.id, Date.now());
  }
  const reachable = (d: RoborockLink) => usable(d) && !!d.ip && !triedRecently(i.id, d.duid);
  const learned = new Map<string, { ip: string }>();
  const reads = await Promise.all(links.map(async d => {
    if (!usable(d)) return { via: null, values: null, error: null };
    if (reachable(d)) {
      try {
        const r = await localCalls(d.ip!, d.key!, d.version, READS);
        if (r.results[0] instanceof Error) throw r.results[0];
        localResult(i.id, d.duid, true);
        if (r.version !== d.version) learned.set(d.duid, { ip: d.ip! });
        d.version = r.version;
        const values = await withLastClean(d.duid, r.results, async (m, p) => (await localCalls(d.ip!, d.key!, r.version, [[m, p]])).results[0]);
        return { via: "local" as const, values, error: null };
      } catch { localResult(i.id, d.duid, false); }
    }
    try {
      const r = await readCloud(c, d, !d.ip);
      if (r.ip) learned.set(d.duid, { ip: r.ip });
      return { via: "cloud" as const, values: r.values, error: null };
    } catch (err) { return { via: null, values: null, error: err instanceof Error ? err.message : String(err) }; }
  }));
  if (learned.size) {
    await saveAddresses(i.id, new Map([...learned].map(([duid, l]) => [duid, { ip: l.ip, version: links!.find(d => d.duid === duid)?.version }]))).catch(() => {});
  }
  // Vacuums not answering locally: searched for again now and then (new vacuum, address changed)
  const missing = links.filter((d, n) => usable(d) && reads[n].via !== "local");
  if (missing.length && (force || Date.now() - (((await linkData(i.id))).scannedAt ?? 0) > SCAN_AGE)) {
    searchLocally(i, missing, links.flatMap(d => d.ip ? [d.ip] : []).concat([...learned.values()].map(l => l.ip)));
  }
  // The cloud refusing the sign-in is the integration's error, not each vacuum's
  const refused = reads.find(r => r.error && /sign-in/.test(r.error))?.error;
  if (refused && reads.every(r => !r.via)) throw new Error(refused);
  const searching = scanning.has(i.id);
  return links.map((d, n) => {
    const ip = learned.get(d.duid)?.ip ?? d.ip;
    const r = reads[n];
    const device = toDevice(d, r.values, r.via, ip);
    const protocol = r.via === "local" ? d.version ?? "1.0" : d.pv;
    return { ...device, details: [...device.details, { label: "Connection", value: connectionNote(d, r.via, ip, searching, r.error) },
      ...protocol ? [{ label: "Protocol", value: protocol }] : []] };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

// Why a vacuum is (or isn't) reached on the local network: shown with its details
function connectionNote(d: RoborockLink, via: "local" | "cloud" | null, ip: string | undefined, searching: boolean, error: string | null) {
  if (via === "local") return `Local network: ${ip}`;
  if (d.pv !== "1.0") return "Not supported yet";
  if (!d.key) return "Cloud: the cloud gave no local key for it";
  if (via === "cloud") {
    if (searching) return "Cloud for now: searching the local network…";
    if (!ip) return "Cloud: not found on the local network";
    return `Cloud: found at ${ip}, but it didn't answer there (tried again in a few minutes)`;
  }
  if (d.online === false) return "Offline: the Roborock cloud reports it offline";
  return `Offline: it didn't answer on the local network or through the Roborock cloud${error ? ` (${error})` : ""}`;
}

const STATES: Record<number, string> = {
  0: "Unknown", 1: "Starting", 2: "Charger disconnected", 3: "Idle", 4: "Remote control", 5: "Cleaning", 6: "Returning to the dock",
  7: "Manual mode", 8: "Charging", 9: "Charging problem", 10: "Paused", 11: "Spot cleaning", 12: "Error", 13: "Shutting down",
  14: "Updating", 15: "Docking", 16: "Going to target", 17: "Zone cleaning", 18: "Room cleaning", 22: "Emptying the bin",
  23: "Washing the mop", 25: "Washing the mop", 26: "Going to wash the mop", 28: "In a call", 29: "Mapping", 30: "Egg attack",
  32: "Patrol", 33: "Attaching the mop", 34: "Detaching the mop", 37: "Dancing", 38: "Sorting items", 39: "Remote control to pick up",
  41: "Retracting the arm", 100: "Charged", 101: "Offline", 103: "Locked", 202: "Stopping the air drying",
  6301: "Mopping", 6302: "Cleaning and mopping", 6303: "Mopping", 6304: "Mopping rooms", 6305: "Cleaning and mopping rooms",
  6306: "Mopping rooms", 6307: "Mopping zones", 6308: "Cleaning and mopping zones", 6309: "Mopping zones", 6310: "Returning to wash the mop",
};

const ERRORS: Record<number, string> = {
  1: "Lidar blocked", 2: "Bumper stuck", 3: "Wheels lifted", 4: "Cliff sensor error", 5: "Main brush jammed", 6: "Side brush jammed",
  7: "Wheels jammed", 8: "Robot trapped", 9: "No dustbin", 10: "Filter error", 11: "Compass error", 12: "Low battery",
  13: "Charging error", 14: "Battery error", 15: "Wall sensor dirty", 16: "Robot tilted", 17: "Side brush error", 18: "Fan error",
  19: "Dock not powered", 20: "Optical flow sensor dirty", 21: "Vertical bumper pressed", 22: "Dock locator error",
  23: "Couldn't return to the dock", 24: "No-go zone detected", 25: "Camera error", 26: "Wall sensor error", 27: "VibraRise jammed",
  28: "Robot on carpet", 29: "Filter blocked", 30: "Invisible wall detected", 31: "Can't cross the carpet", 32: "Internal error",
  34: "Auto-empty dock error", 35: "Auto-empty dock error", 36: "Mop roller error", 37: "Mop roller error", 38: "Clean water tank error",
  39: "Dirty water tank error", 40: "Water filter error", 41: "Clean water tank empty", 42: "Dock cleaning brush error",
  43: "Dock cleaning brush error", 44: "Dock filter error", 45: "Mop roller error", 48: "Water supply error", 49: "Drain error",
  51: "Temperature protection", 52: "Washing tray error", 53: "Washing tray full", 54: "Water tank dropped", 55: "Check the washing tray",
  56: "Audio error",
};

const DOCK_ERRORS: Record<number, string> = {
  0: "OK", 32: "No dustbin or filter", 33: "Auto-empty fan error", 34: "Duct blocked", 35: "Auto-empty voltage error", 38: "Water tank empty",
  39: "Waste water tank full", 42: "Maintenance brush jammed", 44: "Dirty tank latch open", 46: "No dustbin", 53: "Cleaning tank full or blocked",
};

// Suction: older models take a percentage, newer ones a mode number
const FAN_MODES: Record<string, Record<number, string>> = {
  modes: { 101: "Quiet", 102: "Balanced", 103: "Turbo", 104: "Max", 108: "Max+", 105: "Off", 106: "Custom", 110: "Smart" },
  e2: { 41: "Gentle", 50: "Silent", 68: "Standard", 79: "Medium", 100: "Turbo" },
  v1: { 38: "Silent", 60: "Standard", 77: "Medium", 90: "Turbo" },
  percent: { 38: "Quiet", 60: "Balanced", 75: "Turbo", 100: "Max" },
};
const FAN_OFFERED: Record<string, number[]> = { modes: [101, 102, 103, 104], e2: [41, 50, 68, 79, 100], v1: [38, 60, 77, 90], percent: [38, 60, 75, 100] };
function fanTable(v: number) {
  if (v >= 101 && v <= 110) return "modes";
  if ([41, 50, 68, 79].includes(v)) return "e2";
  if ([77, 90].includes(v)) return "v1";
  return "percent";
}

const WATER: Record<number, string> = {
  200: "Off", 201: "Low", 202: "Medium", 203: "High", 204: "Custom", 205: "Minimum", 206: "Maximum", 207: "Custom flow", 208: "Extreme", 209: "Smart", 210: "Smart",
  221: "Slight", 225: "Low", 230: "Gentle", 235: "Medium", 240: "Moderate", 245: "High", 250: "Extreme",
};
const ROUTES: Record<number, string> = { 300: "Standard", 301: "Deep", 302: "Custom", 303: "Deep+", 304: "Fast", 305: "Deep+", 306: "Smart" };

// The options shown: the usual ones for the range the current value is in, and the current one whatever it is
function select(key: string, label: string, value: number, names: Record<number, string>, offered: number[]): DeviceControl {
  const values = offered.includes(value) ? offered : [...offered, value];
  return { type: "select", key, label, value: String(value), options: values.map(v => ({ value: String(v), label: names[v] ?? String(v) })) };
}

// Consumables wear out after these many seconds of work
const CONSUMABLES: [string, string, number][] = [
  ["main_brush_work_time", "Main brush", 1_080_000], ["side_brush_work_time", "Side brush", 720_000],
  ["filter_work_time", "Filter", 540_000], ["sensor_dirty_time", "Sensors (clean in)", 108_000], ["moproller_work_time", "Mop roller", 1_080_000],
];

// Consumables counted in uses, not hours
const USES: [string, string, number][] = [["strainer_work_times", "Dock filter", 150], ["cleaning_brush_work_times", "Dock brush", 300], ["dust_collection_work_times", "Dust bag", 90]];
const RESETS: [string, string][] = [["main_brush_work_time", "main brush"], ["side_brush_work_time", "side brush"], ["filter_work_time", "filter"], ["sensor_dirty_time", "sensors"]];

const ok = <T,>(v: unknown): T | null => v instanceof Error || v === undefined || v === null ? null : v as T;
const hours = (s: number) => `${Math.max(0, Math.round(s / 3600))} h`;

// What a page's report leaves out: message numbers, and the list of past cleanings
const NOISE = /(^|\.)(msg_ver|msg_seq|records)$/;
const NAMES = ["Status", "Consumables", "Totals", "Child lock", "Do not disturb", "Sound volume", "Last cleaning"];

function toDevice(d: RoborockLink, read: Values | null, via: "local" | "cloud" | null, ip: string | undefined): Device {
  const details = [
    ...(d.model ? [{ label: "Model", value: d.model }] : []),
    { label: "Device ID", value: d.duid },
    ...(d.fw ? [{ label: "Firmware", value: d.fw }] : []),
    ...(d.sn ? [{ label: "Serial number", value: d.sn }] : []),
    ...(ip ? [{ label: "Address", value: ip }] : []),
  ];
  const base: Device = { id: d.duid, name: d.name, model: d.model, kind: "vacuum", online: false, ip, controls: [], readings: [], details };
  if (!read || !via) return base;
  const seen = read.map((v, n) => v && typeof v === "object" && !(v instanceof Error) ? tracked(v, { ignore: NOISE, prefix: n ? NAMES[n] : "" }) : null);
  const values = read.map((v, n) => seen[n]?.value ?? v);
  const missed: DeviceReport["missed"] = read.flatMap((v, n) => v instanceof Error ? [{ what: NAMES[n], why: /unknown.?method/i.test(v.message) ? "This model doesn't have it" : v.message }] : []);
  const raw = ok<unknown>(values[0]);
  const s = (Array.isArray(raw) ? raw[0] : raw) as Record<string, number> | null;
  if (!s) return base;
  moving.set(d.duid, isMoving(s));
  const readings: Reading[] = [];
  const add = (key: string, label: string, value: string, group: Reading["group"] = "sensor", track = false) => readings.push({ key, label, value, group, ...(track ? { track } : {}) });
  add("state", "State", STATES[s.state] ?? `State ${s.state}`, "sensor", true);
  if (typeof s.battery === "number") add("battery", "Battery", `${s.battery} %`);
  add("error", "Error", s.error_code ? ERRORS[s.error_code] ?? `Error ${s.error_code}` : "None", "sensor", true);
  if (typeof s.dock_error_status === "number" && s.dock_type) add("dock", "Dock", DOCK_ERRORS[s.dock_error_status] ?? `Error ${s.dock_error_status}`, "sensor", true);
  if (typeof s.clean_area === "number") add("clean_area", "Cleaned area", `${Math.round(s.clean_area / 100_000) / 10} m²`);
  if (typeof s.clean_time === "number") add("clean_time", "Cleaning time", `${Math.round(s.clean_time / 60)} min`);
  if (typeof s.clean_percent === "number" && s.in_cleaning) add("clean_percent", "Progress", `${s.clean_percent} %`);
  if (typeof s.water_box_status === "number") add("water_box", "Water tank", s.water_box_status ? "Attached" : "Not attached", "sensor", true);
  if (typeof s.water_box_carriage_status === "number") add("mop", "Mop", s.water_box_carriage_status ? "Attached" : "Not attached", "sensor", true);
  const used = ok<Record<string, number>>(Array.isArray(values[1]) ? values[1][0] : values[1]);
  for (const [field, label, life] of CONSUMABLES) {
    if (typeof used?.[field] !== "number") continue;
    add(field, label, `${hours(life - used[field])} left`, "diagnostic");
  }
  for (const [field, label, life] of USES) if (typeof used?.[field] === "number") add(field, label, `${Math.max(0, life - used[field])} uses left`, "diagnostic");
  dockReadings(s, add);
  const last = lastOf(ok<unknown>(values[LAST]));
  if (last) add("last_clean", "Last cleaning", `${Math.round(last.duration / 60)} min · ${Math.round(last.area / 100_000) / 10} m²`);
  const summary = ok<unknown>(values[2]);
  // An older firmware answers [time, area, count, records]
  const total = Array.isArray(summary) ? { clean_time: summary[0], clean_area: summary[1], clean_count: summary[2] } : summary as Record<string, number> | null;
  if (total && typeof total.clean_time === "number") add("total_time", "Total cleaning time", hours(total.clean_time), "diagnostic");
  if (total && typeof total.clean_area === "number") add("total_area", "Total cleaned area", `${Math.round(total.clean_area / 1_000_000)} m²`, "diagnostic");
  if (total && typeof total.clean_count === "number") add("total_count", "Cleanings", String(total.clean_count), "diagnostic");

  const controls: DeviceControl[] = [
    { type: "button", key: "start", label: "Start" }, { type: "button", key: "pause", label: "Pause" },
    { type: "button", key: "stop", label: "Stop" }, { type: "button", key: "dock", label: "Return to dock" },
    { type: "button", key: "locate", label: "Locate" }, { type: "button", key: "spot", label: "Spot clean" },
  ];
  if (typeof s.fan_power === "number") { const t = fanTable(s.fan_power); controls.push(select("fan", "Suction", s.fan_power, FAN_MODES[t], FAN_OFFERED[t])); }
  if (typeof s.water_box_mode === "number") {
    const slide = s.water_box_mode >= 220 && s.water_box_mode <= 250;
    controls.push(select("water", "Mop intensity", s.water_box_mode, WATER, slide ? [221, 225, 230, 235, 240, 245, 250] : [200, 201, 202, 203]));
  }
  if (typeof s.mop_mode === "number") controls.push(select("route", "Mop route", s.mop_mode, ROUTES, [300, 301, 303]));
  const lock = ok<{ lock_status?: number }>(values[3]);
  if (typeof lock?.lock_status === "number") controls.push({ type: "switch", key: "child_lock", label: "Child lock", on: lock.lock_status === 1 });
  const dndRaw = ok<unknown>(values[4]);
  const dnd = (Array.isArray(dndRaw) ? dndRaw[0] : dndRaw) as { start_hour?: number; start_minute?: number; end_hour?: number; end_minute?: number; enabled?: number } | null;
  if (dnd && typeof dnd.enabled === "number") {
    dndHours.set(d.duid, [dnd.start_hour ?? 22, dnd.start_minute ?? 0, dnd.end_hour ?? 8, dnd.end_minute ?? 0]);
    controls.push({ type: "switch", key: "dnd", label: "Do not disturb", on: dnd.enabled === 1 });
  }
  const volume = ok<unknown>(values[5]);
  const level = Array.isArray(volume) ? volume[0] : volume;
  if (typeof level === "number") controls.push({ type: "number", key: "volume", label: "Voice volume", value: level, min: 0, max: 100, step: 1, unit: "%" });
  if (s.dock_type) {
    if (typeof s.dust_collection_status === "number") controls.push({ type: "button", key: "empty", label: "Empty the bin" });
    if (washes(s)) controls.push({ type: "button", key: "wash", label: "Wash the mop" }, { type: "button", key: "wash_stop", label: "Stop washing" });
    if (typeof s.dry_status === "number") controls.push({ type: "switch", key: "dry", label: "Mop drying", on: s.dry_status === 1 });
  }
  for (const [field, label] of RESETS) if (typeof used?.[field] === "number") controls.push({ type: "button", key: `reset:${field}`, label: `Reset ${label}` });
  return { ...base, online: true, via, controls, readings, map: true, report: { more: seen.flatMap(x => x?.left() ?? []), missed } };
}

const washes = (s: Record<string, number>) => typeof s.wash_ready === "number" || typeof s.wash_phase === "number";

// The dock: its bag and tanks are two bits each of `dss`, where only 1 is a problem (python-roborock); the tanks only on a dock that washes the mop
function dockReadings(s: Record<string, number>, add: (key: string, label: string, value: string, group?: Reading["group"], track?: boolean) => void) {
  if (!s.dock_type) return;
  if (s.dss) {
    const part = (shift: number) => (s.dss >> shift) & 3;
    add("dust_bag", "Dust bag", part(6) === 1 ? "Not installed" : "OK", "sensor", true);
    if (washes(s)) {
      add("clean_water", "Clean water tank", part(2) === 1 ? "Empty" : "OK", "sensor", true);
      add("dirty_water", "Dirty water tank", part(4) === 1 ? "Full or not installed" : "OK", "sensor", true);
      if (part(10)) add("fluid", "Cleaning fluid", part(10) === 1 ? "Empty or missing" : "OK", "sensor", true);
    }
  }
  if (typeof s.rdt === "number" && s.dry_status === 1) add("dry_left", "Drying left", `${Math.round(s.rdt / 60)} min`);
  if (typeof s.water_shortage_status === "number") add("water_shortage", "Water shortage", s.water_shortage_status ? "Yes" : "No", "sensor", true);
}

// A cleaning's record: an object, or [start, end, seconds, area, …] on older firmware; alone or in a list
function lastOf(raw: unknown): { duration: number; area: number } | null {
  const r = Array.isArray(raw) && typeof raw[0] === "object" ? raw[0] as unknown : raw;
  const [duration, area] = Array.isArray(r) ? [r[2], r[3]] : [(r as { duration?: unknown } | null)?.duration, (r as { area?: unknown } | null)?.area];
  return typeof duration === "number" && typeof area === "number" ? { duration, area } : null;
}

const COMMANDS: Record<string, string> = { start: "app_start", pause: "app_pause", stop: "app_stop", dock: "app_charge", locate: "find_me", spot: "app_spot", empty: "app_start_collect_dust", wash: "app_start_wash", wash_stop: "app_stop_wash" };

export async function roborockAction(i: Integration, deviceId: string, key: string, value: unknown): Promise<void> {
  const c = i.config as RoborockConfig;
  const d = ((await linkData(i.id))).roborock?.find(x => x.duid === deviceId);
  if (!d) throw new Error("Vacuum not found: refresh the list");
  if (!usable(d)) throw new Error(`Not supported yet (protocol ${d.pv ?? "unknown"})`);
  const calls: [string, unknown?][] = [];
  if (COMMANDS[key]) calls.push([COMMANDS[key]]);
  else if (key === "fan") calls.push(["set_custom_mode", [Number(value)]]);
  else if (key === "water") calls.push(["set_water_box_custom_mode", [Number(value)]]);
  else if (key === "route") calls.push(["set_mop_mode", [Number(value)]]);
  else if (key === "volume") calls.push(["change_sound_volume", [Math.round(Math.min(100, Math.max(0, Number(value) || 0)))]]);
  else if (key === "dry") calls.push(["app_set_dryer_status", { status: value ? 1 : 0 }]);
  else if (RESETS.some(([field]) => key === `reset:${field}`)) calls.push(["reset_consumable", [key.slice(6)]]);
  else if (key === "child_lock") calls.push(["set_child_lock_status", { lock_status: value ? 1 : 0 }]);
  else if (key === "dnd") calls.push(value ? ["set_dnd_timer", dndHours.get(d.duid) ?? [22, 0, 8, 0]] : ["close_dnd_timer"]);
  else throw new Error(`Unknown control: ${key}`);
  let ch: Channel | null = null;
  if (d.ip && !triedRecently(i.id, d.duid)) {
    const local = new RoborockLocal(d.ip, d.key!, d.version);
    try { await local.open(); ch = local; localResult(i.id, d.duid, true); } catch { localResult(i.id, d.duid, false); }
  }
  if (!ch) { const cloud = cloudChannel(c, d); await cloud.open(); ch = cloud; }
  try { for (const [method, params] of calls) await ch.rpc(method, params); } finally { ch.close(); }
}

// The map: read through the Roborock cloud (get_map_v1 has no local answer) when a page shows it, kept for 10 minutes,
// or 30 seconds while the vacuum is moving (its path and position change)
export interface VacuumMap { svg: string; at: number; moving: boolean; room: string | null; rooms: { id: number; name: string; color: string }[] }
const MAP_AGE = 10 * 60_000, MOVING_MAP_AGE = 30_000;
const maps = ((globalThis as { __tiberiusRoborockMaps?: Map<string, VacuumMap> }).__tiberiusRoborockMaps ??= new Map());
const mapReads = ((globalThis as { __tiberiusRoborockMapReads?: Map<string, Promise<VacuumMap>> }).__tiberiusRoborockMapReads ??= new Map());
// Whether each vacuum was moving when last read (by the device list or the map)
const moving = ((globalThis as { __tiberiusRoborockMoving?: Map<string, boolean> }).__tiberiusRoborockMoving ??= new Map());
// Cleaning, returning, going somewhere, mapping
const MOVING_STATES = new Set([4, 5, 6, 7, 11, 15, 16, 17, 18, 26, 29, 6301, 6302, 6303, 6304, 6305, 6306, 6307, 6308, 6309, 6310]);
const isMoving = (s: Record<string, number>) => MOVING_STATES.has(s.state);

export async function roborockMap(i: Integration, deviceId: string): Promise<VacuumMap> {
  const key = `${i.id}:${deviceId}`;
  const kept = maps.get(key);
  const age = kept?.moving || moving.get(deviceId) ? MOVING_MAP_AGE : MAP_AGE;
  if (kept && Date.now() - kept.at < age) return kept;
  let read = mapReads.get(key);
  if (!read) {
    read = readMap(i, deviceId).then(m => { maps.set(key, m); return m; }).finally(() => mapReads.delete(key));
    mapReads.set(key, read);
  }
  // An older map rather than none when the cloud doesn't answer this time
  return kept ? read.catch(() => kept) : read;
}

const statusOf = async (ch: Channel) => {
  const st = await ch.rpc("get_status").catch(() => null);
  return (Array.isArray(st) ? st[0] : st) as Record<string, number> | null;
};

// A vacuum that stood still for a while (seen on the Q5 Pro) can drop its saved map from memory: it then reports
// map_present 0 and answers get_map_v1 with an empty map. Choosing the selected map again (load_multi_map, as the
// Roborock app does when opened) brings it back. Only for a vacuum standing still, and only a map it says it has saved
const STILL_STATES = new Set([2, 3, 8, 100]);   // charger disconnected, idle, charging, fully charged
const NO_MAP = 63;
async function loadSavedMap(ch: Channel, d: RoborockLink, status: Record<string, number>) {
  const selected = typeof status.map_status === "number" ? status.map_status >> 2 : NO_MAP;
  if (!STILL_STATES.has(status.state) || status.in_cleaning || status.in_returning || selected === NO_MAP) return status;
  const list = await ch.rpc("get_multi_maps_list").catch(() => null);
  const saved = ((Array.isArray(list) ? list[0] : list) as { map_info?: { mapFlag: number }[] } | null)?.map_info ?? [];
  if (!saved.some(m => m.mapFlag === selected)) return status;
  await ch.rpc("load_multi_map", [selected]);
  let now = status;
  for (let n = 0; n < 4 && now.map_present === 0; n++) {
    await new Promise(r => setTimeout(r, 2500));
    now = await statusOf(ch) ?? now;
  }
  if (now.map_present === 0) throw new Error("The vacuum has a saved map but didn't load it: open the map in the Roborock app once");
  console.log(`[integration:roborock] ${d.name}: the saved map wasn't loaded in the vacuum; loaded it again`);
  return now;
}

async function readMap(i: Integration, deviceId: string): Promise<VacuumMap> {
  const c = i.config as RoborockConfig;
  const data = await linkData(i.id);
  const d = data.roborock?.find(x => x.duid === deviceId);
  if (!d) throw new Error("Vacuum not found: refresh the list");
  if (!usable(d)) throw new Error("Not supported yet");
  const ch = cloudChannel(c, d);
  await ch.open();
  let raw: Buffer, status: Record<string, number> | null = null, mapping: unknown = null;
  try {
    status = await statusOf(ch);
    if (status?.map_present === 0) status = await loadSavedMap(ch, d, status);
    mapping = await ch.rpc("get_room_mapping").catch(() => null);
    raw = await ch.map();
  } finally { ch.close(); }
  if (status) moving.set(d.duid, isMoving(status));
  const parsed = parseRRMap(raw);
  const drawn = renderRRMap(parsed);
  // get_room_mapping: [[segment, cloud room id, …], …] (one pair alone: [segment, id])
  const pairs = Array.isArray(mapping) ? (Array.isArray(mapping[0]) ? mapping as unknown[][] : [mapping as unknown[]]) : [];
  const cloudIds = new Map(pairs.filter(p => p.length >= 2).map(p => [Number(p[0]), String(p[1])]));
  const nameOf = (segment: number) => data.roborockRooms?.[cloudIds.get(segment) ?? ""] ?? `Room ${segment}`;
  const here = vacuumRoom(parsed);
  return {
    svg: drawn.svg, at: Date.now(), moving: status ? isMoving(status) : false,
    room: here === null ? null : nameOf(here),
    rooms: drawn.rooms.map(id => ({ id, name: nameOf(id), color: roomColor(id) })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

// ── Pushes ──
// A vacuum publishes its changes on its MQTT topic by itself (python-roborock: RoborockDataProtocol): dps 120 error,
// 121 state, 122 battery, 123 suction, 124 water, 125–127 consumables, 128 more properties. The connection is kept open
// for each vacuum and a push reads it again (on the local network when it answers there). Answers to calls ("102") and
// map data (protocol 301) are not changes.
export function watchRoborock(i: Integration, emit: PushEmit) {
  const c = i.config as RoborockConfig;
  const open = new Set<string>();
  const channels = new Map<string, RoborockMqtt>();
  let stopped = false;
  const report = () => emit.covers([...open]);

  const connect = async (d: RoborockLink, wait = 5000) => {
    if (stopped) return;
    const ch = cloudChannel(c, d);
    channels.set(d.duid, ch);
    const again = () => {
      open.delete(d.duid);
      report();
      if (!stopped) setTimeout(() => connect(d, Math.min(wait * 2, 5 * 60_000)), wait);
    };
    ch.onPush = m => {
      if (m.protocol !== 102 || !m.payload) return;
      try {
        const dps = (JSON.parse(m.payload.toString("utf8")) as { dps?: Record<string, unknown> }).dps ?? {};
        if (Object.keys(dps).some(k => k !== "102")) emit.changed();
      } catch { /* not JSON */ }
    };
    try {
      await ch.open();
      if (stopped) { ch.close(); return; }
      wait = 5000;   // it answered: the next break is tried again soon
      ch.keepAlive();
      ch.onClose = () => { channels.delete(d.duid); again(); emit.changed(); };
      open.add(d.duid);
      report();
    } catch {
      ch.close();
      channels.delete(d.duid);
      again();
    }
  };

  // Those there are now, and any that joins the list later (a new integration's list is read after this starts)
  const known = new Set<string>();
  const join = () => linkData(i.id).then(data => { if (!stopped) for (const d of data.roborock ?? []) if (usable(d) && !known.has(d.duid)) { known.add(d.duid); connect(d); } }).catch(() => {});
  join();
  const joining = setInterval(join, 30_000);
  return () => {
    stopped = true;
    clearInterval(joining);
    for (const ch of channels.values()) ch.close();
    channels.clear();
  };
}
