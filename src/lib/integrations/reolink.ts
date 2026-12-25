import { shared } from "@/lib/shared";
import http from "http";
import https from "https";
import { linkData, saveLinkData } from "./links";
import type { Integration, ReolinkConfig } from "./store";
import { labelOf, tracked, type Tracked } from "./coverage";
import type { Device, DeviceReport } from "./types";
import { again } from "./again";

// Reolink camera / NVR HTTP API (Reolink "Camera HTTP API User Guide" v8): JSON POSTs to /cgi-bin/api.cgi. Login gives a
// token (lease about an hour) that later calls pass as `token=`. Reolink has no public cloud API, so Tiberius reaches the
// device on its own network. Devices serve HTTPS with their own self-signed certificate, so that certificate is accepted
// for this device only (never for anything else).
//
// Reolink devices are small: their web server answers HTTP 502 when it is busy, and each login takes one of a few
// sessions (the device's own web page needs one too). So, as reolink_aio (Home Assistant) does: one request at a time
// per device, the token is reused and the old one logged out before a new login, a 502 drops the session and retries
// once, and a device that keeps failing is left alone for a while instead of being asked again every second.
//
// Some firmware loses its whole web service (502 for everyone, until it restarts) over one request it can't handle. So
// only commands reolink_aio sends to the same device are sent, settings are read once a minute (not with every motion
// read), and a read or live stream that was followed by a dead web service is not sent to that firmware again.

type Token = { token: string; expires: number; c: ReolinkConfig };
const tokens = ((globalThis as { __tiberiusReolinkTokens?: Map<string, Token> }).__tiberiusReolinkTokens ??= new Map());
const logins = shared("reolink logins", () => new Map<string, Promise<string>>());
const queues = shared("reolink queues", () => new Map<string, Promise<unknown>>());
const resting = shared("reolink resting", () => new Map<string, { until: number; message: string }>());   // devices left alone after failing
const REST = 30_000;
const TIMEOUT = 30_000;   // a device stuck on a command answers after about 15 s: giving up earlier would send it the next one meanwhile

const deviceKey = (c: ReolinkConfig) => `${c.https}:${c.host}`;
const tokenKey = (c: ReolinkConfig) => `${c.https}:${c.host}:${c.username}`;

// The request each device hasn't answered yet, and what it is no longer asked: "settings" (one read of a channel's
// settings), "extras" (its other settings: doorbell, picture, encoder), "events" (doorbell presses), "performance" (its
// CPU) and "live" (the video stream). Each is its own request, so losing one keeps the others. Kept with the
// integration's link data for the firmware it happened on.
type Risky = "settings" | "extras" | "events" | "performance" | "live";
const RISKY: Record<Risky, string> = { settings: "Settings", extras: "Doorbell, picture and stream settings", events: "Doorbell presses", performance: "CPU usage", live: "Live stream" };
type Ask = { what: Risky | "other"; label: string };
const last = shared("reolink last", () => new Map<string, Ask & { at: number }>());
const avoided = shared("reolink avoided", () => new Map<string, Set<Risky>>());
const BLAME = 120_000;   // longer ago than this, something else stopped the web service
const avoids = (c: ReolinkConfig, what: Risky) => avoided.get(deviceKey(c))?.has(what) ?? false;
function asked(c: ReolinkConfig, ask: Ask) {
  const before = last.get(deviceKey(c));
  if (ask.what === "other" && before && before.what !== "other" && Date.now() - before.at < BLAME) return;   // still the suspect
  last.set(deviceKey(c), { ...ask, at: Date.now() });
}

// One request at a time per device, in order
function queued<T>(c: ReolinkConfig, job: () => Promise<T>): Promise<T> {
  const key = deviceKey(c);
  const run = (queues.get(key) ?? Promise.resolve()).then(job, job);
  const tail = run.catch(() => {});
  queues.set(key, tail);
  tail.then(() => { if (queues.get(key) === tail) queues.delete(key); });
  return run;
}

function request(c: ReolinkConfig, path: string, body?: unknown, ask?: Ask): Promise<{ status: number; type: string; data: Buffer }> {
  const rested = resting.get(deviceKey(c));
  if (rested && rested.until > Date.now()) return Promise.reject(new Error(rested.message));
  return queued(c, () => again(() => requestNow(c, path, body, ask)));
}

