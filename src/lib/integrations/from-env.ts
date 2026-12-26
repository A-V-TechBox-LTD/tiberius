import { createHash } from "crypto";
import { logAudit } from "@/lib/audit";
import { getSetting, setSetting } from "@/lib/encryption";
import { describeError } from "@/lib/errors";
import { getHome, saveZone } from "@/lib/location/zones";
import { zoneInput } from "@/lib/location/zone-types";
import { addCamera, addEsphome, changeCamera, changeEsphome } from "./cameras";
import { accountOf, buildCamera, buildConfig, buildEsphome, cameraInput, esphomeInput, integrationInput } from "./input";
import { forgetLinks } from "./links";
import { createIntegration, getIntegration, listIntegrations, updateIntegration, type Integration, type IntegrationConfig } from "./store";
import { EFFORTS, providerInfo, type ProviderKey } from "./types";

// Integrations set in docker-compose.yml, so that a new installation starts with them: TIBERIUS_<NAME>_ENABLED=true and
// the settings of its form (.env.example has them all). Applied at startup, when they are new or have changed: what is
// changed or removed in Tiberius afterwards stays that way until the variables change. Turned off or left out, they
// change nothing: an integration is removed in Tiberius.

type Read = (key: string) => string;
interface Kind {
  provider: ProviderKey; prefix: string;
  one?: boolean;                                    // one of a kind; the others can be several: TIBERIUS_REOLINK_2_HOST…
  fields: (v: Read) => Record<string, unknown>;     // as the Add form sends them
  names?: Record<string, string>;                   // a field's variable, where it isn't the field in capitals
}

const yes = (text: string) => /^(true|yes|on|1)$/i.test(text);
const login = (v: Read) => ({ username: v("USERNAME"), password: v("PASSWORD") });

const KINDS: Kind[] = [
  { provider: "shelly", prefix: "SHELLY", fields: v => ({ method: "key", host: v("HOST"), authKey: v("AUTH_KEY") }), names: { authKey: "AUTH_KEY" } },
  { provider: "tuya", prefix: "TUYA", fields: v => ({ region: v("REGION"), accessId: v("ACCESS_ID"), accessSecret: v("ACCESS_SECRET") }), names: { accessId: "ACCESS_ID", accessSecret: "ACCESS_SECRET" } },
  { provider: "broadlink", prefix: "BROADLINK", one: true, fields: v => ({ hosts: v("HOSTS") }) },
  { provider: "reolink", prefix: "REOLINK", fields: v => ({ host: v("HOST"), https: yes(v("HTTPS")), ...login(v) }) },
  { provider: "frigate", prefix: "FRIGATE", fields: v => ({ host: v("HOST"), https: yes(v("HTTPS")), ...login(v) }) },
  { provider: "unifi", prefix: "UNIFI", fields: v => ({ host: v("HOST"), site: v("SITE"), ...login(v) }) },
  { provider: "mqtt", prefix: "MQTT", fields: v => ({ host: v("HOST"), tls: yes(v("TLS")), prefix: v("PREFIX"), ...login(v) }) },
  { provider: "matter", prefix: "MATTER", one: true, fields: () => ({}) },
  { provider: "homepod", prefix: "HOMEPOD", one: true, fields: v => ({ discover: !v("DISCOVER") || yes(v("DISCOVER")), hosts: v("HOSTS") }) },
  { provider: "spotify", prefix: "SPOTIFY", fields: v => ({ clientId: v("CLIENT_ID"), soloistKey: v("SOLOIST_KEY"), reminderEmail: v("REMINDER_EMAIL"), reminderDays: v("REMINDER_DAYS") ? Number(v("REMINDER_DAYS")) : undefined }), names: { clientId: "CLIENT_ID", soloistKey: "SOLOIST_KEY", reminderEmail: "REMINDER_EMAIL", reminderDays: "REMINDER_DAYS" } },
  { provider: "weather", prefix: "WEATHER", one: true, fields: () => ({}) },
  { provider: "anthropic", prefix: "ANTHROPIC", one: true, fields: () => ({}) },
  { provider: "openai", prefix: "OPENAI", one: true, fields: () => ({}) },
  { provider: "elevenlabs", prefix: "ELEVENLABS", one: true, fields: v => ({ apiKey: v("API_KEY"), language: v("LANGUAGE") ? v("LANGUAGE").toLowerCase().replace(/^any$/, "") : undefined }), names: { apiKey: "API_KEY" } },
];

// What was applied last from each set of variables: its fingerprint, and the integration (or camera, or ESPHome device) it became
type Applied = Record<string, { hash: string; id: number; camera?: string; device?: string }>;
const APPLIED = "env_integrations";
const readApplied = async (): Promise<Applied> => { try { return JSON.parse(await getSetting(APPLIED) ?? "{}"); } catch { return {}; } };

