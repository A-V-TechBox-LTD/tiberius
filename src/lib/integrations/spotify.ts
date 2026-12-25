import { shared } from "@/lib/shared";
import crypto from "crypto";
import { NextResponse } from "next/server";
import { describeError } from "@/lib/errors";
import { formatDate } from "@/lib/datetime";
import { getDateTimePrefs } from "@/lib/datetime-server";
import type { Playing, SpotifyReceiver } from "@/lib/airplay/spotify";
import { getIntegration, listIntegrations, spotifySignInEnds, updateIntegration, type Integration, type SpotifyConfig } from "./store";
import { homepodSpotify, homepodVolume, onHomepodVolume } from "./homepod";
import type { PushEmit } from "./hub";
import { PLAY_FOUND, applyMedia, mediaControls, mediaReadings, parseMediaKey } from "./media";
import type { Device, MediaKey, MediaState, Song } from "./types";
import { fetchAgain } from "./again";

// Spotify Web API (developer.spotify.com/documentation/web-api), with the owner's own Spotify app:
// - Sign-in: Authorization Code with PKCE (no client secret). The app's Redirect URI must be exactly
//   <Tiberius>/api/management/spotify/callback, and Spotify only takes https://… or a loopback IP
//   (http://127.0.0.1:PORT/…, never "localhost"). Access tokens last an hour; each refresh may return a new refresh
//   token, and the old one stops working, so refreshes for one integration run one at a time.
// - Development mode (since February 2026): the app's owner needs Premium, at most five Spotify users can use it
//   (Dashboard → User Management), and playback control (/me/player/*) works for Premium accounts only.
// - Player: GET /me/player (204: nothing playing) and /me/player/devices (Spotify Connect); commands are PUT/POST on
//   /me/player/{play,pause,next,previous,seek,volume,shuffle,repeat} and PUT /me/player (move to another device).
// - Rate limit: 429 with Retry-After (seconds).

export const SPOTIFY_STATE_COOKIE = "tiberius-spotify-oauth";
const ACCOUNTS = "https://accounts.spotify.com";
const API = "https://api.spotify.com/v1";
const SCOPES = "user-read-playback-state user-modify-playback-state user-read-currently-playing user-read-private";

export const spotifyRedirectUri = (base: string) => `${base}/api/management/spotify/callback`;

// PKCE: a random verifier kept in the sign-in cookie; its SHA-256 goes to Spotify
export function pkcePair() {
  const verifier = crypto.randomBytes(48).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function spotifyAuthorizeUrl(clientId: string, redirectUri: string, state: string, challenge: string) {
  const url = new URL(`${ACCOUNTS}/authorize`);
  url.search = new URLSearchParams({
    client_id: clientId, response_type: "code", redirect_uri: redirectUri, state, scope: SCOPES,
    code_challenge_method: "S256", code_challenge: challenge,
  }).toString();
  return url;
}

type Tokens = Pick<SpotifyConfig, "accessToken" | "refreshToken" | "expires">;

async function tokenRequest(form: Record<string, string>, previousRefresh?: string): Promise<Tokens> {
  // Not again once it may have arrived: a code or refresh token works once
  const res = await fetchAgain(`${ACCOUNTS}/api/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form),
  }, { wait: 15_000 });
  const json = await res.json().catch(() => null) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string } | null;
  if (!res.ok || !json?.access_token) {
    if (json?.error === "invalid_grant" && previousRefresh) throw new Error("The Spotify sign-in has expired. Sign in again.");
    if (previousRefresh) throw new Error(`Spotify can't be reached now (HTTP ${res.status})`);
    const why = json?.error_description || json?.error || `HTTP ${res.status}`;
    throw new Error(/redirect/i.test(why) ? `Spotify refused the sign-in: ${why}. Check the Redirect URI in the Spotify app.` : `Spotify refused the sign-in: ${why}`);
  }
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token ?? previousRefresh ?? "",
    expires: Date.now() + (json.expires_in ?? 3600) * 1000,
  };
}

export function exchangeSpotifyCode(clientId: string, code: string, redirectUri: string, verifier: string) {
  return tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: clientId, code_verifier: verifier });
}

// The account the sign-in is for (its name and plan), saved with the tokens
export async function spotifyAccount(accessToken: string) {
  const res = await fetchAgain(`${API}/me`, { headers: { Authorization: `Bearer ${accessToken}` } }, { wait: 15_000 });
  if (!res.ok) throw new Error(await apiError(res));
  const me = await res.json() as { id: string; display_name?: string | null; email?: string; product?: string };
  return { account: me.display_name || me.id, product: me.product ?? "" };
}

