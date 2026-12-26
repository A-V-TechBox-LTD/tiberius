import { z } from "zod";
import { newShellyKeyConfig } from "./shelly";
import { roborockLogin } from "./roborock";
import { signInAgain } from "./unifi";
import { NO_HOME } from "./weather";
import { getHome } from "@/lib/location/zones";
import { keyOf } from "./esphome-wire";
import type { EsphomeDevice, IntegrationConfig, RtspCamera } from "./store";
import { SOLOIST_KEY, SPOKEN, TUYA_REGIONS, cleanKey, normalizeHost, splitStream } from "./types";

// What the Add and Edit forms send. On edit, an empty secret keeps the saved one.
const name = z.string().trim().min(1).max(100);
const host = z.string().trim().max(255).regex(/^(https?:\/\/)?[A-Za-z0-9.-]+(:\d{1,5})?\/?$/, "Enter an IP address or host name");
const secret = z.string().max(500);

export const integrationInput = z.discriminatedUnion("provider", [
  z.object({ provider: z.literal("shelly"), name, method: z.enum(["oauth", "key"]), host: host.or(z.literal("")).optional(), authKey: secret.optional() }),
  z.object({ provider: z.literal("tuya"), name, region: z.enum(TUYA_REGIONS.map(r => r.key) as [string, ...string[]]), accessId: z.string().trim().min(1).max(100), accessSecret: secret }),
  z.object({ provider: z.literal("reolink"), name, host, https: z.boolean(), username: z.string().trim().min(1).max(100), password: secret }),
  z.object({ provider: z.literal("frigate"), name, host, https: z.boolean(), username: z.string().trim().max(100), password: secret }),
  z.object({ provider: z.enum(["rtsp", "esphome"]), name }),
  // Roborock: the emailed code (with the server that sent it) signs in; on edit, no code keeps the saved sign-in
  z.object({ provider: z.literal("roborock"), name, email: z.string().trim().email().max(200), code: z.string().trim().max(20), baseUrl: z.string().url().max(200).or(z.literal("")) }),
  z.object({ provider: z.literal("broadlink"), name, hosts: z.string().max(10_000) }),
  // Spotify: the Client ID of the owner's Spotify app; the account signs in on Spotify afterwards
  z.object({ provider: z.literal("spotify"), name, clientId: z.string().trim().regex(/^[0-9a-f]{32}$/i, "The Client ID is 32 letters and digits, from the Spotify app's settings"), soloistKey: z.string().transform(cleanKey).refine(k => !k || SOLOIST_KEY.test(k), "That isn't a Soloist key: show it on Spotify's page and copy it again").optional(),
    reminderEmail: z.string().trim().email("Enter a valid email address").max(200).or(z.literal("")).optional(), reminderDays: z.number().int().min(1).max(90).optional() }),
  // HomePod: address = this server's own, for speakers that can't see it from its container
  z.object({ provider: z.literal("homepod"), name, discover: z.boolean(), hosts: z.string().max(10_000) }),
  z.object({ provider: z.literal("matter"), name }),
  z.object({ provider: z.literal("mqtt"), name, host: z.string().trim().max(255).regex(/^((mqtts?|tcp|ssl):\/\/)?[A-Za-z0-9.-]+(:\d{1,5})?\/?$/, "Enter an IP address or host name"), tls: z.boolean(), username: z.string().trim().max(200), password: secret, prefix: z.string().trim().max(100).regex(/^[^+#\s]*$/, "The discovery topic can't have +, # or spaces").optional() }),
  z.object({ provider: z.literal("unifi"), name, host, username: z.string().trim().max(200), password: secret, site: z.string().trim().max(50).regex(/^[A-Za-z0-9_-]*$/, "The site is a short name, such as default").optional() }),
  z.object({ provider: z.literal("weather"), name }),
  z.object({ provider: z.literal("elevenlabs"), name, apiKey: z.string().transform(cleanKey).refine(k => !k || /^[!-~]{16,300}$/.test(k), "That isn't an ElevenLabs API key: copy it again when you create it").optional(), language: z.enum(["", ...SPOKEN]).optional() }),
  // Signed in on their own page afterwards
  z.object({ provider: z.enum(["anthropic", "openai"]), name }),
]);
export type IntegrationInput = z.infer<typeof integrationInput>;

export const cameraInput = z.object({ name, url: z.string().trim().min(1).max(1000), username: z.string().trim().max(200), password: secret });

// A camera from its form, or what is wrong with it. An empty password keeps the saved one while the username is the same;
// either may be empty: some cameras have only a password
export function buildCamera(input: z.infer<typeof cameraInput>, was?: RtspCamera): Omit<RtspCamera, "id"> | string {
  const { url, ...inside } = splitStream(input.url);
  if (!/^rtsps?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?(\/[\x21-\x7e]*)?$/.test(url)) return "Enter the camera's stream address, such as rtsp://192.0.2.20:554/live";
  const username = input.username || inside.username;
  return { name: input.name, url, username, password: input.password || inside.password || (was?.username === username ? was.password : "") };
}

export const esphomeInput = z.object({ name, host: z.string().trim().max(255), key: z.string().transform(cleanKey).pipe(z.string().max(500)).optional() });

// An ESPHome device from its form, or what is wrong with it. key: left out keeps the saved one, "" is none
export function buildEsphome(input: z.infer<typeof esphomeInput>, was?: EsphomeDevice): Omit<EsphomeDevice, "id"> | string {
  const at = normalizeHost(input.host), key = input.key ?? was?.key ?? "";
  if (!/^[A-Za-z0-9.-]+(:\d{1,5})?$/.test(at)) return "Enter the device's IP address or host name";
  if (key && !keyOf(key)) return "The encryption key is 44 letters, digits and signs, and ends with =";
  return { name: input.name, host: at.replace(/:6053$/, ""), key };
}

// A pasted list of addresses: one per line, or separated by commas or spaces; duplicates dropped, order kept
export function parseHosts(text: string): string[] | string {
  const hosts = [...new Set(text.split(/[\s,;]+/).map(h => normalizeHost(h)).filter(Boolean))];
  if (!hosts.length) return "Enter at least one address";
  if (hosts.length > 100) return "At most 100 addresses";
  const bad = hosts.find(h => !/^[A-Za-z0-9.-]{1,253}$/.test(h));
  return bad ? `"${bad}" isn't an IP address or host name (no port)` : hosts;
}

// Whose devices an integration has: with another account (or another way into it), what was learned about them is another's
export const accountOf = (c: IntegrationConfig) =>
  c.provider === "shelly" ? `${c.method}:${c.method === "key" ? c.authKey : ""}:${c.host}` : c.provider === "tuya" ? `${c.region}:${c.accessId}` : c.provider === "roborock" ? c.email : c.provider === "spotify" ? c.clientId
  : c.provider === "reolink" || c.provider === "frigate" || c.provider === "mqtt" ? c.host : c.provider === "unifi" ? `${c.host}/${c.site}` : "";

// Turns the form into the stored config; `prev` is the saved config when editing
export async function buildConfig(input: IntegrationInput, prev?: IntegrationConfig): Promise<IntegrationConfig | string> {
  const same = prev?.provider === input.provider ? prev : undefined;
  switch (input.provider) {
    case "shelly": {
      const p = same?.provider === "shelly" ? same : undefined;
      if (input.method === "oauth") {
        // Switching to OAuth (or keeping it): the token comes from signing in
        return p?.method === "oauth" ? p : { provider: "shelly", method: "oauth", host: "", accessToken: "" };
      }
      const authKey = input.authKey || (p?.method === "key" ? p.authKey : "");
      if (!input.host || !authKey) return "Enter the server and the cloud key";
      return { provider: "shelly", ...newShellyKeyConfig(input.host, authKey) };
    }
    case "tuya": {
      const accessSecret = input.accessSecret || (same?.provider === "tuya" ? same.accessSecret : "");
      if (!accessSecret) return "Enter the Access Secret";
      return { provider: "tuya", method: "api", region: input.region, accessId: input.accessId, accessSecret };
    }
    case "reolink": {
      const password = input.password || (same?.provider === "reolink" ? same.password : "");
      if (!password) return "Enter the password";
      return { provider: "reolink", method: "local", host: normalizeHost(input.host), https: input.https, username: input.username, password };
    }
    case "frigate": {
      // Without a username (port 5000) there is no password either
      if (!input.username && input.password) return "Enter the username too";
      const password = !input.username ? "" : input.password || (same?.provider === "frigate" && same.username ? same.password : "");
      if (input.username && !password) return "Enter the password";
      return { provider: "frigate", method: "local", host: normalizeHost(input.host), https: input.https, username: input.username, password };
    }
    case "rtsp": case "esphome": return same?.provider === input.provider ? same : "Invalid input";   // their devices have their own form (buildCamera, buildEsphome)
    case "roborock": {
      if (!input.code) return same?.provider === "roborock" && same.email === input.email ? same : "Enter the code Roborock emailed";
      if (!/^https:\/\/[a-z0-9-]+\.roborock\.com\/?$/.test(input.baseUrl)) return "Send the code first";
      try { return { provider: "roborock", ...await roborockLogin(input.email, input.code, input.baseUrl) }; }
      catch (err) { return err instanceof Error ? err.message : "The Roborock sign-in failed"; }
    }
    case "spotify": {
      // The same app keeps its sign-in; another app signs in afresh
      const p = same?.provider === "spotify" ? same : undefined, soloistKey = input.soloistKey || p?.soloistKey, soloist = soloistKey ? { soloistKey } : {};
      // Other days: the reminders start over
      const reminder = { reminderEmail: input.reminderEmail || (p?.reminderEmail === undefined ? undefined : input.reminderEmail ?? p.reminderEmail), reminderDays: input.reminderDays ?? p?.reminderDays, reminded: (input.reminderDays ?? p?.reminderDays) === p?.reminderDays ? p?.reminded : undefined };
      if (p?.clientId === input.clientId) return { ...p, ...soloist, ...reminder };
      return { provider: "spotify", method: "oauth", clientId: input.clientId, accessToken: "", refreshToken: "", expires: 0, ...soloist, ...reminder };
    }
    case "homepod": {
      const hosts = input.hosts.trim() ? parseHosts(input.hosts) : [];
      if (typeof hosts === "string") return hosts;
      if (!hosts.length && !input.discover) return "Find HomePods on the network, or enter their addresses";
      const soloistKey = same?.provider === "homepod" ? same.soloistKey : undefined;   // until it moves to Spotify
      return { provider: "homepod", method: "local", discover: input.discover, hosts, ...(soloistKey ? { soloistKey } : {}) };
    }
    case "matter":
      return same?.provider === "matter" ? same : { provider: "matter", method: "code" };
    case "mqtt": {
      if (!input.username && input.password) return "Enter the username too";
      const password = !input.username ? "" : input.password || (same?.provider === "mqtt" && same.username ? same.password : "");
      return { provider: "mqtt", method: "broker", host: normalizeHost(input.host.replace(/^(mqtts?|tcp|ssl):\/\//, "")), tls: input.tls, username: input.username, password, prefix: (input.prefix || "homeassistant").replace(/\/+$/, "") };
    }
    case "unifi": {
      const p = same?.provider === "unifi" ? same : undefined, rest = { host: normalizeHost(input.host), site: input.site || "default" };
      if (!input.username && p?.apiKey) return { provider: "unifi", method: "key", username: "", password: "", apiKey: p.apiKey, ...rest };
      const password = input.password || p?.password || "";
      if (!input.username || !password) return "Enter the username and password";
      const config = { provider: "unifi" as const, method: "local" as const, username: input.username, password, ...rest };
      signInAgain(config);
      return config;
    }
    case "weather":
      return same || await getHome() ? { provider: "weather", method: "home" } : NO_HOME;
    case "elevenlabs": {
      const p = same?.provider === "elevenlabs" ? same : undefined, apiKey = input.apiKey || p?.apiKey;
      if (!apiKey) return "Enter the API key";
      return { ...p, provider: "elevenlabs", method: "key", apiKey, language: input.language ?? p?.language ?? "en" };
    }
    case "anthropic": case "openai":
      return same?.provider === input.provider ? same : { provider: input.provider, method: "oauth" };
    case "broadlink": {
      const hosts = parseHosts(input.hosts);
      if (typeof hosts === "string") return hosts;
      // Learned buttons stay with the addresses that are kept
      const commands = same?.provider === "broadlink" ? same.commands.filter(x => hosts.includes(x.host)) : [];
      return { provider: "broadlink", method: "local", hosts, commands };
    }
  }
}
