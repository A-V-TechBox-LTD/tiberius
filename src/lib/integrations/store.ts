import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { integrations } from "@/lib/db/schema";
import { decrypt, encrypt } from "@/lib/encryption";
import { numberOf, withNumbers } from "@/lib/numbers";
import { forgetIntegration } from "./history";
import { forgetLinks, linkCounts } from "./links";
import { forgetHomePods, restartHomepodSpotify } from "./homepod";
import { forgetHomePodStore } from "./homepod-store";
import { forgetIntegrationAreas } from "@/lib/location/areas";
import { SECURITY_CONVENTIONS } from "@/lib/security-conventions";
import type { AiModel, IntegrationStatus, IntegrationSummary, LinkCount, ProviderKey, SpeechUsage } from "./types";
import type { RoborockConfig } from "./roborock";

// Each provider's settings and secrets, stored as encrypted JSON in webapp_integrations.config
export type ShellyConfig =
  | { method: "oauth"; host: string; accessToken: string; refreshToken?: string; expires?: number }
  | { method: "key"; host: string; authKey: string };
export type TuyaConfig = { method: "api"; region: string; accessId: string; accessSecret: string };
export type ReolinkConfig = { method: "local"; host: string; https: boolean; username: string; password: string };
// Frigate: no username on its internal port 5000 (no login there)
export type FrigateConfig = { method: "local"; host: string; https: boolean; username: string; password: string };
// Cameras by their RTSP address (kept without the login), each a device: all in one integration (cameras.ts)
export type RtspCamera = { id: string; name: string; url: string; username: string; password: string };
export type RtspConfig = { method: "local"; cameras: RtspCamera[] };
// ESPHome devices by their address, all in one integration (cameras.ts). key: "" for one that isn't encrypted
export type EsphomeDevice = { id: string; name: string; host: string; key: string };
export type EsphomeConfig = { method: "local"; devices: EsphomeDevice[] };
// Broadlink: one integration, many devices (one per address); each remote's learned buttons are kept by its address
// Spotify: the owner's own Spotify app (its Client ID) and the account signed in through it (PKCE, no secret); player:
// the Spotify Connect device it was last set to or played on; soloistKey: for Spotify's player on HomePods;
// signedInAt: the sign-in ends 180 days later; reminder…: the email before that; reminded: the last one sent, in days before
export type SpotifyConfig = { method: "oauth"; clientId: string; accessToken: string; refreshToken: string; expires: number; account?: string; product?: string; player?: { id: string; name: string }; soloistKey?: string; signedInAt?: number; reminderEmail?: string; reminderDays?: number; reminded?: number };
export type BroadlinkConfig = { method: "local"; hosts: string[]; commands: { id?: number; host: string; name: string; code: string }[] };
// MQTT: a broker; prefix: the topic under which devices announce themselves (mqtt.ts)
export type MqttConfig = { method: "broker"; host: string; tls: boolean; username: string; password: string; prefix: string };
// UniFi: a console and an account on it (apiKey: added before v0.1.213, until an account is entered)
export type UnifiConfig = { method: "key" | "local"; host: string; username: string; password: string; apiKey?: string; site: string };
// HomePod: found on the network (discover) and/or at typed addresses; address: this server's own, for the clock the
// speakers follow, when it can't be seen from inside (Docker); soloistKey: from v0.1.182, moved to Spotify (homepod-store.ts)
export type HomePodConfig = { method: "local"; discover: boolean; hosts: string[]; soloistKey?: string };

// Anthropic, OpenAI: the sign-in as Claude Code or Codex wrote it (ai-program.ts), whose it is and its end, and what is used.
// models: what the account could use at the last check, so that its page has them at once.
// backup: Claude's token for when the sign-in is over (claude-code.ts), and its end
export type AiSettings = { method: "oauth"; signIn?: Record<string, string>; account?: string; signInEnds?: number; signedInAt?: number; backup?: { token: string; ends: number }; model?: string; modelLabel?: string; effort?: string; models?: AiModel[] };

// ElevenLabs: the voice ("": none), the language ("": any) and who thinks ("": the AI of the chats). voices, usage: as of the last check
export type ElevenLabsSettings = { method: "key"; apiKey: string; voice?: string; language: string; answers?: string; voices?: { value: string; label: string; sample?: string }[]; usage?: SpeechUsage };