// Shared by the server's bundles (pages' requests and the device hub), or two of them could renew the same sign-in
interface Shared { saving: Map<number, Promise<unknown>>; refreshing: Map<number, Promise<Tokens>>; shown: Map<number, Device> }
const { saving, refreshing, shown } = (globalThis as { __tiberiusSpotify?: Shared }).__tiberiusSpotify ??= { saving: new Map(), refreshing: new Map(), shown: new Map() };

const waits = shared("spotify waits", () => new Map<number, { until: number; why: string }>());

// Saves part of the settings over what is saved now, one at a time: the tokens and the player never undo each other
export function saveSpotify(i: Integration, patch: Partial<SpotifyConfig>): Promise<void> {
  const next = (saving.get(i.id) ?? Promise.resolve()).catch(() => {}).then(async () => {
    const now = (await getIntegration(i.id))?.config;
    if (now?.provider !== "spotify") return;
    i.config = { ...now, ...patch };
    await updateIntegration(i.id, { config: i.config });
  });
  saving.set(i.id, next);
  return next;
}

// One refresh at a time per integration: a second caller waits for the first one's tokens

async function accessToken(i: Integration): Promise<string> {
  const c = i.config as SpotifyConfig & { provider: "spotify" };
  if (!c.accessToken) throw new Error("Not signed in to Spotify yet. Sign in to connect.");
  if (c.expires - Date.now() > 60_000) return c.accessToken;
  let pending = refreshing.get(i.id);
  if (!pending) {
    pending = (async () => {
      // Read again: another request may have renewed them since this one began, and a used refresh token ends the sign-in
      const now = (await getIntegration(i.id))?.config;
      const saved = now?.provider === "spotify" && now.refreshToken ? now : c;
      if (saved.accessToken !== c.accessToken && saved.expires - Date.now() > 60_000) { i.config = { ...saved, provider: "spotify" }; return saved; }
      const fresh = await tokenRequest({ grant_type: "refresh_token", refresh_token: saved.refreshToken, client_id: c.clientId }, saved.refreshToken);
      await saveSpotify(i, fresh);
      return fresh;
    })().finally(() => refreshing.delete(i.id));
    refreshing.set(i.id, pending);
  }
  return (await pending).accessToken;
}

// The player shown now: the one last read, else the saved one
const nameOf = (m: MediaState) => m.sources?.find(s => s.value === m.source)?.label;
const playerName = (i: Integration) => { const m = shown.get(i.id)?.media; return m ? nameOf(m) : (i.config as SpotifyConfig).player?.name; };

const NO_DEVICE = "No Spotify device is active";

// Spotify's error in plain words: what to do about it
async function apiError(res: Response): Promise<string> {
  const json = await res.json().catch(() => null) as { error?: { message?: string; reason?: string } | string } | null;
  const e = typeof json?.error === "object" ? json.error : { message: typeof json?.error === "string" ? json.error : undefined };
  const message = e?.message ?? "";
  if (res.status === 401) return "The Spotify sign-in has expired. Sign in again.";
  if (res.status === 429) {
    const wait = Number(res.headers.get("retry-after"));
    return /quota/i.test(`${message} ${e?.reason ?? ""}`)
      ? "The Spotify app's request quota is used up. Try again later."
      : `Spotify is limiting requests${Number.isFinite(wait) && wait > 0 ? `: try again in ${wait} s` : ". Try again shortly"}.`;
  }
  if (e?.reason === "PREMIUM_REQUIRED" || /premium/i.test(message)) return "Controlling playback needs Spotify Premium.";
  if (res.status === 403 && /regist|developer dashboard|user may not/i.test(message)) {
    return "This Spotify account isn't on the app's user list: add it in the Spotify developer dashboard → your app → User Management.";
  }
  if (e?.reason === "NO_ACTIVE_DEVICE" || (res.status === 404 && /device/i.test(message))) return `${NO_DEVICE}: open Spotify on a phone, computer or speaker, or choose where it plays.`;
  if (e?.reason === "UNKNOWN" && /restriction/i.test(message)) return "Spotify doesn't allow that right now.";
  return message ? `Spotify: ${message}` : `Spotify answered HTTP ${res.status}`;
}