const say = (what: string, text: string) => console.error(`[variables] ${what}: ${text}`);
const env = (name: string) => (process.env[name] ?? "").trim();
// Its variables: a value left empty counts as not given
const reader = (prefix: string): Read => key => env(`TIBERIUS_${prefix}_${key}`);
const YEAR = 365 * 86_400_000;

// The numbers in use: TIBERIUS_REOLINK_… is the first, TIBERIUS_REOLINK_2_… the second
function numbersOf(prefix: string): number[] {
  const own = new RegExp(`^TIBERIUS_${prefix}_(\\d{1,3})_`);
  return [...new Set(Object.keys(process.env).flatMap(k => { const m = own.exec(k); return m && env(k) ? [Number(m[1])] : []; }))].filter(n => n > 0).sort((a, b) => a - b);
}

// The settings only a sign-in gives otherwise: Claude's token (claude setup-token), and which model answers
function aiSettings(config: IntegrationConfig, v: Read): string | IntegrationConfig {
  if (config.provider !== "anthropic" && config.provider !== "openai") return config;
  const token = config.provider === "anthropic" ? v("TOKEN") : "", model = v("MODEL"), effort = v("EFFORT").toLowerCase();
  if (token && !/^sk-ant-oat\d*-[\w-]{20,}$/.test(token)) return "TOKEN isn't a token from claude setup-token (it starts with sk-ant-oat)";
  if (effort && !EFFORTS[effort]) return `EFFORT is one of ${Object.keys(EFFORTS).join(", ")}`;
  return { ...config, ...(token && config.backup?.token !== token ? { backup: { token, ends: Date.now() + YEAR } } : {}), ...(model ? { model } : {}), ...(effort ? { effort } : {}) };
}

// True: something was added or changed
async function applyOne(kind: Kind, slot: string, applied: Applied): Promise<boolean> {
  const v = reader(slot);
  if (!yes(v("ENABLED"))) return false;
  const fields = kind.fields(v), hash = createHash("sha256").update(JSON.stringify([fields, v("NAME"), v("TOKEN"), v("MODEL"), v("EFFORT")])).digest("hex");
  if (applied[slot]?.hash === hash) return false;

  const label = providerInfo(kind.provider)!.label;
  const parsed = integrationInput.safeParse({ provider: kind.provider, name: v("NAME") || label, ...fields });
  if (!parsed.success) {
    const issue = parsed.error.issues[0], field = String(issue.path[0] ?? "");
    say(`TIBERIUS_${slot}_${kind.names?.[field] ?? field.toUpperCase()}`, kind.provider === "tuya" && field === "region" ? "use eu, eu-w, us, us-e, in, sg or cn" : v(kind.names?.[field] ?? field.toUpperCase()) ? issue.message : "is missing");
    return false;
  }
  // The one these variables made before, or one that is there already for the same account
  const all = (await listIntegrations()).filter(i => i.config.provider === kind.provider);
  const before = applied[slot] && all.find(i => i.id === applied[slot].id);
  const found = await buildConfig(parsed.data);
  const was: Integration | undefined = before ?? (kind.one ? all[0] : typeof found === "string" ? undefined : all.find(i => accountOf(i.config) === accountOf(found)));
  const built = was ? await buildConfig(parsed.data, was.config) : found;
  const config = typeof built === "string" ? built : aiSettings(built, v);
  if (typeof config === "string") { say(`TIBERIUS_${slot}`, config); return false; }

  const name = v("NAME") || was?.name || label;
  const id = was ? was.id : await createIntegration(name, config);
  if (was) {
    await updateIntegration(id, { name, config });
    if (accountOf(was.config) !== accountOf(config)) await forgetLinks(id);
  }
  applied[slot] = { hash, id };
  await setSetting(APPLIED, JSON.stringify(applied));
  await logAudit({ action: was ? "update" : "create", resource: "integration", detail: `${kind.provider}: ${name}, from the environment variables` });
  console.log(`[variables] ${name}: ${was ? "updated" : "added"}`);
  if (config.provider === "elevenlabs") void import("./elevenlabs").then(async m => { const i = await getIntegration(id); if (i && m.isElevenLabs(i)) await m.loadElevenLabs(i); }).catch(err => say(name, describeError(err)));   // its voices
  if (config.provider === "anthropic" || config.provider === "openai") {
    // Asks its maker which models there are: in the background, it takes seconds
    void import("./ai").then(async m => { const i = await getIntegration(id); if (i && m.isAiIntegration(i) && m.isSignedIn(i.config)) await m.loadAi(i); }).catch(err => say(name, describeError(err)));
  }
  return true;
}