export type IntegrationConfig =
  | ({ provider: "shelly" } & ShellyConfig)
  | ({ provider: "tuya" } & TuyaConfig)
  | ({ provider: "reolink" } & ReolinkConfig)
  | ({ provider: "frigate" } & FrigateConfig)
  | ({ provider: "rtsp" } & RtspConfig)
  | ({ provider: "esphome" } & EsphomeConfig)
  | ({ provider: "roborock" } & RoborockConfig)
  | ({ provider: "broadlink" } & BroadlinkConfig)
  | { provider: "matter"; method: "code" }   // its keys and devices are in its link data (matter.ts)
  | ({ provider: "mqtt" } & MqttConfig)
  | ({ provider: "unifi" } & UnifiConfig)
  | ({ provider: "spotify" } & SpotifyConfig)
  | ({ provider: "homepod" } & HomePodConfig)
  | { provider: "weather"; method: "home" }   // nothing to keep: it is for the Home zone
  | ({ provider: "elevenlabs" } & ElevenLabsSettings)
  | ({ provider: "anthropic" | "openai" } & AiSettings);

export type Integration = {
  id: number;
  number: number;
  name: string;
  status: IntegrationStatus;
  statusMessage: string | null;
  checkedAt: Date | null;
  createdAt: Date | null;
  config: IntegrationConfig;
  link?: LinkCount;
};

type Row = typeof integrations.$inferSelect;

function fromRow(row: Row & { number: number }): Integration {
  let stored: Record<string, unknown> = {};
  try { stored = JSON.parse(decrypt(row.config)); } catch { /* unreadable (encryption key changed): treated as empty */ }
  return {
    id: row.id,
    number: row.number,
    name: row.name,
    status: row.status as IntegrationStatus,
    statusMessage: row.statusMessage,
    checkedAt: row.checkedAt,
    createdAt: row.createdAt,
    config: upgrade({ ...stored, provider: row.provider }),
  };
}

// Saved before v0.1.152, a Broadlink integration had one address (host) and its buttons had none
function upgrade(c: Record<string, unknown>): IntegrationConfig {
  if (c.provider === "broadlink" && !Array.isArray(c.hosts)) {
    const host = typeof c.host === "string" ? c.host : "";
    const commands = Array.isArray(c.commands) ? c.commands as { name: string; code: string }[] : [];
    return { provider: "broadlink", method: "local", hosts: host ? [host] : [], commands: commands.map(x => ({ host, name: x.name, code: x.code })) };
  }
  if (c.provider === "rtsp" && !Array.isArray(c.cameras)) return { provider: "rtsp", method: "local", cameras: [] };
  if (c.provider === "esphome" && !Array.isArray(c.devices)) return { provider: "esphome", method: "local", devices: [] };
  // Unreadable settings (above): no speakers, rather than a page that can't open
  if (c.provider === "homepod" && !Array.isArray(c.hosts)) return { ...c, discover: false, hosts: [] } as unknown as IntegrationConfig;
  // Saved by older versions: sign-ins of another player (before v0.1.182), this server's typed address (before v0.1.185)
  if (c.provider === "homepod") { delete c.spotify; delete c.address; }
  // v0.1.187 linked a Claude organization through an app, v0.1.188 kept the sign-in outside the database: sign in again. ChatGPT was signed
  // in another way before v0.1.190
  if ((c.provider === "anthropic" || c.provider === "openai") && (c.clientId || c.signedIn || "accessToken" in c)) return { provider: c.provider, method: "oauth" };
  return c as IntegrationConfig;
}

function sealConfig(config: IntegrationConfig): string {
  const stored: Record<string, unknown> = { ...config };
  delete stored.provider;                    // kept in its own column
  return encrypt(JSON.stringify(stored));
}