async function call(i: Integration, method: "GET" | "PUT" | "POST", path: string, body?: unknown): Promise<unknown> {
  // Asked to wait: asking again before that only makes it longer
  const rest = waits.get(i.id);
  if (rest && rest.until > Date.now()) throw new Error(rest.why);
  const token = await accessToken(i);
  const res = await fetchAgain(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : method === "GET" ? undefined : "",
  }, { wait: 15_000, repeat: method !== "POST" });
  if (!res.ok) {
    const why = await apiError(res), wait = Number(res.headers.get("retry-after"));
    if (res.status === 429) waits.set(i.id, { until: Date.now() + (wait > 0 ? wait : 30) * 1000, why });
    throw new Error(why);
  }
  // A command that worked answers with nothing, or with a code that isn't JSON: only what was asked for is read
  const text = await res.text();
  if (method !== "GET" || !text) return null;
  try { return JSON.parse(text); } catch { throw new Error("Spotify's answer couldn't be read. Try again shortly"); }
}

interface SpotifyImage { url: string; width?: number | null }
interface ConnectDevice { id: string | null; name: string; type: string; is_active: boolean; is_restricted?: boolean; volume_percent: number | null; supports_volume?: boolean }
interface Playback {
  device?: ConnectDevice;
  shuffle_state?: boolean;
  repeat_state?: "off" | "track" | "context";
  progress_ms?: number | null;
  is_playing?: boolean;
  currently_playing_type?: string;
  context?: { uri?: string } | null;
  item?: {
    uri?: string; name: string; duration_ms: number;
    artists?: { name: string }[]; album?: { name: string; images?: SpotifyImage[] };
    show?: { name: string; publisher?: string; images?: SpotifyImage[] }; images?: SpotifyImage[];
  } | null;
  actions?: { disallows?: Record<string, boolean> };
}

// The middle-sized picture (about 300 pixels): sharp on a card, light to load
const artworkOf = (images?: SpotifyImage[]) => images?.length ? [...images].sort((a, b) => Math.abs((a.width ?? 300) - 300) - Math.abs((b.width ?? 300) - 300))[0].url : undefined;

const REPEAT = { off: "off", context: "all", track: "one" } as const;

type Player = NonNullable<SpotifyConfig["player"]>;
// The saved player among the ones Spotify lists: by its id, or by its name (Spotify may give a device a new id)
const findPlayer = (devices: ConnectDevice[], player?: Player) => player && (devices.find(d => d.id === player.id) ?? devices.find(d => d.id && d.name === player.name));

function mediaOf(p: Playback | null, devices: ConnectDevice[], premium: boolean, player?: Player): MediaState {
  const usable = devices.filter(d => d.id && !d.is_restricted);
  const sources = usable.map(d => ({ value: d.id!, label: d.name }));
  // Nothing active (after a restart, or a long pause): the saved player stays chosen, also while Spotify doesn't list it yet
  const kept = player && { value: findPlayer(usable, player)?.id ?? player.id, label: player.name };
  if (kept && !sources.some(s => s.value === kept.value)) sources.push(kept);
  // The chosen player keeps all its controls while nothing is active: a command wakes it (onPlayer)
  const chosen = findPlayer(usable, player);
  const canVolume = (d?: ConnectDevice) => d?.supports_volume !== false;
  if (!p?.device) {
    const all: MediaKey[] = ["play", "pause", "previous", "next", ...canVolume(chosen) ? ["volume" as const] : [], "shuffle", "repeat", "source"];
    return {
      state: usable.length ? "idle" : "off", source: kept?.value, sources, volume: chosen?.volume_percent ?? undefined,
      supports: !premium || !sources.length ? [] : kept ? all : ["play", "source"],
    };
  }
  const device = p.device.is_active ? p.device : chosen ?? p.device;
  const no = p.actions?.disallows ?? {};
  const item = p.item;
  const supports: MediaKey[] = [];
  if (premium && !device.is_restricted) {
    // Always the same buttons: Spotify's "disallows" come and go with every song and pause, and it answers in words
    supports.push("play", "pause", "previous", "next");
    if (!no.seeking && item) supports.push("seek");
    if (canVolume(device)) supports.push("volume");
    supports.push("shuffle", "repeat");
    if (sources.length) supports.push("source");
  }
  return {
    state: p.is_playing ? "playing" : item ? "paused" : "idle",
    title: item?.name,
    artist: item?.artists?.map(a => a.name).join(", ") || item?.show?.publisher || item?.show?.name,
    album: item?.album?.name ?? item?.show?.name,
    artwork: artworkOf(item?.album?.images ?? item?.images ?? item?.show?.images),
    position: typeof p.progress_ms === "number" ? p.progress_ms / 1000 : undefined,
    duration: item ? item.duration_ms / 1000 : undefined,
    at: Date.now(),
    volume: device.volume_percent ?? undefined,
    shuffle: !!p.shuffle_state,
    repeat: REPEAT[p.repeat_state ?? "off"],
    source: (p.device.is_active ? undefined : kept?.value) ?? p.device.id ?? undefined,
    sources: p.device.id && !sources.some(s => s.value === p.device!.id) ? [...sources, { value: p.device.id, label: p.device.name }] : sources,
    supports,
  };
}