// Only from inside the device's queue
function requestNow(c: ReolinkConfig, path: string, body?: unknown, ask?: Ask): Promise<{ status: number; type: string; data: Buffer }> {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const lib = c.https ? https : http;
  return new Promise((resolve, reject) => {
    if (ask) asked(c, ask);
    const req = lib.request(`${c.https ? "https" : "http"}://${c.host}${path}`, {
      method: payload ? "POST" : "GET",
      headers: payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {},
      timeout: TIMEOUT,
      ...(c.https ? { rejectUnauthorized: false } : {}),
    }, res => {
      const chunks: Buffer[] = [];
      res.on("data", (d: Buffer) => chunks.push(d));
      res.on("end", () => {
        if (ask && res.statusCode === 200) last.delete(deviceKey(c));   // it survived this one
        resolve({ status: res.statusCode ?? 0, type: String(res.headers["content-type"] ?? ""), data: Buffer.concat(chunks) });
      });
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error(`No answer from ${c.host} within ${TIMEOUT / 1000} s`)));
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

// The device failed twice in a row (502, no answer): leave it alone for a while
function rest(c: ReolinkConfig, err: unknown) { resting.set(deviceKey(c), { until: Date.now() + REST, message: err instanceof Error ? err.message : String(err) }); }

type Cmd = { cmd: string; action?: number; param?: Record<string, unknown> };
type CmdResult = { cmd: string; code: number; value?: Record<string, unknown>; range?: Record<string, unknown>; error?: { detail?: string; rspCode?: number } };
class Http502 extends Error {
  constructor(status: number) { super(`Reolink: the device's web service isn't answering (HTTP ${status}). If it stays like this, restart the device.`); }
}

// Even logging in gives 502: the web service is down. The request it never answered is the likely cause.
function webServiceDown(c: ReolinkConfig) {
  const key = deviceKey(c);
  const before = last.get(key);
  last.delete(key);
  if (!before || Date.now() - before.at > BLAME) return;
  console.error(`[integration:reolink] ${c.host}: the web service stopped right after: ${before.label}${before.what === "other" ? "" : " (not sent to this firmware again)"}`);
  if (before.what === "other") return;
  avoided.set(key, new Set([...(avoided.get(key) ?? []), before.what]));
  blamed.set(key, { what: before.what, at: Date.now() });
}

// A web service a request stopped stays down until the camera is restarted. One that is back by itself within minutes
// was only starting (a power cut, an update): that request is cleared, once
const blamed = shared("reolink blamed", () => new Map<string, { what: Risky; at: number }>());
const cleared = shared("reolink cleared", () => new Set<string>());
const BACK = 3 * 60_000;
function isBack(c: ReolinkConfig) {
  const key = deviceKey(c);
  const b = blamed.get(key);
  if (!b) return;
  blamed.delete(key);
  if (Date.now() - b.at > BACK || cleared.has(`${key} ${b.what}`)) return;
  cleared.add(`${key} ${b.what}`);
  avoided.get(key)?.delete(b.what);
}

async function commands(c: ReolinkConfig, cmds: Cmd[], token?: string, ask?: Ask, via = request): Promise<CmdResult[]> {
  const res = await via(c, `/cgi-bin/api.cgi?cmd=${cmds[0].cmd}&token=${encodeURIComponent(token ?? "null")}`, cmds, ask);
  if (res.status === 502 || res.status === 404) throw new Http502(res.status);
  if (res.status !== 200) throw new Error(`Reolink: HTTP ${res.status}`);
  let out: CmdResult[];
  try { out = JSON.parse(res.data.toString("utf8")); } catch { throw new Error("Reolink: the device didn't answer with JSON (is this a Reolink camera or NVR?)"); }
  return out;
}

function check(r: CmdResult) {
  if (r.code !== 0) throw Object.assign(new Error(`Reolink: ${r.error?.detail ?? "command failed"}${r.error?.rspCode ? ` (${r.error.rspCode})` : ""}`), { rspCode: r.error?.rspCode });
  return r.value ?? {};
}

// Ends a session, so it doesn't keep one of the device's few sessions until its lease runs out
async function logout(c: ReolinkConfig, token: string) {
  await commands(c, [{ cmd: "Logout", action: 0, param: {} }], token).catch(() => {});
}

// Drops the cached session (logged out, when the device still answers)
async function expire(c: ReolinkConfig) {
  const key = tokenKey(c);
  const old = tokens.get(key);
  tokens.delete(key);
  if (old) await logout(c, old.token);
}

// One login at a time per device and user; the old session is logged out first (reolink_aio: no "max session")
function login(c: ReolinkConfig, fresh = false): Promise<string> {
  const key = tokenKey(c);
  const cached = tokens.get(key);
  if (!fresh && cached && cached.expires > Date.now()) return Promise.resolve(cached.token);
  const pending = logins.get(key);
  if (pending) return pending;
  const run = (async () => {
    await expire(c);
    const [r] = await commands(c, [{ cmd: "Login", action: 0, param: { User: { userName: c.username, password: c.password } } }]).catch(err => {
      if (err instanceof Http502) webServiceDown(c);
      throw err;
    });
    isBack(c);
    const v = check(r) as { Token?: { name: string; leaseTime: number } };
    if (!v.Token?.name) throw new Error("Reolink: login gave no token");
    tokens.set(key, { token: v.Token.name, expires: Date.now() + Math.max(60, v.Token.leaseTime - 300) * 1000, c });
    return v.Token.name;
  })().finally(() => logins.delete(key));
  logins.set(key, run);
  return run;
}

// A call with the session: an expired one (rspCode -6, "please login first") is renewed once; a busy device (502) drops
// the session and is tried once more, then left alone for a while
async function withSession<T>(c: ReolinkConfig, call: (token: string) => Promise<T>, expired: (r: T) => boolean): Promise<T> {
  try {
    const out = await call(await login(c));
    return expired(out) ? call(await login(c, true)) : out;
  } catch (err) {
    if (!(err instanceof Http502)) throw err;
    await expire(c);
    try { return await call(await login(c, true)); } catch (again) { rest(c, again); throw again; }
  }
}

const authed = (c: ReolinkConfig, cmds: Cmd[], what: Risky | "other" = "other") => withSession(c, token => commands(c, cmds, token, { what, label: cmds.map(x => x.cmd).join(", ") }), out => out.some(r => r.error?.rspCode === -6));

// Logs out of every device (the server is stopping), so restarts don't use up the devices' sessions
export async function reolinkLogoutAll() {
  const all = [...tokens.values()];
  tokens.clear();
  await Promise.all(all.map(t => logout(t.c, t.token)));
}

interface DevInfo { model?: string; name?: string; firmVer?: string; hardVer?: string; channelNum?: number; type?: string; serial?: string }
type Ver = { ver?: number };
interface Ability { abilityChn?: Record<string, Ver>[]; [key: string]: unknown }
type Value = Record<string, unknown>;

// Capability versions from GetAbility, as reolink_aio (github.com/starkillerOG/reolink_aio, MIT) reads them: 0 = not
// supported. hostVer: the device (or NVR) as a whole; chnVer: one camera channel.
const hostVer = (a: Ability, key: string) => (a[key] as Ver | undefined)?.ver ?? 0;
const chnVer = (a: Ability, ch: number, key: string) => a.abilityChn?.[ch]?.[key]?.ver ?? (a.abilityChn?.length === 1 ? a.abilityChn[0]?.[key]?.ver ?? 0 : 0);
const num = (v: unknown) => typeof v === "number" ? v : undefined;
const pick = (results: CmdResult[], cmd: string) => results.find(r => r.cmd === cmd && r.code === 0)?.value;

// Newer firmware (scheduleVersion) has the V20 alert commands instead of the old ones; the old ones must not be sent to it
const v20 = (a: Ability) => hostVer(a, "scheduleVersion") >= 1;
// With the app's automations (supportIfttt), email, FTP and siren on alarm are set there, not here
const automations = (a: Ability, ch: number) => chnVer(a, ch, "supportIfttt") > 0;

const statesOf = (ch: number): Cmd[] => [{ cmd: "GetMdState", action: 0, param: { channel: ch } }, { cmd: "GetAiState", action: 0, param: { channel: ch } }];

// The settings one channel can be asked for, from its abilities; every answer comes back in one request
function settingsOf(a: Ability, ch: number): Cmd[] {
  const p = { channel: ch };
  const has = (key: string) => chnVer(a, ch, key) > 0;
  const cmds: Cmd[] = [{ cmd: "GetIsp", param: p }];
  if (has("ledControl")) cmds.push({ cmd: "GetIrLights", param: p });
  if (has("powerLed") || has("indicatorLight")) cmds.push({ cmd: "GetPowerLed", param: p });
  if (has("floodLight") || has("supportFLswitch")) cmds.push({ cmd: "GetWhiteLed", param: p });
  if (has("battery")) cmds.push({ cmd: "GetBatteryInfo", param: p });
  if (has("aiTrack")) cmds.push({ cmd: "GetAiCfg", param: p });
  if (has("ptzPreset")) cmds.push({ cmd: "GetPtzPreset", param: p });
  if (has("ispBright") || has("ispContrast") || has("ispSatruation") || has("ispHue") || has("ispSharpen")) cmds.push({ cmd: "GetImage", param: p });
  const versioned = (cmd: string) => cmds.push({ cmd: v20(a) ? `${cmd}V20` : cmd, param: p });
  versioned("GetPush");
  versioned("GetRec");
  if (!automations(a, ch)) { versioned("GetEmail"); versioned("GetFtp"); }
  if ((has("alarmAudio") || has("supportAudioAlarm")) && !automations(a, ch)) versioned("GetAudioAlarm");
  cmds.push({ cmd: "GetMdAlarm", param: p });
  return cmds.map(c => ({ ...c, action: 0 }));
}

// A doorbell: by its model, or by what only doorbells have
const isDoorbell = (a: Ability, ch: number, model?: string) => chnVer(a, ch, "supportDoorbellLight") > 0 || /doorbell/i.test(model ?? "");
const RECORDER = (a: Ability) => (a.abilityChn?.length ?? 0) > 1;

// The rest of what a channel can be asked, gated as reolink_aio does; sent apart from the settings, less often
function extrasOf(a: Ability, ch: number, doorbell: boolean): Cmd[] {
  const p = { channel: ch };
  const has = (key: string) => chnVer(a, ch, key) > 0 || (!RECORDER(a) && hostVer(a, key) > 0);
  const cmds: Cmd[] = [{ cmd: "GetEnc", param: p }, { cmd: "GetManualRec", param: p }];
  if (doorbell) cmds.push({ cmd: "GetPowerLed", action: 1, param: p });   // action 1: the options it offers too
  const replies = has("supportAudioFileList"), auto = has("supportAutoReply");
  if (replies && (auto || has("supportAudioPlay") || has("supportQuickReplyPlay"))) cmds.push({ cmd: "GetAudioFileList", param: p });
  if (replies && auto) cmds.push({ cmd: "GetAutoReply", param: p });
  if (has("supportDingDongCtrl")) cmds.push({ cmd: "GetDingDongList", param: p });
  if (has("mask")) cmds.push({ cmd: "GetMask", param: p });
  if (has("mdWithPir")) cmds.push({ cmd: "GetPirInfo", param: p });
  if (has("supportAiSensitivity")) for (const [ai_type] of AI) cmds.push({ cmd: "GetAiAlarm", param: { ...p, ai_type } });
  if (hostVer(a, "supportBuzzer") > 0 && RECORDER(a)) cmds.push({ cmd: "GetBuzzerAlarmV20", param: p });
  return cmds.map(c => ({ action: 0, ...c }));
}

// The four "send alerts / record" switches: V20 firmware keeps scheduleEnable per channel, older ones schedule.enable
const ALERTS = [["Push", "Push notifications"], ["Email", "Email alerts"], ["Rec", "Recording"], ["Ftp", "FTP upload"]] as const;
const alertOn = (v: Value | undefined): boolean | undefined => {
  if (!v) return undefined;
  if (typeof v.scheduleEnable === "number") return v.scheduleEnable === 1;
  const s = v.schedule as Value | undefined;
  return typeof s?.enable === "number" ? s.enable === 1 : undefined;
};

const AI = [["people", "Person"], ["vehicle", "Vehicle"], ["dog_cat", "Animal"], ["face", "Face"], ["package", "Package"]] as const;
const DAY_NIGHT = ["Auto", "Color", "Black&White"];
const FLOOD_MODES: [number, string, string?][] = [[0, "Off"], [1, "Auto (motion at night)"], [2, "On at night", "supportFLKeepOn"], [3, "Schedule"], [4, "Auto, adaptive", "supportLightAutoBrightness"], [5, "Adaptive", "supportLightAutoBrightness"]];
// The picture's options in Isp, as reolink_aio writes them (SetIsp takes the whole object): [field, label, options, ability it needs]
const ISP: [string, string, [string | number, string][], string?][] = [
  ["hdr", "HDR", [[0, "Off"], [1, "Auto"], [2, "On"]], "supportIspHdr"],
  ["binningMode", "Binning", [[0, "Off"], [1, "Auto"], [2, "On"]], "supportIspBinningModeCfg"],
  ["exposure", "Exposure", [["Auto", "Auto"], ["LowNoise", "Low noise"], ["Anti-Smearing", "Anti-smearing"], ["Manual", "Manual"]]],
  ["antiFlicker", "Anti-flicker", [["Off", "Off"], ["Other", "Outdoor"], ["50HZ", "50 Hz"], ["60HZ", "60 Hz"]]],
  ["backLight", "Backlight", [["Off", "Off"], ["BackLightControl", "Backlight compensation"], ["DynamicRangeControl", "Dynamic range"]]],
];
const BUTTON_LIGHT: Record<string, string> = { KeepOff: "Off", Off: "Auto", On: "Auto, on at night", KeepOn: "On", Always: "On" };
const TUNE = 1;   // the chime's original tune
const IMAGE = [["bright", "ispBright", "Brightness"], ["contrast", "ispContrast", "Contrast"], ["saturation", "ispSatruation", "Saturation"], ["hue", "ispHue", "Hue"], ["sharpen", "ispSharpen", "Sharpness"]] as const;
const PTZ = [["Left", "Left"], ["Right", "Right"], ["Up", "Up"], ["Down", "Down"], ["ZoomInc", "Zoom in"], ["ZoomDec", "Zoom out"]] as const;
const CHARGE = ["Discharging", "Charging", "Charged"];

// One channel's controls and readings, from its answers
function channelEntities(a: Ability, ch: number, r: CmdResult[]): Pick<Device, "controls" | "readings"> {
  const controls: Device["controls"] = [];
  const readings: Device["readings"] = [];
  const md = pick(r, "GetMdState");
  if (md) readings.push({ key: "motion", label: "Motion", value: md.state === 1 ? "Detected" : "Clear", group: "sensor", track: true });
  const ai = pick(r, "GetAiState");
  for (const [key, label] of AI) {
    const v = ai?.[key];
    const now = typeof v === "number" ? v : num((v as Value | undefined)?.alarm_state);
    const state = typeof v === "number" || (v as Value | undefined)?.support === 1 ? now : undefined;
    if (state !== undefined) readings.push({ key: `ai:${key}`, label, value: state === 1 ? "Detected" : "Clear", group: "sensor", track: true });
  }
  const battery = pick(r, "GetBatteryInfo")?.Battery as Value | undefined;
  if (battery) {
    if (num(battery.batteryPercent) !== undefined) readings.push({ key: "battery", label: "Battery", value: `${battery.batteryPercent} %`, group: "sensor" });
    if (num(battery.chargeStatus) !== undefined) readings.push({ key: "charging", label: "Charging", value: CHARGE[battery.chargeStatus as number] ?? String(battery.chargeStatus), group: "diagnostic", track: true });
    if (num(battery.temperature) !== undefined) readings.push({ key: "battery_temp", label: "Battery temperature", value: `${battery.temperature} °C`, group: "diagnostic" });
  }
  const ir = pick(r, "GetIrLights")?.IrLights as Value | undefined;
  if (ir) controls.push({ type: "switch", key: "ir", label: "Infrared lights", on: ir.state !== "Off" });
  const flood = pick(r, "GetWhiteLed")?.WhiteLed as Value | undefined;
  if (flood) {
    controls.push({ type: "switch", key: "flood", label: "Floodlight", on: flood.state === 1 });
    if (num(flood.bright) !== undefined) controls.push({ type: "number", key: "flood:bright", label: "Floodlight brightness", value: flood.bright as number, min: 0, max: 100, step: 1, unit: "%" });
    if (num(flood.mode) !== undefined) {
      const options = FLOOD_MODES.filter(([, , ability]) => !ability || chnVer(a, ch, ability) > 0).map(([v, label]) => ({ value: String(v), label }));
      if (!options.some(o => o.value === String(flood.mode))) options.push({ value: String(flood.mode), label: FLOOD_MODES.find(m => m[0] === flood.mode)?.[1] ?? `Mode ${flood.mode}` });
      controls.push({ type: "select", key: "flood:mode", label: "Floodlight mode", value: String(flood.mode), options });
    }
  }
  const led = pick(r, "GetPowerLed")?.PowerLed as Value | undefined;
  if (led && typeof led.state === "string") controls.push({ type: "switch", key: "led", label: "Status LED", on: !["Off", "KeepOff"].includes(led.state) });
  const isp = pick(r, "GetIsp")?.Isp as Value | undefined;
  if (typeof isp?.dayNight === "string") controls.push({ type: "select", key: "daynight", label: "Day and night", value: isp.dayNight, options: DAY_NIGHT.map(v => ({ value: v, label: v === "Black&White" ? "Black and white" : v })) });
  for (const [field, label, options, ability] of ISP) {
    const v = isp?.[field] as string | number | undefined;
    // Firmware that doesn't list the HDR ability at all still has it when the camera reports it
    const listed = ability && (field !== "hdr" || a.abilityChn?.[ch]?.[ability] !== undefined);
    if (v === undefined || v === -1 || (listed && chnVer(a, ch, ability) <= 0)) continue;
    const all = options.some(([o]) => o === v) ? options : [...options, [v, String(v)] as [string | number, string]];
    controls.push({ type: "select", key: `isp:${field}`, label, value: String(v), options: all.map(([value, label]) => ({ value: String(value), label })) });
  }
  if (num(isp?.dayNightThreshold) !== undefined) controls.push({ type: "number", key: "isp:dayNightThreshold", label: "Day and night threshold", value: isp!.dayNightThreshold as number, min: 0, max: 100, step: 1 });
  const track = pick(r, "GetAiCfg");
  if (track && (num(track.bSmartTrack) !== undefined || num(track.aiTrack) !== undefined)) controls.push({ type: "switch", key: "track", label: "Auto tracking", on: (track.bSmartTrack ?? track.aiTrack) === 1 });
  const sens = pick(r, "GetMdAlarm")?.MdAlarm as Value | undefined;
  const sensDef = num((sens?.newSens as Value | undefined)?.sensDef);
  if (sens?.useNewSens === 1 && sensDef !== undefined) controls.push({ type: "number", key: "mdsens", label: "Motion sensitivity", value: 51 - sensDef, min: 1, max: 50, step: 1 });
  const siren = (pick(r, "GetAudioAlarmV20") ?? pick(r, "GetAudioAlarm"))?.Audio as Value | undefined;
  const sirenOn = siren ? (num(siren.enable) ?? num((siren.schedule as Value | undefined)?.enable)) : undefined;
  if (sirenOn !== undefined) controls.push({ type: "switch", key: "siren", label: "Siren on alarm", on: sirenOn === 1 });
  for (const [what, label] of ALERTS) {
    const on = alertOn((pick(r, `Get${what}V20`) ?? pick(r, `Get${what}`))?.[what] as Value | undefined);
    if (on !== undefined) controls.push({ type: "switch", key: `alert:${what}`, label, on });
  }
  const image = pick(r, "GetImage")?.Image as Value | undefined;
  for (const [field, ability, label] of IMAGE) {
    if (image && num(image[field]) !== undefined && chnVer(a, ch, ability) > 0) controls.push({ type: "number", key: `image:${field}`, label, value: image[field] as number, min: 0, max: 255, step: 1 });
  }
  // Pan / tilt / zoom (ptzType 1: zoom only; 2, 3, 5, 6, 7: pan and tilt), presets, siren
  const ptz = chnVer(a, ch, "ptzType");
  if (ptz) for (const [op, label] of PTZ) {
    const zoom = op.startsWith("Zoom");
    if (zoom ? [1, 2, 5].includes(ptz) : [2, 3, 5, 6, 7].includes(ptz)) controls.push({ type: "button", key: `ptz:${op}`, label });
  }
  const presets = (pick(r, "GetPtzPreset")?.PtzPreset as { id: number; name: string; enable: number }[] | undefined) ?? [];
  for (const p of presets.filter(p => Number(p.enable) === 1)) controls.push({ type: "button", key: `preset:${p.id}`, label: `Go to ${p.name}` });
  if (chnVer(a, ch, "alarmAudio") > 0 || chnVer(a, ch, "supportAudioAlarm") > 0) controls.push({ type: "button", key: "siren:play", label: "Sound siren" });
  extraEntities(r, controls, readings);
  return { controls, readings };
}

// What the "events" and "extras" reads add: a doorbell's button, light, replies and chimes, streams, masks, sensitivities
function extraEntities(r: CmdResult[], controls: Device["controls"], readings: Device["readings"]) {
  const events = pick(r, "GetEvents");
  const visitor = events?.visitor as Value | undefined;
  if (visitor?.support === 1) readings.unshift({ key: "visitor", label: "Doorbell button", value: visitor.alarm_state === 1 ? "Pressed" : "Not pressed", group: "sensor", track: true });
  const md = events?.md as Value | undefined;
  if (md) void [md.support, md.alarm_state];   // the same as GetMdState
  for (const [key, v] of Object.entries((events?.ai ?? {}) as Record<string, Value>)) {
    if (Array.isArray(v)) continue;
    void v.alarm_state;                        // the same as GetAiState, for the types it has
    if (v.support !== 1 || AI.some(([k]) => k === key) || key === "visitor") continue;
    readings.push({ key: `ai:${key}`, label: labelOf("", [key]), value: v.alarm_state === 1 ? "Detected" : "Clear", group: "sensor", track: true });
  }
  const lamps = r.filter(x => x.cmd === "GetPowerLed" && x.code === 0 && (x.value?.PowerLed as Value | undefined)?.eDoorbellLightState !== undefined);
  const lamp = lamps.find(x => x.range) ?? lamps[0];
  if (lamp) {
    const now = String((lamp.value!.PowerLed as Value).eDoorbellLightState);
    const range = (lamp.range?.PowerLed as Value | undefined)?.eDoorbellLightState;
    const values = Array.isArray(range) && range.length ? range.map(String) : ["Off", "On"];
    controls.push({ type: "select", key: "button_light", label: "Button light", value: now, options: [...new Set([...values, now])].map(value => ({ value, label: BUTTON_LIGHT[value] ?? value })) });
  }
  const files = (pick(r, "GetAudioFileList")?.AudioFileList as { id: number; fileName: string }[] | undefined) ?? [];
  const reply = pick(r, "GetAutoReply")?.AutoReply as Value | undefined;
  if (reply && files.length) {
    controls.push({ type: "select", key: "reply", label: "Automatic reply", value: reply.enable === 1 ? String(reply.fileId) : "-1", options: [{ value: "-1", label: "Off" }, ...files.map(f => ({ value: String(f.id), label: f.fileName }))] });
    if (num(reply.timeout) !== undefined) controls.push({ type: "number", key: "reply:wait", label: "Automatic reply after", value: reply.timeout as number, min: 1, max: 60, step: 1, unit: "s" });
  }
  for (const f of files) controls.push({ type: "button", key: `say:${f.id}`, label: `Say ${f.fileName}` });
  const chimes = ((pick(r, "GetDingDongList")?.DingDongList as Value | undefined)?.pairedlist as { deviceId: number; deviceName?: string; netState?: number }[] | undefined) ?? [];
  chimes.forEach(ch => {
    const name = `Chime${chimes.length > 1 ? ` ${ch.deviceName || ch.deviceId}` : ""}`;
    readings.push({ key: `chime:${ch.deviceId}`, label: name, value: ch.netState === 2 ? "Online" : "Offline", group: "diagnostic", track: true });
    const own = r.find(x => x.cmd === `DingDongOpt:${ch.deviceId}` && x.code === 0)?.value?.DingDong as Value | undefined;
    if (!own) return;
    if (num(own.volLevel) !== undefined) controls.push({ type: "number", key: `chime:${ch.deviceId}:volume`, label: `${name} volume`, value: own.volLevel as number, min: 0, max: 4, step: 1 });
    if (num(own.ledState) !== undefined) controls.push({ type: "switch", key: `chime:${ch.deviceId}:led`, label: `${name} light`, on: own.ledState === 1 });
    controls.push({ type: "button", key: `chime:${ch.deviceId}:play`, label: `Ring ${name.toLowerCase()}` });
  });
  const enc = pick(r, "GetEnc")?.Enc as Value | undefined;
  if (num(enc?.audio) !== undefined) controls.push({ type: "switch", key: "sound", label: "Record sound", on: enc!.audio === 1 });
  for (const [field, label] of [["mainStream", "Main stream"], ["subStream", "Sub stream"], ["extStream", "Balanced stream"]]) {
    const s = enc?.[field] as Value | undefined;
    if (!s) continue;
    const size = typeof s.size === "string" ? s.size.replace("*", "×") : s.width ? `${s.width}×${s.height}` : "";
    readings.push({ key: `enc:${field}`, label, value: [s.vType ? String(s.vType).toUpperCase() : "", size, s.frameRate ? `${s.frameRate} fps` : "", s.bitRate ? `${s.bitRate} kbps` : ""].filter(Boolean).join(" · "), group: "diagnostic" });
  }
  const mask = pick(r, "GetMask")?.Mask as Value | undefined;
  if (Array.isArray(mask?.area) && mask.area.length && num(mask.enable) !== undefined) controls.push({ type: "switch", key: "mask", label: "Privacy mask", on: mask.enable === 1 });
  const rec = pick(r, "GetManualRec")?.Rec as Value | undefined;
  if (num(rec?.enable) !== undefined) controls.push({ type: "switch", key: "manualrec", label: "Record now (10 min)", on: rec!.enable === 1 });
  const pir = pick(r, "GetPirInfo")?.pirInfo as Value | undefined;
  if (num(pir?.enable) !== undefined) controls.push({ type: "switch", key: "pir", label: "PIR sensor", on: pir!.enable === 1 });
  if (num(pir?.reduceAlarm) !== undefined) controls.push({ type: "switch", key: "pir:reduce", label: "PIR fewer false alarms", on: pir!.reduceAlarm === 1 });
  if (num(pir?.sensitive) !== undefined) controls.push({ type: "number", key: "pir:sens", label: "PIR sensitivity", value: 101 - (pir!.sensitive as number), min: 1, max: 100, step: 1 });
  for (const x of r) {
    const ai = x.cmd === "GetAiAlarm" && x.code === 0 ? x.value?.AiAlarm as Value | undefined : undefined;
    const known = AI.find(([k]) => k === ai?.ai_type);
    if (!ai || !known) continue;
    if (num(ai.sensitivity) !== undefined) controls.push({ type: "number", key: `aisens:${known[0]}`, label: `${known[1]} sensitivity`, value: ai.sensitivity as number, min: 0, max: 100, step: 1 });
    if (num(ai.stay_time) !== undefined) controls.push({ type: "number", key: `aistay:${known[0]}`, label: `${known[1]} alarm delay`, value: ai.stay_time as number, min: 0, max: 8, step: 1, unit: "s" });
  }
  const buzzer = pick(r, "GetBuzzerAlarmV20")?.Buzzer as Value | undefined;
  if (num(buzzer?.scheduleEnable) !== undefined) controls.push({ type: "switch", key: "buzzer", label: "Recorder buzzer", on: buzzer!.scheduleEnable === 1 });
}

// Device-wide readings: its CPU, Wi-Fi signal (cameras on Wi-Fi) and each disk's use
function hostReadings(a: Ability, r: CmdResult[]): Device["readings"] {
  const readings: Device["readings"] = [];
  const cpu = num((pick(r, "GetPerformance")?.Performance as Value | undefined)?.cpuUsed);
  if (cpu !== undefined) readings.push({ key: "cpu", label: "CPU usage", value: `${cpu} %`, group: "diagnostic" });
  const wifi = num(pick(r, "GetWifiSignal")?.wifiSignal);
  if (wifi !== undefined && hostVer(a, "wifi") > 0) readings.push({ key: "wifi", label: "Wi-Fi signal", value: `${-85 + 10 * wifi} dBm`, group: "diagnostic" });
  const disks = (pick(r, "GetHddInfo")?.HddInfo as { capacity?: number; size?: number; format?: number; mount?: number; storageType?: number }[] | undefined) ?? [];
  disks.forEach((d, n) => {
    const name = `${d.storageType === 2 ? "SD card" : "Disk"}${disks.length > 1 ? ` ${n + 1}` : ""}`;
    const used = d.capacity ? Math.round(100 * (1 - (d.size ?? 0) / d.capacity)) : undefined;
    readings.push({ key: `hdd:${n}`, label: `${name} used`, value: d.mount === 0 ? "Not mounted" : d.format === 0 ? "Not formatted" : used === undefined ? "Unknown" : `${used} %`, group: "diagnostic" });
  });
  return readings;
}

const restart = { type: "button" as const, key: "sys:restart", label: "Restart" };

// Answers that hardly change are kept: the abilities for an hour, the device's own data and each channel's settings for
// a minute (motion and detections are read every time). A change made here drops them.
const kept = shared("reolink kept", () => new Map<string, { at: number; value: Promise<CmdResult[]> }>());
function keep(c: ReolinkConfig, name: string, age: number, read: () => Promise<CmdResult[]>): Promise<CmdResult[]> {
  const key = `${deviceKey(c)}:${name}`;
  const had = kept.get(key);
  if (had && Date.now() - had.at < age) return had.value;
  const value = read();
  kept.set(key, { at: Date.now(), value });
  value.catch(() => { if (kept.get(key)?.value === value) kept.delete(key); });
  return value;
}
function dropKept(c: ReolinkConfig) { for (const key of [...kept.keys()]) if (key.startsWith(`${deviceKey(c)}:`) && !key.endsWith(":ability")) kept.delete(key); }

// Its abilities decide what is asked: without them the device would look as if it could do nothing, so failing to read
// them is an error, and the next read tries again
const abilityOf = async (c: ReolinkConfig) => (check((await keep(c, "ability", 3_600_000, async () => {
  const out = await authed(c, [{ cmd: "GetAbility", action: 0, param: { User: { userName: c.username } } }]);
  check(out[0]);
  return out;
}))[0]).Ability ?? {}) as Ability;

// Commands a device refused: not asked again for a day (some firmware hangs for 15 s on one it can't do), and listed on
// the device's page with the reason. -9: it doesn't have it; -26: it doesn't have it, or this login may not use it;
// -8: it never answered.
const REFUSED: Record<number, string> = { [-9]: "The camera doesn't have it", [-26]: "The camera doesn't have it, or this login may not use it", [-8]: "The camera didn't answer in time" };
const refused = shared("reolink refused", () => new Map<string, Map<string, { code: number; at: number }>>());
const nameOf = (x: Cmd) => [x.cmd, x.param?.channel, x.param?.ai_type].filter(v => v !== undefined).join(":");
function refusals(c: ReolinkConfig) {
  const all = refused.get(deviceKey(c)) ?? new Map<string, { code: number; at: number }>();
  refused.set(deviceKey(c), all);
  for (const [name, r] of all) if (Date.now() - r.at > 86_400_000) all.delete(name);
  return all;
}

// One batch, without what the device refused. A device that answers the whole batch with one "timeout" (-8) is stuck on
// one of the commands: they are asked one by one.
async function ask(c: ReolinkConfig, cmds: Cmd[], what: Risky | "other"): Promise<CmdResult[]> {
  const skip = refusals(c);
  const wanted = cmds.filter(x => !skip.has(nameOf(x)));
  if (!wanted.length || (what !== "other" && avoids(c, what))) return [];
  const out = await authed(c, wanted, what);
  const stuck = out.length === 1 && wanted.length > 1 && out[0].error?.rspCode === -8;
  if (stuck) {
    out.length = 0;
    for (const cmd of wanted) out.push({ ...(await authed(c, [cmd], what))[0], cmd: cmd.cmd });
  }
  if (out.length === wanted.length) out.forEach((r, n) => {
    const code = r.error?.rspCode ?? 0;
    if (code === -9 || code === -26 || (stuck && code === -8)) skip.set(nameOf(wanted[n]), { code, at: Date.now() });
  });
  return out;
}

// One channel: its settings, then its motion and detections (and a doorbell's button)
async function channelResults(c: ReolinkConfig, a: Ability, ch: number, doorbell: boolean): Promise<CmdResult[]> {
  const settings = settingsOf(a, ch), extras = extrasOf(a, ch, doorbell);
  const states = await ask(c, statesOf(ch), "other");
  const events = doorbell ? await ask(c, [{ cmd: "GetEvents", action: 0, param: { channel: ch } }], "events") : [];
  return [
    ...states, ...events,
    ...await keep(c, `settings:${ch}`, 55_000, () => ask(c, settings, "settings")),
    ...await keep(c, `extras:${ch}`, 5 * 60_000, async () => {
      const out = await ask(c, extras, "extras");
      const paired = ((pick(out, "GetDingDongList")?.DingDongList as Value | undefined)?.pairedlist as { deviceId: number; netState?: number }[] | undefined) ?? [];
      for (const chime of paired.filter(x => x.netState === 2)) {
        const [r] = await ask(c, [{ cmd: "DingDongOpt", action: 0, param: { DingDong: { channel: ch, option: 2, id: chime.deviceId } } }], "extras");
        if (r) out.push({ ...r, cmd: `DingDongOpt:${chime.deviceId}` });
      }
      return out;
    }),
  ];
}

// The answers, read through tracked(): what no control or reading used is listed on the device's page. Left out: email
// and FTP settings (accounts), and the hour-by-hour schedules.
const PRIVATE = /^Get(Email|Ftp)/;
const NOISE = /(^|\.)(channel|table|permit)(\.|$)/;
function answers(results: CmdResult[]) {
  const all = results.filter(r => r.code === 0 && r.value).map(r => {
    // Most answers are one named object ({ Isp: … }); one with plain values is named after its command
    const plain = Object.values(r.value!).some(v => typeof v !== "object");
    return { r, t: tracked(r.value!, { ignore: NOISE, prefix: plain ? r.cmd.replace(/^Get/, "") : "" }) };
  });
  return {
    results: all.map(({ r, t }) => ({ ...r, value: t.value })),
    // The status light is asked twice on a doorbell (once with its options): listed once
    left: () => all.filter(({ r }) => !PRIVATE.test(r.cmd) && !(r.range && all.some(x => x.r !== r && x.r.cmd === r.cmd))).flatMap(({ t }) => t.left()),
  };
}

// What couldn't be read, and the abilities the device lists that Tiberius never looked at. ch: a channel's, else the
// device as a whole (a single camera is both)
function missedOf(c: ReolinkConfig, results: CmdResult[], unused: string[] = [], ch?: number): DeviceReport["missed"] {
  const mine = (name: string) => ch === undefined ? !/:\d/.test(name) : name.split(":")[1] === String(ch);
  const thing = (cmd: string) => labelOf("", [cmd.replace(/^Get/, "").replace(/V20$/, "")]);
  const skipped = [...refusals(c)].filter(([name]) => mine(name));
  const failed = results.filter(r => r.code !== 0 && !skipped.some(([name]) => name.split(":")[0] === r.cmd));
  return [
    ...skipped.map(([name, r]) => ({ what: [thing(name.split(":")[0]), name.split(":")[2]].filter(Boolean).join(" "), why: REFUSED[r.code] })),
    ...failed.map(r => ({ what: thing(r.cmd), why: r.error?.detail ? `The camera answered: ${r.error.detail}` : "The camera didn't answer it" })),
    ...[...(avoided.get(deviceKey(c)) ?? [])].filter(what => (what === "performance") === (ch === undefined)).map(what => ({ what: RISKY[what], why: "Not asked: this firmware's web service stopped after it" })),
    ...unused.map(what => ({ what, why: "The camera has it, Tiberius doesn't use it yet" })),
  ];
}

// The abilities (version above 0) that nothing in this read looked at
function unusedAbilities(raw: Ability, t: Tracked<Ability>, ch?: number) {
  const names: string[] = [];
  const add = (path: string[], v: unknown) => { if (((v as Ver | null)?.ver ?? 0) > 0 && !t.used(...path, "ver")) names.push(labelOf("", [path[path.length - 1].replace(/^support/, "")])); };
  if (ch !== undefined) for (const [key, v] of Object.entries(raw.abilityChn?.[ch] ?? {})) add(["abilityChn", String(ch), key], v);
  if (ch === undefined || !RECORDER(raw)) for (const [key, v] of Object.entries(raw)) if (key !== "abilityChn") add([key], v);
  return [...new Set(names)].sort();
}

async function loadAvoided(i: Integration, c: ReolinkConfig) {
  if (!avoided.has(deviceKey(c))) avoided.set(deviceKey(c), new Set((await linkData(i.id)).reolink?.avoid ?? []));
}

// What this firmware can't be asked is remembered with the integration, so a restart of Tiberius doesn't try it again
export async function listReolinkDevices(i: Integration): Promise<Device[]> {
  const c = i.config as ReolinkConfig;
  const key = deviceKey(c);
  await loadAvoided(i, c);
  const save = async (firmware?: string) => {
    const link = await linkData(i.id);
    const avoid = [...(avoided.get(key) ?? [])];
    const next = { firmware: firmware ?? link.reolink?.firmware, avoid };
    if (JSON.stringify(next) !== JSON.stringify(link.reolink)) await saveLinkData(i.id, { ...link, reolink: next });
  };
  try {
    return await readDevices(c, async firmware => {
      const before = (await linkData(i.id)).reolink?.firmware;
      if (before && firmware && before !== firmware) { avoided.delete(key); refused.delete(key); }   // new firmware: everything may be asked again
      await save(firmware);
    });
  } catch (err) {
    await save();
    throw err;
  }
}

// Its main stream plays in a browser too: used when the live view fills the window
const sharper = (r: CmdResult[]) => /264/.test(String(((pick(r, "GetEnc")?.Enc as Value | undefined)?.mainStream as Value | undefined)?.vType ?? "")) ? { liveLarge: true } : {};

async function readDevices(c: ReolinkConfig, seen: (firmware?: string) => Promise<void>): Promise<Device[]> {
  const raw = await abilityOf(c);
  const seenAbilities = tracked(raw);
  const a = seenAbilities.value;
  // Its CPU, alone and before anything else: answering other requests raises it (reolink_aio does the same)
  const cpu = hostVer(a, "performance") > 0 ? await keep(c, "performance", 55_000, () => ask(c, [{ cmd: "GetPerformance", action: 0, param: {} }], "performance")) : [];
  const wifi = hostVer(a, "wifi") > 0;
  const read = await keep(c, "host", 55_000, async () => {
    const out = await authed(c, [
      { cmd: "GetDevInfo", action: 0, param: {} },
      { cmd: "GetHddInfo", action: 0, param: {} },
      ...(wifi ? [{ cmd: "GetWifiSignal", action: 0, param: {} }] : []),
    ]);
    check(out[0]);
    return out;
  });
  const hostRead = [...cpu, ...read];
  const own = answers(hostRead), host = own.results;
  const dev = (pick(host, "GetDevInfo") as { DevInfo?: DevInfo }).DevInfo ?? {};
  await seen(dev.firmVer);
  const canRestart = hostVer(a, "reboot") > 0;
  const details = [
    ...(dev.model ? [{ label: "Model", value: dev.model }] : []),
    ...(dev.firmVer ? [{ label: "Firmware", value: dev.firmVer }] : []),
    ...(dev.hardVer ? [{ label: "Hardware", value: dev.hardVer }] : []),
    { label: "Address", value: c.host },
  ];
  const readings = hostReadings(a, host);
  const channels = dev.channelNum ?? 1;
  if (channels <= 1 || /ipc/i.test(dev.type ?? "")) {
    const results = await channelResults(c, a, 0, isDoorbell(a, 0, dev.model));
    const got = answers(results);
    const e = channelEntities(a, 0, got.results);
    return [{
      id: "0", name: dev.name || dev.model || "Camera", model: dev.model, kind: "camera", online: true, ip: c.host.replace(/:\d+$/, ""),
      controls: [...e.controls, ...(canRestart ? [restart] : [])], readings: [...e.readings, ...readings], details, live: true, ...sharper(got.results),
      report: {
        more: [...own.left(), ...got.left()],
        missed: [...missedOf(c, hostRead), ...missedOf(c, results, unusedAbilities(raw, seenAbilities, 0), 0)],
      },
    }];
  }
  // NVR / hub: the recorder itself (CPU, disks, restart), then one device per channel with a camera on it
  const [st] = await authed(c, [{ cmd: "GetChannelstatus", action: 0, param: {} }]);
  const status = ((check(st) as { status?: { channel: number; name?: string; online?: number; typeInfo?: string }[] }).status ?? []);
  const cameras = await Promise.all(status.map(async s => {
    const failed: DeviceReport["missed"] = [];
    const results = s.online === 1 ? await channelResults(c, a, s.channel, isDoorbell(a, s.channel, s.typeInfo)).catch((err: unknown) => {
      failed.push({ what: "Settings and detections", why: err instanceof Error ? err.message : String(err) });
      return [] as CmdResult[];
    }) : [];
    const got = answers(results);
    const e = s.online === 1 ? channelEntities(a, s.channel, got.results) : { controls: [], readings: [] };
    return {
      id: String(s.channel),
      name: s.name || `Channel ${s.channel + 1}`,
      model: s.typeInfo || undefined,
      kind: "camera" as const,
      online: s.online === 1,
      ...e,
      details: [{ label: "Recorder", value: dev.name || dev.model || c.host }, { label: "Channel", value: String(s.channel + 1) }, ...(s.typeInfo ? [{ label: "Model", value: s.typeInfo }] : [])],
      live: true, ...sharper(got.results),
      report: { more: got.left(), missed: [...failed, ...s.online === 1 ? missedOf(c, results, unusedAbilities(raw, seenAbilities, s.channel), s.channel) : []] },
    };
  }));
  const recorder: Device = {
    id: "nvr", name: dev.name || dev.model || "Recorder", model: dev.model, kind: "other", online: true, ip: c.host.replace(/:\d+$/, ""),
    controls: canRestart ? [restart] : [], readings, details: [...details, { label: "Channels", value: String(channels) }],
    report: { more: own.left(), missed: missedOf(c, hostRead, unusedAbilities(raw, seenAbilities)) },
  };
  return [recorder, ...cameras];
}

// One setting: settings that are a whole object (ISP, image) are read first and sent back with the one field changed
export async function reolinkAction(c: ReolinkConfig, deviceId: string, key: string, value: unknown) {
  const send = async (cmds: Cmd[]) => { dropKept(c); try { for (const r of await authed(c, cmds)) check(r); } finally { dropKept(c); } };
  if (key === "sys:restart") return send([{ cmd: "Reboot", action: 0 }]);
  const ch = Number(deviceId);
  if (!Number.isInteger(ch) || ch < 0 || ch > 255) throw new Error("Unsupported action");
  const p = { channel: ch };
  const flag = (on: unknown) => { if (typeof on !== "boolean") throw new Error("Unsupported action"); return on ? 1 : 0; };
  const number = (v: unknown, min: number, max: number) => { if (typeof v !== "number" || !Number.isFinite(v)) throw new Error("Unsupported action"); return Math.round(Math.min(max, Math.max(min, v))); };
  const a = await abilityOf(c);
  const alert = key.match(/^alert:(Push|Email|Rec|Ftp)$/);
  if (alert) {
    const what = alert[1];
    if (v20(a)) return send([{ cmd: `Set${what}V20`, action: 0, param: { [what]: { scheduleEnable: flag(value), schedule: p } } }]);
    const [cur] = await authed(c, [{ cmd: `Get${what}`, action: 0, param: p }]);
    const v = (check(cur)[what] ?? {}) as Value;
    return send([{ cmd: `Set${what}`, action: 0, param: { [what]: { ...v, schedule: { ...(v.schedule as Value), enable: flag(value), channel: ch } } } }]);
  }
  const ptz = key.match(/^ptz:(Left|Right|Up|Down|ZoomInc|ZoomDec)$/);
  if (ptz) {
    // A short move: the camera keeps going until told to stop, so nothing else is asked in between
    const op = (token: string, name: string) => commands(c, [{ cmd: "PtzCtrl", action: 0, param: { ...p, op: name, speed: 32 } }], token, { what: "other", label: "PtzCtrl" }, requestNow);
    const out = await withSession(c, token => queued(c, async () => {
      const moved = await op(token, ptz[1]);
      if (moved[0]?.code !== 0) return moved;
      await new Promise(r => setTimeout(r, 600));
      for (let n = 0; ; n++) {
        try { const stopped = await op(token, "Stop"); if (stopped[0]?.code === 0 || n === 2) return stopped; }
        catch (err) { if (n === 2) throw err; }
        await new Promise(r => setTimeout(r, 200));
      }
    }), r => r.some(x => x.error?.rspCode === -6));
    for (const r of out) check(r);
    return;
  }
  const preset = key.match(/^preset:(\d{1,3})$/);
  if (preset) return send([{ cmd: "PtzCtrl", action: 0, param: { ...p, op: "ToPos", id: Number(preset[1]), speed: 32 } }]);
  const image = key.match(/^image:(bright|contrast|saturation|hue|sharpen)$/);
  if (image) return send([{ cmd: "SetImage", action: 0, param: { Image: { ...p, [image[1]]: number(value, 0, 255) } } }]);
  const say = key.match(/^say:(\d{1,6})$/);
  if (say) return send([{ cmd: "QuickReplyPlay", action: 0, param: { id: Number(say[1]), ...p } }]);
  const sens = key.match(/^ai(sens|stay):(people|vehicle|dog_cat|face|package)$/);
  if (sens) return send([{ cmd: "SetAiAlarm", action: 0, param: { AiAlarm: { ...p, ai_type: sens[2], ...(sens[1] === "sens" ? { sensitivity: number(value, 0, 100) } : { stay_time: number(value, 0, 8) }) } } }]);
  const chime = key.match(/^chime:(\d{1,12}):(volume|led|play)$/);
  if (chime) {
    const which = { ...p, id: Number(chime[1]) };
    if (chime[2] === "play") return send([{ cmd: "DingDongOpt", action: 0, param: { DingDong: { ...which, option: 4, musicId: TUNE } } }]);
    // Its name, volume and light are written together: the others as they are now
    const [cur] = await authed(c, [{ cmd: "DingDongOpt", action: 0, param: { DingDong: { ...which, option: 2 } } }]);
    const { name, volLevel, ledState } = check(cur).DingDong as Value;
    return send([{ cmd: "DingDongOpt", action: 0, param: { DingDong: { ...which, option: 3, name, volLevel: chime[2] === "volume" ? number(value, 0, 4) : volLevel, ledState: chime[2] === "led" ? flag(value) : ledState } } }]);
  }
  const isp = key.match(/^isp:(\w+)$/);
  if (isp) {
    const options = ISP.find(([field]) => field === isp[1])?.[2];
    const next = isp[1] === "dayNightThreshold" ? number(value, 0, 100) : options?.find(([o]) => String(o) === value)?.[0];
    if (next === undefined) throw new Error("Unsupported action");
    const [cur] = await authed(c, [{ cmd: "GetIsp", action: 0, param: p }]);
    return send([{ cmd: "SetIsp", action: 0, param: { Isp: { ...(check(cur).Isp as Value), [isp[1]]: next } } }]);
  }
  switch (key) {
    case "button_light": {
      if (typeof value !== "string" || !(value in BUTTON_LIGHT)) throw new Error("Unsupported action");
      return send([{ cmd: "SetPowerLed", action: 0, param: { PowerLed: { ...p, eDoorbellLightState: value } } }]);
    }
    case "reply": {
      const id = Number(value);
      if (!Number.isInteger(id)) throw new Error("Unsupported action");
      return send([{ cmd: "SetAutoReply", action: 0, param: { AutoReply: id < 0 ? { ...p, enable: 0 } : { ...p, enable: 1, fileId: id } } }]);
    }
    case "reply:wait": return send([{ cmd: "SetAutoReply", action: 0, param: { AutoReply: { ...p, timeout: number(value, 1, 60) } } }]);
    case "sound": {
      const [cur] = await authed(c, [{ cmd: "GetEnc", action: 0, param: p }]);
      return send([{ cmd: "SetEnc", action: 0, param: { Enc: { ...(check(cur).Enc as Value), audio: flag(value) } } }]);
    }
    case "mask": return send([{ cmd: "SetMask", action: 0, param: { Mask: { ...p, enable: flag(value) } } }]);
    case "manualrec": return send([{ cmd: "SetManualRec", action: 0, param: { Rec: { ...p, enable: flag(value), ...(value ? { duration: 600 } : {}) } } }]);
    case "pir": return send([{ cmd: "SetPirInfo", action: 0, param: { pirInfo: { ...p, enable: flag(value) } } }]);
    case "pir:reduce": return send([{ cmd: "SetPirInfo", action: 0, param: { pirInfo: { ...p, reduceAlarm: flag(value) } } }]);
    case "pir:sens": return send([{ cmd: "SetPirInfo", action: 0, param: { pirInfo: { ...p, sensitive: 101 - number(value, 1, 100) } } }]);
    case "buzzer": return send([{ cmd: "SetBuzzerAlarmV20", action: 0, param: { Buzzer: { scheduleEnable: flag(value), schedule: p } } }]);
    case "ir": return send([{ cmd: "SetIrLights", action: 0, param: { IrLights: { ...p, state: flag(value) ? "Auto" : "Off" } } }]);
    case "led": return send([{ cmd: "SetPowerLed", action: 0, param: { PowerLed: { ...p, state: flag(value) ? "On" : "Off" } } }]);
    case "flood": return send([{ cmd: "SetWhiteLed", action: 0, param: { WhiteLed: { ...p, state: flag(value) } } }]);
    case "flood:bright": return send([{ cmd: "SetWhiteLed", action: 0, param: { WhiteLed: { ...p, bright: number(value, 0, 100) } } }]);
    case "flood:mode": return send([{ cmd: "SetWhiteLed", action: 0, param: { WhiteLed: { ...p, mode: number(Number(value), -10, 10) } } }]);
    case "track": {
      const [cur] = await authed(c, [{ cmd: "GetAiCfg", action: 0, param: p }]);
      return send([{ cmd: "SetAiCfg", action: 0, param: { ...p, ["bSmartTrack" in check(cur) ? "bSmartTrack" : "aiTrack"]: flag(value) } }]);
    }
    case "mdsens": return send([{ cmd: "SetMdAlarm", action: 0, param: { MdAlarm: { ...p, useNewSens: 1, newSens: { sensDef: 51 - number(value, 1, 50) } } } }]);
    case "siren": {
      return send([v20(a)
        ? { cmd: "SetAudioAlarmV20", action: 0, param: { Audio: { enable: flag(value), schedule: p } } }
        : { cmd: "SetAudioAlarm", action: 0, param: { Audio: { schedule: { enable: flag(value), channel: ch } } } }]);
    }
    case "siren:play": return send([{ cmd: "AudioAlarmPlay", action: 0, param: { ...p, alarm_mode: "times", times: 1 } }]);
    case "daynight": {
      if (typeof value !== "string" || !DAY_NIGHT.includes(value)) throw new Error("Unsupported action");
      const [cur] = await authed(c, [{ cmd: "GetIsp", action: 0, param: p }]);
      return send([{ cmd: "SetIsp", action: 0, param: { Isp: { ...(check(cur).Isp as Value), dayNight: value } } }]);
    }
  }
  throw new Error("Unsupported action");
}

// The camera's live stream as HTTP-FLV (H.264 sub stream, which browsers play), read through Tiberius: the browser
// never sees the camera's address or login. large: the main stream, offered when it is H.264 too (liveLarge). Cameras with RTMP turned off answer with an error, and the page falls
// back to a picture refreshed every second.
export async function reolinkLive(i: Integration, channel: number, signal: AbortSignal, large = false): Promise<http.IncomingMessage> {
  const c = i.config as ReolinkConfig;
  await loadAvoided(i, c);
  if (avoids(c, "live")) throw new Error("Reolink: no live stream (this firmware's web service stops when it is opened)");
  const [net] = await authed(c, [{ cmd: "GetNetPort", action: 0, param: {} }]);
  const rtmp = num(((net.value ?? {}).NetPort as Value | undefined)?.rtmpPort) ?? 1935;
  const q = new URLSearchParams({ port: String(rtmp), app: "bcs", stream: `channel${channel}_${large ? "main" : "sub"}.bcs`, user: c.username, password: c.password });
  const lib = c.https ? https : http;
  asked(c, { what: "live", label: "live stream (/flv)" });
  return new Promise((resolve, reject) => {
    const req = lib.get(`${c.https ? "https" : "http"}://${c.host}/flv?${q}`, { signal, timeout: 10_000, ...(c.https ? { rejectUnauthorized: false } : {}) }, res => {
      if (res.statusCode !== 200 || !/flv|octet/i.test(String(res.headers["content-type"] ?? "flv"))) {
        res.resume();
        reject(new Error(`Reolink: no live stream (HTTP ${res.statusCode}). RTMP may be off in the camera's network settings.`));
        return;
      }
      req.setTimeout(0);
      resolve(res);
    });
    req.on("timeout", () => req.destroy(new Error(`No answer from ${c.host} within 10 s`)));
    req.on("error", reject);
  });
}
export async function reolinkSnapshot(c: ReolinkConfig, channel: number): Promise<{ type: string; data: Buffer }> {
  const res = await withSession(c,
    token => request(c, `/cgi-bin/api.cgi?cmd=Snap&channel=${channel}&rs=${Date.now().toString(36)}&token=${encodeURIComponent(token)}`, undefined, { what: "other", label: "Snap" })
      .then(r => { if (r.status === 502 || r.status === 404) throw new Http502(r.status); return r; }),
    // Only "please login first" means a new session; anything else is an error, not a reason to log in again
    r => !r.type.startsWith("image/") && /please login first/i.test(r.data.toString("utf8")));
  if (res.status !== 200 || !res.type.startsWith("image/")) throw new Error(`Reolink: no snapshot (HTTP ${res.status})`);
  return { type: res.type, data: res.data };
}
