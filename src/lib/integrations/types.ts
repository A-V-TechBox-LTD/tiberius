// Shared by the server and the pages (no Node imports here): the platforms Tiberius connects to, how each one signs
// in, and the device shape every provider returns.

export type ProviderKey = "shelly" | "tuya" | "reolink" | "frigate" | "rtsp" | "roborock" | "broadlink" | "esphome" | "matter" | "mqtt" | "unifi" | "spotify" | "homepod" | "weather" | "elevenlabs" | AiProvider;
// AI services: a sign-in and a model, no devices (ai.ts)
export type AiProvider = "anthropic" | "openai";
export const isAi = (p: ProviderKey): p is AiProvider => p === "anthropic" || p === "openai";
// No devices to list, poll or keep: an AI, or its ears and voice
export type Deviceless = AiProvider | "elevenlabs";
export const isDeviceless = (p: ProviderKey): p is Deviceless => isAi(p) || p === "elevenlabs";
export interface AiModel { value: string; label: string; efforts?: string[] }   // efforts: how much it may think, of EFFORTS
export const EFFORTS: Record<string, string> = { minimal: "Minimal", low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Maximum" };
export interface AiChoice { id: number; provider: AiProvider; name: string; model: string; chosen: boolean }   // one that can be used now; chosen: picked to answer the chat
export type IntegrationStatus = "pending" | "connected" | "error";

// The filters of the Add Integration window
export const PROVIDER_GROUPS = ["Devices", "Cameras", "Network", "Music", "Weather", "AI"] as const;

export interface ProviderInfo {
  key: ProviderKey;
  label: string;
  description: string;
  group: typeof PROVIDER_GROUPS[number];
  short: string;       // on its tile in the Add Integration window: a few words, one line
  // How it connects: OAuth (sign in on the platform), an API key from the platform, or the device on the local network
  methods: { key: string; label: string }[];
}

export const PROVIDERS: ProviderInfo[] = [
  {
    key: "shelly",
    label: "Shelly",
    description: "Relays, plugs, dimmers and covers in a Shelly Cloud account.",
    group: "Devices",
    short: "Relays, plugs, blinds",
    methods: [
      { key: "oauth", label: "Sign in with Shelly" },
      { key: "key", label: "Cloud key" },
    ],
  },
  {
    key: "tuya",
    label: "Tuya",
    description: "Smart Life and Tuya Smart devices, through a Tuya cloud project.",
    group: "Devices",
    short: "Smart Life devices",
    methods: [
      { key: "api", label: "Cloud project" },
    ],
  },
  {
    key: "broadlink",
    label: "Broadlink",
    description: "Broadlink smart plugs, BG Electrical outlets and IR remotes (RM), on the local network.",
    group: "Devices",
    short: "Outlets, remotes",
    methods: [
      { key: "local", label: "Device address" },
    ],
  },
  {
    key: "roborock",
    label: "Roborock",
    description: "Roborock vacuums: cleaning, suction, mop, consumables; on the local network where they answer.",
    group: "Devices",
    short: "Vacuums",
    methods: [
      { key: "code", label: "Roborock account" },
    ],
  },
  {
    key: "esphome",
    label: "ESPHome",
    description: "Devices with ESPHome on the local network, each by its address. A speaker with a microphone is also a voice for Tiberius.",
    group: "Devices",
    short: "Speakers, own devices",
    methods: [
      { key: "local", label: "Device address" },
    ],
  },
  {
    key: "matter",
    label: "Matter",
    description: "Matter devices of any maker, on Wi-Fi, a cable or Thread. Each is added with its pairing code and can stay in Apple Home too.",
    group: "Devices",
    short: "Any maker, Thread too",
    methods: [
      { key: "code", label: "Pairing codes" },
    ],
  },
  {
    key: "mqtt",
    label: "MQTT",
    description: "Everything that announces itself on your MQTT broker: Zigbee2MQTT, ESPHome and more. Flows can wait for messages and send them.",
    group: "Devices",
    short: "Your MQTT broker",
    methods: [
      { key: "broker", label: "MQTT broker" },
    ],
  },
  {
    key: "reolink",
    label: "Reolink",
    description: "Reolink cameras and NVRs: live video, lights, alerts, pan and tilt.",
    group: "Cameras",
    short: "Cameras, recorders",
    methods: [
      { key: "local", label: "Camera or NVR" },
    ],
  },
  {
    key: "frigate",
    label: "Frigate",
    description: "Frigate NVR cameras: live video, what each camera is tracking, detection and recording on or off.",
    group: "Cameras",
    short: "Camera server",
    methods: [
      { key: "local", label: "Frigate server" },
    ],
  },
  {
    key: "rtsp",
    label: "Camera",
    description: "Any camera with an RTSP address: its live video straight from the camera, without a camera server.",
    group: "Cameras",
    short: "Any maker, by address",
    methods: [
      { key: "local", label: "Stream address" },
    ],
  },
  {
    key: "unifi",
    label: "UniFi",
    description: "A UniFi console: its internet, access points, switches and their PoE ports, Wi-Fi networks, and every phone, computer and TV on the network.",
    group: "Network",
    short: "Wi-Fi, switches",
    methods: [
      { key: "local", label: "UniFi console" },
    ],
  },
  {
    key: "spotify",
    label: "Spotify",
    description: "What plays on your Spotify account and where: play, pause, skip, volume, shuffle and repeat, on any Spotify Connect device.",
    group: "Music",
    short: "Music, everywhere",
    methods: [
      { key: "oauth", label: "Your Spotify app" },
    ],
  },
  {
    key: "homepod",
    label: "Apple HomePod",
    description: "HomePods on the local network: what plays, all its controls, sounds, and Spotify through the Spotify app.",
    group: "Music",
    short: "Speakers",
    methods: [
      { key: "local", label: "On the network" },
    ],
  },
  {
    key: "weather",
    label: "Weather",
    description: "The weather, rain, sunrise and sunset at your Home zone, from Open-Meteo. No account needed.",
    group: "Weather",
    short: "Forecast, rain, sun",
    methods: [
      { key: "home", label: "At Home" },
    ],
  },
  {
    key: "anthropic",
    label: "Anthropic",
    description: "Claude, with the usage included in your Claude plan. Builds flows, scenes, dashboards and floorplans by asking.",
    group: "AI",
    short: "Claude",
    methods: [
      { key: "oauth", label: "Claude plan" },
    ],
  },
  {
    key: "openai",
    label: "OpenAI",
    description: "ChatGPT, with the usage included in your ChatGPT plan. Builds flows, scenes, dashboards and floorplans by asking.",
    group: "AI",
    short: "ChatGPT",
    methods: [
      { key: "oauth", label: "ChatGPT plan" },
    ],
  },
  {
    key: "elevenlabs",
    label: "ElevenLabs",
    description: "A microphone button in Tiberius: say what you want and hear the answer. Claude or ChatGPT does the thinking.",
    group: "AI",
    short: "Talk to Tiberius",
    methods: [
      { key: "key", label: "API key" },
    ],
  },
];

// "http://10.0.0.5:443/" → "10.0.0.5:443": the stored form of an address typed by hand
export function normalizeHost(host: string) {
  return host.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
}

// Its devices are added one by one on its page, so its page is always the integration's, also with just one
export const addsDevices = (p: ProviderKey) => p === "matter" || p === "rtsp" || p === "esphome";

// A camera's stream address as it is typed or pasted, its login apart: "rtsp://alex:pa@ss@192.0.2.20/live". A password
// may have any sign in it, so the login ends at the last @; what follows a # is for other programs (go2rtc)
export function splitStream(text: string): { url: string; username: string; password: string } {
  const [, scheme = "rtsp", rest] = text.trim().match(/^(?:(rtsps?):\/\/)?(.*)$/i)!;
  const at = rest.lastIndexOf("@"), login = at < 0 ? "" : rest.slice(0, at), colon = login.indexOf(":");
  const plain = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
  return {
    url: `${scheme.toLowerCase()}://${rest.slice(at + 1).replace(/#.*$/, "")}`,
    username: plain(colon < 0 ? login : login.slice(0, colon)), password: plain(colon < 0 ? "" : login.slice(colon + 1)),
  };
}

export function providerInfo(key: string): ProviderInfo | undefined {
  return PROVIDERS.find(p => p.key === key);
}

// ElevenLabs: the languages that can be chosen, all heard and spoken; "": found out from what is said
export const SPOKEN = ["en", "ar", "bg", "zh", "hr", "cs", "da", "nl", "fil", "fi", "fr", "de", "el", "hi", "hu", "id", "it", "ja", "ko", "ms", "no", "pl", "pt", "ro", "ru", "sk", "es", "sv", "ta", "tr", "uk", "vi"] as const;
export interface SpeechUsage { used: number; of: number; renews?: string }   // ElevenLabs: credits, and when they start again
// What its page offers. ais: every model that can think, "4:opus"
export interface Speech { voices: { value: string; label: string; sample: boolean }[]; usage: SpeechUsage | null; ais: { value: string; label: string }[] }

// Tuya data centres: the one the app account was created in
export const TUYA_REGIONS = [
  { key: "eu", label: "Central Europe", host: "openapi.tuyaeu.com" },
  { key: "eu-w", label: "Western Europe", host: "openapi-weaz.tuyaeu.com" },
  { key: "us", label: "Western America", host: "openapi.tuyaus.com" },
  { key: "us-e", label: "Eastern America", host: "openapi-ueaz.tuyaus.com" },
  { key: "in", label: "India", host: "openapi.tuyain.com" },
  { key: "sg", label: "Singapore", host: "openapi-sg.iotbing.com" },
  { key: "cn", label: "China", host: "openapi.tuyacn.com" },
] as const;

// Power in W below 1 kW, kW above; energy in kWh
const round = (v: number, digits: number) => String(Math.round(v * 10 ** digits) / 10 ** digits);
export function formatPower(w: number) { return Math.abs(w) >= 1000 ? `${round(w / 1000, 2)} kW` : `${round(w, 1)} W`; }
export function formatEnergy(wh: number) { return `${round(wh / 1000, wh >= 100_000 ? 0 : 2)} kWh`; }

// What a device can be told to do: turn something on or off, press a button, pick one of a set of options
export type DeviceControl =
  | { type: "switch"; key: string; label: string; on: boolean }
  | { type: "button"; key: string; label: string }
  | { type: "select"; key: string; label: string; value: string; options: { value: string; label: string }[] }
  | { type: "number"; key: string; label: string; value: number | null; min: number; max: number; step: number; unit?: string; scale?: number };
// number: value, min, max and step are what the device takes; shown ÷ 10^scale (Tuya: 235 with scale 1 is 23.5)

// A value the device reports (power, temperature, Wi-Fi signal…), already in words with its unit.
// group: sensor (what it measures) or diagnostic (about the device itself); track: a state worth a history entry
// when it changes (an input, a door, an update), not a measurement that moves all the time
// quiet: a state that never asks for attention (a blind being open is not a door left open)
export interface Reading { key: string; label: string; value: string; group?: "sensor" | "diagnostic"; track?: boolean; quiet?: boolean }

// A media player (Spotify, a HomePod): what is playing and what it can be told to do. The provider also lists
// mediaControls(media) (src/lib/integrations/media.ts) as the device's controls, so flows, scenes, tiles and wall
// screens reach them like any other. Each control's key is "media:" + a MEDIA_KEYS key, and the provider's action
// function takes it with its value: play, pause, next, previous (none); seek (seconds); volume (0-100); mute and
// shuffle (true/false); repeat ("off" | "all" | "one"); source (the id of one of `sources`)
export const MEDIA_KEYS = ["play", "pause", "next", "previous", "seek", "volume", "shuffle", "repeat", "source"] as const;
export type MediaKey = typeof MEDIA_KEYS[number];
export interface MediaState {
  state: "playing" | "paused" | "idle" | "off";
  title?: string;
  artist?: string;
  album?: string;
  artwork?: string;        // image URL (https; a small data URL from a HomePod)
  position?: number;       // seconds, when it was read (at)
  duration?: number;       // seconds
  at?: number;             // epoch ms of the read: the page moves the position on while playing
  volume?: number;         // 0-100
  shuffle?: boolean;
  repeat?: "off" | "all" | "one";
  source?: string;         // the output it plays on (a Spotify Connect device)
  sources?: { value: string; label: string }[];
  supports: MediaKey[];
}

// What the device said beyond its controls, readings and details, shown on its page only (coverage.ts): more = values
// Tiberius has no name for yet, as they came; missed = what couldn't be read, or isn't used, and why
export interface DeviceReport { more: { label: string; value: string }[]; missed: { what: string; why: string }[] }

// A small device that only talks to another one near it (a gateway, a hub) never answers on the network and is no cloud
// device either. hub: the platform doesn't say by which radio
export const RADIOS = { bluetooth: "Bluetooth", zigbee: "Zigbee", thread: "Thread", hub: "Hub" } as const;
export type Radio = keyof typeof RADIOS;
export type LinkCount = { local: number; total: number; radios?: Partial<Record<Radio, number>> };

// What a device is, for the Type column and filter
export const DEVICE_KINDS = {
  switch: "Switch", plug: "Plug", light: "Light", cover: "Cover", camera: "Camera", remote: "Remote", sensor: "Sensor", vacuum: "Vacuum", media: "Media player", display: "Display", network: "Network", person: "Person", other: "Other",
} as const;
export type DeviceKind = keyof typeof DEVICE_KINDS;

// Hidden characters come along when a key is copied (zero-width spaces): Spotify's player refuses a key with any. What is
// left must be plain letters, digits and signs: the dots shown in place of a hidden key are not
export const cleanKey = (key: string) => key.replace(/[\s\p{C}]/gu, "");
export const SOLOIST_KEY = /^[!-~]{8,4096}$/;

// Something found in Spotify's search. play: what the `spotify:play` command is given
export interface Song { play: string; kind: "song" | "artist" | "album" | "playlist"; title: string; by?: string; album?: string; artwork?: string; duration?: number }

// Spotify: how far a HomePod is as one of its speakers
export interface Speaker { name: string; state: "ready" | "pair" | "wait" | "problem"; text: string }

// The weather at Home. days: from today; date: YYYY-MM-DD at Home; rain: the chance of it (%)
export interface Weather {
  now: { temperature: number; code: number; humidity: number; wind: number; day: boolean };
  days: { date: string; code: number; max: number; min: number; rain: number | null }[];
}

export interface Device {
  id: string;
  name: string;
  model?: string;
  kind: DeviceKind;
  online: boolean;
  ip?: string;
  via?: "local" | "cloud";  // how Tiberius reached it on this read: its own local API, or the platform's cloud
  radio?: Radio;            // it isn't on the network itself: what it speaks to the hub or gateway near it
  power?: number;         // watts, now (devices that meter it)
  energy?: number;        // watt-hours, the device's running total
  controls: DeviceControl[];
  readings: Reading[];
  details: { label: string; value: string }[];   // what the device is: model, id, firmware, address…
  live?: boolean | "mp4"; // camera: the page plays …/live?device={id} (FLV, or fragmented MP4), or shows …/snapshot?device={id} each second
  liveLarge?: boolean;    // camera: …/live?…&large=1 is a sharper video, for the full-window view
  seen?: string;          // network client that isn't connected now: when it last was (ISO instant)
  screen?: boolean;       // wall display (with live): the picture is its screen, touched through …/screen
  learn?: boolean;        // Broadlink remote: can learn IR codes
  media?: MediaState;     // media player: what is playing
  speakers?: Speaker[];   // Spotify: the HomePods that aren't connected to it yet
  map?: boolean;          // vacuum: the page shows …/map?device={id} (the floor plan it built)
  weather?: Weather;      // the Weather integration: now and the next days, for the forecast cards
  person?: { state: string; where: "home" | "zone" | "away" | null };   // on dashboards: someone, "Home · 17:10"; null: not known
  report?: DeviceReport;  // only on the device's own page
}

// What the pages get for one integration (never the config or its secrets)
export interface IntegrationSummary {
  id: number;
  number: number;             // in its pages' addresses (lib/numbers.ts)
  provider: ProviderKey;
  name: string;
  method: string;
  status: IntegrationStatus;
  statusMessage: string | null;
  checkedAt: string | null;   // ISO instant
  address?: string;           // host: the device (Reolink, Broadlink) or the Shelly server for a cloud key
  account?: string;           // Tuya Access ID, Reolink username
  region?: string;            // Tuya data center
  https?: boolean;            // Reolink
  tls?: boolean;              // MQTT
  prefix?: string;            // MQTT: where devices announce themselves
  site?: string;              // UniFi
  hosts?: string[];           // Broadlink: every device's address; HomePod: the speakers' typed addresses
  discover?: boolean;         // HomePod: speakers are also found on the network
  clientId?: string;          // Spotify: the app's Client ID (public in OAuth, not a secret)
  soloist?: boolean;          // Spotify: a Soloist key is saved (Spotify on HomePods)
  signedIn?: boolean;         // Anthropic, OpenAI: the account is signed in
  backup?: { ends: string; used: boolean };   // Anthropic: a backup token is kept, until when, and if it is in use
  model?: string;             // Anthropic, OpenAI: the model in use
  effort?: string;            // Anthropic, OpenAI: how much it thinks; none: as its maker sets it
  voice?: string;             // ElevenLabs: "" answers on the screen only
  language?: string;          // ElevenLabs: one of SPOKEN, or ""
  answers?: string;           // ElevenLabs: who thinks, one of Speech.ais; "": the AI that answers the chats
  signInEnds?: string;        // Spotify, Anthropic: when the sign-in ends (ISO), and the email before that
  reminderEmail?: string;
  reminderDays?: number;
  onlyDevice?: string;        // Integrations list: the id of its device, when it has just one (the card opens it)
  link?: LinkCount;       // how its devices were reached on the last read
}

export interface IntegrationDevices {
  integration: IntegrationSummary;
  devices: Device[];
  error?: string;
  models?: AiModel[];         // Anthropic, OpenAI: what the account can use
  answers?: AiChoice;         // and the AI that answers the chat of Flows, Scenes, Dashboards and Floorplans now
  speech?: Speech;            // ElevenLabs
  searching?: boolean;        // a search of the local network for its devices is running (Tuya)
}

// Spotify's Redirect URI for this Tiberius, and why Spotify would refuse it: it takes https://… or a loopback IP, never
// "localhost" or http with a name
export function spotifyRedirect(origin: string): { uri: string; problem?: string } {
  const uri = `${origin}/api/management/spotify/callback`;
  const url = new URL(origin);
  if (url.protocol === "https:" || url.hostname === "127.0.0.1" || url.hostname === "[::1]") return { uri };
  return {
    uri,
    problem: url.hostname === "localhost"
      ? `Spotify doesn't accept "localhost". Open Tiberius at http://127.0.0.1${url.port ? `:${url.port}` : ""} to add it, or use its HTTPS address.`
      : "Spotify only accepts an HTTPS address (or http://127.0.0.1 on this computer). Open Tiberius through its HTTPS address to add it.",
  };
}