// The account's player: one device, what plays now and on which Spotify Connect device
export async function listSpotifyDevices(i: Integration): Promise<Device[]> {
  const c = i.config as SpotifyConfig;
  const [playback, list] = await Promise.all([
    call(i, "GET", "/me/player?additional_types=episode") as Promise<Playback | null>,
    call(i, "GET", "/me/player/devices") as Promise<{ devices?: ConnectDevice[] } | null>,
  ]);
  const premium = c.product !== "free" && c.product !== "open";
  const output = playback?.device;
  // Moved in Spotify itself: that is the player from now on
  if (output?.id && output.is_active && (output.id !== c.player?.id || output.name !== c.player.name)) await saveSpotify(i, { player: { id: output.id, name: output.name } });
  const media = mediaOf(playback, list?.devices ?? [], premium, (i.config as SpotifyConfig).player);
  const speaker = media.supports.includes("volume") ? homepodVolume(nameOf(media)) : null;
  if (speaker) media.volume = speaker.volume;
  const device: Device = {
    id: "player",
    name: c.account ? `Spotify · ${c.account}` : "Spotify",
    model: "Spotify Connect",
    kind: "media",
    online: true,
    via: "cloud",
    controls: mediaControls(media),
    readings: [
      ...mediaReadings(media),
      ...output ? [{ key: "output", label: "Playing on", value: `${output.name} (${output.type})`, group: "sensor" as const }] : [],
    ],
    details: [
      { label: "Account", value: c.account || "—" },
      { label: "Plan", value: premium ? "Premium" : "Free: playback can be seen but not controlled" },
      { label: "Spotify Connect devices", value: String(list?.devices?.length ?? 0) },
      { label: "Sign in again by", value: formatDate(spotifySignInEnds(i)!, await getDateTimePrefs()) },
    ],
    media,
    speakers: homepodSpotify().filter(s => s.state !== "ready"),
  };
  shown.set(i.id, device);
  return [device];
}

// Playing on one of Tiberius' HomePods, its volume shows here as soon as it changes, wherever that was
export function watchSpotify(i: Integration, emit: PushEmit) {
  const off = onHomepodVolume((name, volume) => {
    const d = shown.get(i.id);
    if (!d?.media || nameOf(d.media) !== name || d.media.volume === volume || !d.media.supports.includes("volume")) return;
    const next = applyMedia(d, "volume", volume);
    shown.set(i.id, next);
    emit.devices([next]);
  });
  return () => { off(); shown.delete(i.id); };
}

// The player a command is for when nothing is active: the chosen one, never another speaker; without a choice, the
// first Spotify lists
async function idlePlayer(i: Integration): Promise<string> {
  const list = await call(i, "GET", "/me/player/devices") as { devices?: ConnectDevice[] } | null;
  const usable = list?.devices?.filter(d => d.id && !d.is_restricted) ?? [], player = (i.config as SpotifyConfig).player;
  const target = player ? findPlayer(usable, player) : usable[0];
  if (!target && player) throw new Error(`${player.name} isn't available in Spotify now. Try again shortly, or choose another player.`);
  if (!target) throw new Error("No Spotify device is available: open Spotify on a phone, computer or speaker first.");
  return target.id!;
}