export async function listIntegrations(): Promise<Integration[]> {
  const [rows, links] = await Promise.all([
    db.select().from(integrations).orderBy(desc(integrations.createdAt)).limit(SECURITY_CONVENTIONS.maxQueryLimit),
    linkCounts(),
  ]);
  return withNumbers(rows).map(r => ({ ...fromRow(r), link: links.get(r.id) })).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getIntegration(id: number): Promise<Integration | null> {
  const [[row], links, number] = await Promise.all([db.select().from(integrations).where(eq(integrations.id, id)).limit(1), linkCounts(), numberOf(integrations, id)]);
  return row ? { ...fromRow({ ...row, number }), link: links.get(row.id) } : null;
}

export async function createIntegration(name: string, config: IntegrationConfig): Promise<number> {
  const [{ id }] = await db.insert(integrations).values({ provider: config.provider, name, config: sealConfig(config) }).$returningId();
  return id;
}

export async function updateIntegration(id: number, changes: { name?: string; config?: IntegrationConfig }) {
  await db.update(integrations).set({
    ...(changes.name !== undefined ? { name: changes.name } : {}),
    ...(changes.config ? { config: sealConfig(changes.config) } : {}),
  }).where(eq(integrations.id, id));
}

export async function setIntegrationStatus(id: number, status: IntegrationStatus, message: string | null, checked = true) {
  await db.update(integrations).set({ status, statusMessage: message?.slice(0, 500) ?? null, ...(checked ? { checkedAt: new Date() } : {}) }).where(eq(integrations.id, id));
}

// YouTube Music was removed in v0.1.170: its integrations go at startup, with the saved sign-in
export async function dropYouTubeMusic() {
  const rows = await db.select({ id: integrations.id }).from(integrations).where(eq(integrations.provider, "ytmusic"));
  for (const { id } of rows) await deleteIntegration(id);
}

export async function deleteIntegration(id: number) {
  const gone = await getIntegration(id);
  if (gone?.config.provider === "matter") await (await import("./matter")).forgetMatter(id);   // before its keys go
  if (gone?.config.provider === "mqtt") (await import("./mqtt")).forgetMqtt(id);
  if (gone?.config.provider === "unifi") (await import("./unifi")).forgetUnifi(id);
  if (gone?.config.provider === "rtsp") (await import("./rtsp")).forgetRtsp(id);
  if (gone?.config.provider === "esphome") (await import("./esphome")).forgetEsphome(id);
  await db.delete(integrations).where(eq(integrations.id, id));
  await forgetIntegration(id);
  await forgetLinks(id);
  await forgetIntegrationAreas([id]);
  forgetHomePods(id, true);
  await forgetHomePodStore(id);
  if (gone?.config.provider === "spotify" && gone.config.soloistKey) await restartHomepodSpotify();   // its key went with it
}

// Where to sign in when the integration has no sign-in yet (Shelly account, Spotify); null: it is ready
export function signInPath(id: number, c: IntegrationConfig): string | null {
  if (c.provider === "shelly" && c.method === "oauth" && !c.accessToken) return `/api/management/shelly/start?id=${id}`;
  if (c.provider === "spotify" && !c.accessToken) return `/api/management/spotify/start?id=${id}`;
  return null;
}

// When a Spotify sign-in ends; one from before v0.1.184 counts from when the integration was added, at the latest
export function spotifySignInEnds(i: Integration): string | null {
  const c = i.config;
  if (c.provider !== "spotify" || !c.accessToken) return null;
  return new Date((c.signedInAt ?? (i.createdAt ?? new Date()).getTime()) + 180 * 86_400_000).toISOString();
}

// What a page may see: never a token, key or password
export function summarize(i: Integration): IntegrationSummary {
  const c = i.config;
  return {
    id: i.id,
    number: i.number,
    provider: c.provider as ProviderKey,
    name: i.name,
    method: c.method,
    status: i.status,
    statusMessage: i.statusMessage,
    checkedAt: i.checkedAt ? i.checkedAt.toISOString() : null,
    ...(c.provider === "reolink" || c.provider === "frigate" || (c.provider === "shelly" && c.method === "key") ? { address: c.host } : {}),
    ...(c.provider === "broadlink" ? { address: c.hosts.length === 1 ? c.hosts[0] : `${c.hosts.length} addresses`, hosts: c.hosts } : {}),
    ...(c.provider === "tuya" ? { account: c.accessId, region: c.region } : {}),
    ...(c.provider === "reolink" || c.provider === "frigate" ? { account: c.username, https: c.https } : {}),
    ...(c.provider === "mqtt" ? { address: c.host, account: c.username, tls: c.tls, prefix: c.prefix } : {}),
    ...(c.provider === "unifi" ? { address: c.host, account: c.username, site: c.site } : {}),
    ...(c.provider === "roborock" ? { account: c.email } : {}),
    ...(c.provider === "spotify" ? { clientId: c.clientId, soloist: !!c.soloistKey, signInEnds: spotifySignInEnds(i) ?? undefined, reminderEmail: c.reminderEmail ?? "", reminderDays: c.reminderDays ?? 14, ...(c.account ? { account: c.account } : {}) } : {}),
    ...(c.provider === "homepod" ? { address: c.hosts.length ? `${c.discover ? "Network and " : ""}${c.hosts.length === 1 ? c.hosts[0] : `${c.hosts.length} addresses`}` : c.discover ? "Found on the network" : "No address", hosts: c.hosts, discover: c.discover } : {}),
    ...(c.provider === "anthropic" || c.provider === "openai" ? { account: c.account, signedIn: !!(c.signIn || c.backup), model: c.model, effort: c.effort, ...(c.signIn && c.signInEnds ? { signInEnds: new Date(c.signInEnds).toISOString() } : {}), ...(c.backup ? { backup: { ends: new Date(c.backup.ends).toISOString(), used: !c.signIn } } : {}) } : {}),
    ...(c.provider === "elevenlabs" ? { voice: c.voice, language: c.language ?? "", answers: c.answers ?? "" } : {}),
    ...(i.link && i.link.total ? { link: i.link } : {}),
  };
}