// Cameras by their address: TIBERIUS_CAMERA_1_URL…, all in the one integration
async function applyCamera(n: number, applied: Applied) {
  const slot = `CAMERA_${n}`, v = reader(slot);
  if (!v("URL")) return;
  const fields = { name: v("NAME") || `Camera ${n}`, url: v("URL"), ...login(v) }, hash = createHash("sha256").update(JSON.stringify(fields)).digest("hex");
  if (applied[slot]?.hash === hash) return;
  const input = cameraInput.safeParse(fields);
  const camera = input.success ? buildCamera(input.data) : "Enter the camera's stream address, such as rtsp://192.0.2.20:554/live";
  if (typeof camera === "string") return say(`TIBERIUS_${slot}`, camera);
  const all = (await listIntegrations()).flatMap(i => i.config.provider === "rtsp" ? i.config.cameras.map(c => ({ i, c })) : []);
  const was = all.find(({ i, c }) => i.id === applied[slot]?.id && c.id === applied[slot]?.camera) ?? all.find(({ c }) => c.url === camera.url);
  if (was) await changeCamera(was.i.id, was.c.id, c => ({ ...c, ...camera }));
  const made = was ? { id: was.i.id, camera: was.c } : await addCamera(camera);
  applied[slot] = { hash, id: made.id, camera: made.camera.id };
  await setSetting(APPLIED, JSON.stringify(applied));
  await logAudit({ action: was ? "update" : "create", resource: "device", detail: `${camera.name}, from the environment variables` });
  console.log(`[variables] ${camera.name}: ${was ? "updated" : "added"}`);
}

// ESPHome devices: TIBERIUS_ESPHOME_1_HOST…, all in the one integration
async function applyEsphome(n: number, applied: Applied) {
  const slot = `ESPHOME_${n}`, v = reader(slot);
  if (!v("HOST")) return;
  const fields = { name: v("NAME") || `ESPHome ${n}`, host: v("HOST"), key: v("KEY") }, hash = createHash("sha256").update(JSON.stringify(fields)).digest("hex");
  if (applied[slot]?.hash === hash) return;
  const input = esphomeInput.safeParse(fields), device = input.success ? buildEsphome(input.data) : input.error.issues[0].message;
  if (typeof device === "string") return say(`TIBERIUS_${slot}`, device);
  const all = (await listIntegrations()).flatMap(i => i.config.provider === "esphome" ? i.config.devices.map(d => ({ i, d })) : []);
  const was = all.find(({ i, d }) => i.id === applied[slot]?.id && d.id === applied[slot]?.device) ?? all.find(({ d }) => d.host === device.host);
  if (was) await changeEsphome(was.i.id, was.d.id, d => ({ ...d, ...device }));
  const made = was ? { id: was.i.id, device: was.d } : await addEsphome(device);
  applied[slot] = { hash, id: made.id, device: made.device.id };
  await setSetting(APPLIED, JSON.stringify(applied));
  await logAudit({ action: was ? "update" : "create", resource: "device", detail: `${device.name}, from the environment variables` });
  console.log(`[variables] ${device.name}: ${was ? "updated" : "added"}`);
}

// Home, for the weather and for sunrise and sunset: only when there is none yet
async function applyHome() {
  const v = reader("HOME");
  if (!v("LATITUDE") || !v("LONGITUDE") || await getHome()) return;
  const zone = zoneInput.safeParse({ name: v("NAME") || "Home", latitude: Number(v("LATITUDE")), longitude: Number(v("LONGITUDE")), radius: Number(v("RADIUS") || 100), home: true });
  if (!zone.success) return say(`TIBERIUS_HOME_${String(zone.error.issues[0].path[0] ?? "").toUpperCase()}`, zone.error.issues[0].message);
  await saveZone(null, zone.data);
  await logAudit({ action: "create", resource: "zone", detail: `${zone.data.name}, from the environment variables` });
  console.log(`[variables] ${zone.data.name}: added`);
}

// Never in the way of the start: what is wrong is said in the log, and tried again at the next start
export async function applyVariables() {
  const safely = async (what: string, job: () => Promise<unknown>) => { try { await job(); } catch (err) { say(what, describeError(err)); } };
  const applied = await readApplied();
  await safely("TIBERIUS_HOME", applyHome);                    // before the weather, which needs it
  for (const kind of KINDS) {
    const slots = [kind.prefix, ...(kind.one ? [] : numbersOf(kind.prefix).map(n => `${kind.prefix}_${n}`))];
    for (const slot of slots) await safely(`TIBERIUS_${slot}`, () => applyOne(kind, slot, applied));
  }
  if (yes(env("TIBERIUS_CAMERAS_ENABLED"))) for (const n of numbersOf("CAMERA")) await safely(`TIBERIUS_CAMERA_${n}`, () => applyCamera(n, applied));
  if (yes(env("TIBERIUS_ESPHOME_ENABLED"))) for (const n of numbersOf("ESPHOME")) await safely(`TIBERIUS_ESPHOME_${n}`, () => applyEsphome(n, applied));
}