// A command for the active player; with none active, the chosen player is made active first (`start`: and plays), and
// the command repeated for the moment Spotify needs to do that
async function onPlayer(i: Integration, method: "PUT" | "POST", path: string, params: Record<string, string | number | boolean> = {}, start = false, body?: unknown) {
  const send = (extra: Record<string, string> = {}) =>
    call(i, method, `${path}?${new URLSearchParams(Object.entries({ ...params, ...extra }).map(([k, v]) => [k, String(v)]))}`, body);
  const inactive = (e: unknown) => e instanceof Error && e.message.startsWith(NO_DEVICE);
  try { return await send(); } catch (e) { if (!inactive(e)) throw e; }
  const id = await idlePlayer(i);
  await call(i, "PUT", "/me/player", { device_ids: [id], play: start });
  for (let n = 1; ; n++) {
    await new Promise(r => setTimeout(r, 500));
    try { return await send({ device_id: id }); } catch (e) { if (!inactive(e) || n === 6) throw e; }
  }
}

// ---- Search ----

interface Found { uri: string; name: string; duration_ms?: number; is_playable?: boolean; artists?: { name: string }[]; album?: { uri: string; name: string; images?: SpotifyImage[] }; images?: SpotifyImage[]; owner?: { display_name?: string } }
type Results = Partial<Record<"tracks" | "artists" | "albums" | "playlists", { items?: (Found | null)[] }>>;
const names = (x: Found) => x.artists?.map(a => a.name).join(", ") || undefined;

// Songs first, then the closest artists, albums and playlists (10 of a kind is the most Spotify gives)
export async function searchSpotify(i: Integration, q: string): Promise<Song[]> {
  const r = await call(i, "GET", `/search?${new URLSearchParams({ q, type: "track,artist,album,playlist", limit: "10" })}`) as Results;
  const some = (k: keyof Results, most: number, make: (x: Found) => Omit<Song, "play" | "title" | "artwork">, play = (x: Found) => x.uri) =>
    (r[k]?.items ?? []).filter(x => !!x?.uri && x.is_playable !== false).slice(0, most).map(x => ({ play: play(x!), title: x!.name, artwork: artworkOf(x!.images ?? x!.album?.images), ...make(x!) }));
  return [
    ...some("tracks", 10, x => ({ kind: "song", by: names(x), album: x.album?.name, duration: x.duration_ms && x.duration_ms / 1000 }), x => x.album?.uri ? `${x.uri}|${x.album.uri}` : x.uri),
    ...some("artists", 3, () => ({ kind: "artist" })),
    ...some("albums", 3, x => ({ kind: "album", by: names(x) })),
    ...some("playlists", 3, x => ({ kind: "playlist", by: x.owner?.display_name })),
  ];
}

// A song plays within its album, so music goes on after it
function playFound(i: Integration, value: unknown) {
  const [, uri, kind, , album] = /^(spotify:(track|artist|album|playlist):(\w+))(?:\|(spotify:album:\w+))?$/.exec(String(value)) ?? [];
  if (!uri) throw new Error("Choose something to play");
  return onPlayer(i, "PUT", "/me/player/play", {}, false, kind !== "track" ? { context_uri: uri } : album ? { context_uri: album, offset: { uri } } : { uris: [uri] });
}

// ---- Going on after a restart ----

// On the HomePod `name`, with what it played before. The Web API does it: Spotify's player itself can't start a playlist
// at one of its songs. free: "no" when it isn't wanted any more, "wait" while the speaker is away or plays something else
export async function goOnPlaying(name: string, was: Playing, receiver: SpotifyReceiver, free: () => "yes" | "wait" | "no") {
  const accounts = (await listIntegrations()).filter(x => x.config.provider === "spotify" && x.config.accessToken);
  const i = accounts.find(x => (x.config as SpotifyConfig).soloistKey) ?? accounts[0];
  if (!i) return;
  let problem = "";
  for (const end = Date.now() + 90_000; Date.now() < end; await new Promise(r => setTimeout(r, 4000))) {
    const now = free();
    if (now === "no" || await receiver.plays(0)) return;       // somebody was faster
    if (now === "wait") { problem = "the speaker is busy or away"; continue; }
    try {
      const playback = await call(i, "GET", "/me/player?additional_types=episode") as Playback | null;
      if (playback?.is_playing && playback.device?.is_active && playback.device.name !== name) return;   // it plays elsewhere now
      const list = await call(i, "GET", "/me/player/devices") as { devices?: ConnectDevice[] } | null;
      const id = list?.devices?.find(d => d.id && !d.is_restricted && d.name === name)?.id;
      if (!id) { problem = "Spotify doesn't list it yet"; continue; }
      if (free() !== "yes" || await receiver.plays(0)) continue;
      // Spotify still knows it: as it was, with its queue. Otherwise the same song, from the same playlist
      if (playback?.item?.uri === was.uri && (playback.context?.uri ?? "") === (was.context ?? "")) {
        await call(i, "PUT", "/me/player", { device_ids: [id], play: true });
        if (await receiver.plays(8000, was.uri)) { if (Math.abs(receiver.place - was.position) > 3) receiver.seek(was.position); return; }
        if (receiver.stopped || await receiver.plays(0)) return;
      }
      await startAt(i, id, was);
      if (!await receiver.plays(10_000)) { problem = "Spotify didn't start"; continue; }
      if (receiver.shuffle !== was.shuffle) receiver.setShuffle(was.shuffle);
      if (receiver.repeat !== was.repeat) receiver.setRepeat(was.repeat);
      return;
    } catch (err) { problem = err instanceof Error ? err.message : String(err); }
  }
  throw new Error(problem);
}

async function startAt(i: Integration, id: string, was: Playing) {
  const play = (body: object) => call(i, "PUT", `/me/player/play?device_id=${id}`, { ...body, position_ms: Math.round(was.position * 1000) });
  // Albums and playlists can start at a song. Others (an artist, a radio): the song and those that came next
  if (/^spotify:(album|playlist):/.test(was.context ?? "")) {
    try { return await play({ context_uri: was.context, offset: { uri: was.uri } }); }
    catch { /* a playlist Spotify makes for one person can be refused */ }
  }
  return play({ uris: [was.uri, ...was.next] });
}

// One command; Spotify plays on the active device, or on the saved player when none is active
export async function spotifyAction(i: Integration, deviceId: string, key: string, value: unknown) {
  if (deviceId !== "player") throw new Error("Unknown device");
  if (key === PLAY_FOUND) return playFound(i, value);
  const k = parseMediaKey(key);
  switch (k) {
    case "play": {
      const playback = await call(i, "GET", "/me/player") as Playback | null;
      if (playback?.device?.id && playback.device.is_active) return call(i, "PUT", "/me/player/play", {});
      return call(i, "PUT", "/me/player", { device_ids: [await idlePlayer(i)], play: true });
    }
    case "pause": return call(i, "PUT", "/me/player/pause");
    case "next": return onPlayer(i, "POST", "/me/player/next", {}, true);
    case "previous": return onPlayer(i, "POST", "/me/player/previous", {}, true);
    case "seek":
      if (typeof value !== "number" || value < 0) throw new Error("Choose a position");
      return call(i, "PUT", `/me/player/seek?position_ms=${Math.round(value * 1000)}`);
    case "volume": {
      if (typeof value !== "number" || value < 0 || value > 100) throw new Error("Choose a volume from 0 to 100");
      const speaker = homepodVolume(playerName(i));
      if (speaker) return speaker.set(Math.round(value));
      return onPlayer(i, "PUT", "/me/player/volume", { volume_percent: Math.round(value) });
    }
    case "shuffle":
      if (typeof value !== "boolean") throw new Error("Choose on or off");
      return onPlayer(i, "PUT", "/me/player/shuffle", { state: value });
    case "repeat": {
      const state = value === "all" ? "context" : value === "one" ? "track" : value === "off" ? "off" : null;
      if (!state) throw new Error("Choose off, all or one");
      return onPlayer(i, "PUT", "/me/player/repeat", { state });
    }
    case "source": {
      if (typeof value !== "string" || !value) throw new Error("Choose where it plays");
      const playback = await call(i, "GET", "/me/player") as Playback | null;
      const list = await call(i, "GET", "/me/player/devices") as { devices?: ConnectDevice[] } | null;
      const target = list?.devices?.find(d => d.id === value);
      if (!target) throw new Error("That player isn't available in Spotify now. Try again shortly, or choose another one.");
      await call(i, "PUT", "/me/player", { device_ids: [value], play: !!playback?.is_playing });
      const d = shown.get(i.id);
      if (d) shown.set(i.id, applyMedia(d, "source", value));
      return saveSpotify(i, { player: { id: value, name: target.name } });
    }
    default: throw new Error("Spotify can't do that");
  }
}

// The search's answer to a page (signed in, or a wall screen)
export async function findSongs(i: Integration | null, query: string | null) {
  const q = query?.trim().slice(0, 200);
  if (!i || i.config.provider !== "spotify") return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!q) return NextResponse.json({ results: [] });
  try {
    return NextResponse.json({ results: await searchSpotify(i, q) });
  } catch (err) {
    return NextResponse.json({ error: describeError(err) }, { status: 424 });
  }
}
