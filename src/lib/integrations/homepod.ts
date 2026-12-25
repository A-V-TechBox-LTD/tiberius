import { describeError } from "@/lib/errors";
import { CMD, HomePodRemote, type NowPlaying } from "@/lib/airplay/remote";
import { Player } from "@/lib/airplay/player";
import { PORT, speakerInfo } from "@/lib/airplay/session";
import { SOUNDS } from "@/lib/airplay/sounds";
import { SpotifyReceiver, type SpotifySession, type SpotifyStatus } from "@/lib/airplay/spotify";
import { heldVolume, savedPlaying, saveHeldVolume, savePlaying, saveSpotifySession, soloistKey, spotifySession } from "./homepod-store";
import { knownDevices, type PushEmit } from "./hub";
import { goOnPlaying } from "./spotify";
import { mediaControls, mediaReadings, parseMediaKey } from "./media";
import { type HomePodConfig, type Integration } from "./store";
import { openOn, subnetsToScan } from "./tuya-local";
import type { Device, DeviceControl, MediaKey, MediaState, Reading, Speaker } from "./types";

// Apple HomePods, straight over the local network (AirPlay 2, src/lib/airplay):
// - the remote connection stays open: what plays on the speaker, whoever started it, its volume and its controls;
// - Tiberius' own player opens a second one only while it plays something: sounds and Spotify (each HomePod shows
//   up in the Spotify app once signed in)

const MODELS: Record<string, string> = { "AudioAccessory1,1": "HomePod", "AudioAccessory1,2": "HomePod", "AudioAccessory5,1": "HomePod mini", "AudioAccessorySingle5,1": "HomePod mini", "AudioAccessory6,1": "HomePod (2nd generation)" };
const SCAN_EVERY = 5 * 60_000, JOINED_EVERY = 3_600_000;   // while one is missing; for new ones

interface Found { id: string; name: string; model: string; version?: string; host: string; typed: boolean }
interface Pod { info: Found; remote: HomePodRemote; player: Player; spotify: SpotifyReceiver | null; off: () => void }
interface State { pods: Map<string, Pod>; scannedAt: number; listeners: Set<(id: string) => void>; reading: Promise<void> | null }
interface Shared { states: Map<number, State>; volumes?: Set<(name: string, volume: number) => void> }
const g: Shared = (globalThis as { __tiberiusHomePods?: Shared }).__tiberiusHomePods ??= { states: new Map() };

const fresh = (): State => ({ pods: new Map(), scannedAt: 0, listeners: new Set(), reading: null });

// ---- Finding them ----

async function look(host: string, typed: boolean): Promise<Found | null> {
  const info = await speakerInfo(host).catch(() => null);
  const model = String(info?.model ?? ""), id = String(info?.deviceID ?? "").replace(/[^0-9A-Fa-f]/g, "").toLowerCase();
  if (!model.startsWith("AudioAccessory") || !id) return null;
  return { id, name: String(info!.name ?? "HomePod").slice(0, 100), model: MODELS[model] ?? "HomePod", version: info!.osBuildVersion ? String(info!.osBuildVersion) : undefined, host, typed };
}

async function search(c: HomePodConfig): Promise<Found[]> {
  const known = [...c.hosts, ...knownDevices().flatMap(d => d.ip ? [d.ip] : [])];
  const hosts = subnetsToScan(known).flatMap(net => Array.from({ length: 254 }, (_, n) => `${net}.${n + 1}`)).filter(h => !c.hosts.includes(h));
  return (await Promise.all((await openOn(hosts, PORT)).map(h => look(h, false)))).filter(x => x !== null);
}

// ---- Connections, kept per integration while it exists ----

const changed = (integrationId: number, id: string) => { for (const fn of g.states.get(integrationId)?.listeners ?? []) fn(id); };

function open(integrationId: number, info: Found, held: number | null): Pod {
  const remote = new HomePodRemote(info.host);
  remote.held = held;
  const player = new Player(info.host, { volume: () => remote.level, ready: () => remote.ready() });
  const pod: Pod = { info, remote, player, spotify: null, off: () => {} };
  let volume: number | null = null;
  const on = () => {
    if (remote.volume !== null) {
      pod.spotify?.volumeIs(remote.volume);
      if (remote.volume !== volume) for (const fn of g.volumes ?? []) fn(pod.info.name, remote.volume);
      volume = remote.volume;
    }
    changed(integrationId, info.id);
  };
  remote.on("change", on);
  player.on("change", on);
  // Kept, so a rise while Tiberius was away is put back too; once a drag of the slider is over
  let saving: ReturnType<typeof setTimeout> | undefined;
  const save = () => { saving = undefined; saveHeldVolume(integrationId, info.id, remote.held!).catch(err => console.error(`[homepod] Volume not saved: ${describeError(err)}`)); };
  const onHeld = () => { clearTimeout(saving); saving = setTimeout(save, 500); };
  remote.on("held", onHeld);
  pod.off = () => { remote.off("change", on); remote.off("held", onHeld); player.off("change", on); if (saving) { clearTimeout(saving); save(); } };
  return pod;
}

function close(pod: Pod, keep = true) {
  pod.off();
  pod.remote.stop();
  pod.spotify?.stop(keep).catch(() => {});
  pod.player.stop().catch(() => {});
}

function receive(integrationId: number, pod: Pod, key: string, saved: SpotifySession | null) {
  pod.spotify = new SpotifyReceiver(pod.info.name, key, saved, pod.player, {
    onSession: s => saveSpotifySession(integrationId, pod.info.id, s),
    volume: () => pod.remote.level,
    setVolume: v => { try { pod.remote.setVolume(v); } catch { /* not connected: the slider follows once it is */ } },
    onPlaying: p => savePlaying(integrationId, pod.info.id, p),
    onReady: () => { goOn(integrationId, pod).catch(err => console.error(`[homepod] Spotify doesn't go on by itself on ${pod.info.name}: ${describeError(err)}`)); },
  });
  pod.spotify.on("change", () => changed(integrationId, pod.info.id));
}

// What Spotify played here when Tiberius (or Spotify's player) stopped goes on where it was, unless that is long ago or
// somebody plays something else meanwhile. The volume stays as it is
const TOO_LONG = 15 * 60_000;
async function goOn(integrationId: number, pod: Pod) {
  const receiver = pod.spotify!, was = await savedPlaying(integrationId, pod.info.id);
  if (!was) return;
  try {
    if (Date.now() - was.at < TOO_LONG) await goOnPlaying(pod.info.name, was, receiver, () => pod.spotify !== receiver || receiver.stopped ? "no" : !pod.remote.connected || nowOn(pod).state === "playing" ? "wait" : "yes");
  } finally {
    // Tried once: only what plays from here on counts for the next time
    if (!receiver.stopped && pod.spotify === receiver && !receiver.playing()) await savePlaying(integrationId, pod.info.id, null);
  }
}

async function connect(i: Integration, force: boolean): Promise<State> {
  let s = g.states.get(i.id);
  if (!s) g.states.set(i.id, s = fresh());
  const c = i.config as HomePodConfig, state = s;
  // One read at a time: two would open two connections to the same speaker
  while (state.reading) await state.reading;
  state.reading = (async () => {
    const before = [...state.pods.values()];
    const typed = await Promise.all(c.hosts.map(async h => {
      const p = before.find(x => x.info.host === h && x.remote.connected);
      return p ? { ...p.info, typed: true } : look(h, true);
    }));
    const missing = before.length === 0 || before.some(p => !p.remote.connected);
    let found: Found[] = [];
    if (c.discover && (force || Date.now() - state.scannedAt > (missing ? SCAN_EVERY : JOINED_EVERY))) { found = await search(c); state.scannedAt = Date.now(); }
    const now = new Map<string, Found>();
    // A HomePod that doesn't answer now stays, as offline
    for (const p of before) if (c.hosts.includes(p.info.host) || (c.discover && !p.info.typed)) now.set(p.info.id, p.info);
    for (const f of [...found, ...typed]) if (f) now.set(f.id, f);
    const gone = () => g.states.get(i.id) !== state;      // removed or set up anew meanwhile: nothing more is opened for it
    if (gone()) return;
    for (const [id, p] of state.pods) if (now.get(id)?.host !== p.info.host) { close(p); state.pods.delete(id); }
    for (const [id, info] of now) {
      let p = state.pods.get(id);
      if (!p) {
        // With Spotify set up, every HomePod is one of its speakers
        const held = await heldVolume(i.id, id), key = await soloistKey().catch(() => null), saved = key ? await spotifySession(i.id, id).catch(() => null) : null;
        if (gone()) return;
        state.pods.set(id, p = open(i.id, info, held));
        if (key) receive(i.id, p, key, saved);
      }
      p.info = info;
    }
    await Promise.all([...state.pods.values()].map(p => p.remote.start()));
  })().finally(() => { state.reading = null; });
  await state.reading;
  return state;
}

// deleted: with the integration, so nothing of it is saved any more
export function forgetHomePods(integrationId: number, deleted = false) {
  for (const p of g.states.get(integrationId)?.pods.values() ?? []) close(p, !deleted);
  g.states.delete(integrationId);
}
// Tiberius stops: the speakers are let go, and the Spotify receivers end with it
export function closeHomePods() { for (const id of [...g.states.keys()]) forgetHomePods(id); }

// ---- Devices ----

// Nothing plays while the speaker still names Tiberius' own session: a test sound, a song that just ended
const nowOn = ({ remote, player }: Pod): NowPlaying => {
  const p = remote.playing;
  return !player.active && p.airplay && player.owns(p.since ?? 0) ? { state: "idle", can: new Set() } : p;
};

function mediaOf({ remote, player, spotify }: Pod, p: NowPlaying): MediaState {
  const supports: MediaKey[] = [];
  const base = { ...(remote.volume === null ? {} : { volume: remote.volume }), supports };
  if (player.active) {
    const song = player.playing;
    supports.push("play", "pause", "next", "previous", "seek", "shuffle", "repeat", "volume");
    return {
      state: player.state === "paused" ? "paused" : "playing", title: song?.title, artist: song?.artist, album: song?.album, artwork: song?.artwork, duration: song?.duration,
      position: player.position, ...(player.state === "playing" ? { at: Date.now() } : {}), shuffle: spotify?.shuffle, repeat: spotify?.repeat, ...base,
    };
  }
  if (p.state !== "idle") {
    for (const [k, c] of [["play", CMD.play], ["pause", CMD.pause], ["next", CMD.next], ["previous", CMD.previous], ["seek", CMD.seek], ["shuffle", CMD.shuffle], ["repeat", CMD.repeat]] as const) if (p.can.has(c)) supports.push(k);
  }
  supports.push("volume");
  return {
    state: remote.connected ? p.state : "off",
    ...(p.state === "idle" ? {} : { title: p.title, artist: p.artist, album: p.album, artwork: p.artwork, duration: p.duration, position: p.position, at: p.at, shuffle: p.shuffle, repeat: p.repeat }),
    ...base,
  };
}

function toDevice(pod: Pod): Device {
  const { info, remote, player } = pod;
  const online = remote.connected, now = nowOn(pod), media = mediaOf(pod, now);
  const app = player.active ? "Spotify" : now.state === "idle" ? "None" : now.app ?? "AirPlay";
  const readings: Reading[] = online ? [
    ...mediaReadings(media),
    { key: "app", label: "Source", value: app, track: true },
    ...(player.inStep === null ? [] : [{ key: "clock", label: "Clock", value: player.inStep ? "In step" : "Not followed", group: "diagnostic" as const }]),
    ...(player.error ? [{ key: "problem", label: "Last problem", value: player.error, group: "diagnostic" as const }] : []),
  ] : [];
  const controls: DeviceControl[] = online ? [
    ...mediaControls(media),
    ...SOUNDS.map(s => ({ type: "button" as const, key: `sound:${s.key}`, label: s.label })),
  ] : [];
  return {
    id: info.id, name: info.name, model: info.model, kind: "media", online, ip: info.host, via: "local", controls, readings, media,
    details: [
      { label: "Model", value: info.model },
      { label: "Address", value: info.host },
      ...(info.version ? [{ label: "Software", value: info.version }] : []),
      { label: "Found", value: info.typed ? "Typed address" : "On the network" },
      ...(!online && remote.error ? [{ label: "Connection", value: `Not connected: ${remote.error}` }] : []),
    ],
  };
}

export async function listHomePods(i: Integration, force = false): Promise<Device[]> {
  const state = await connect(i, force);
  if (!state.pods.size) {
    const c = i.config as HomePodConfig;
    throw new Error(c.hosts.length ? "None of the addresses answered as a HomePod" : "No HomePod found on the network. Enter its address in Edit (Home app: hold the HomePod, Accessory Settings, Wi-Fi network; or your router's list)");
  }
  return [...state.pods.values()].map(toDevice).sort((a, b) => a.name.localeCompare(b.name));
}

// The device hub's push source
export function watchHomePods(i: Integration, emit: PushEmit) {
  let s = g.states.get(i.id);
  if (!s) g.states.set(i.id, s = fresh());
  const state = s;
  const covered = () => emit.covers([...state.pods].filter(([, p]) => p.remote.connected).map(([id]) => id));
  const on = (id: string) => {
    const p = state.pods.get(id);
    if (!p) { emit.changed(); return; }
    emit.devices([toDevice(p)]);
    covered();
  };
  state.listeners.add(on);
  covered();
  return () => { state.listeners.delete(on); };
}

// ---- Actions ----

async function podOf(i: Integration, deviceId: string) {
  const pod = (g.states.get(i.id) ?? await connect(i, false)).pods.get(deviceId);
  if (!pod) throw new Error("HomePod not found");
  return pod;
}

export async function homepodAction(i: Integration, deviceId: string, key: string, value: unknown) {
  const pod = await podOf(i, deviceId), { remote, player } = pod;
  if (key.startsWith("sound:")) {
    const s = SOUNDS.find(x => `sound:${x.key}` === key);
    if (!s) throw new Error("Unknown sound");
    return player.sound(s.make());
  }
  const k = parseMediaKey(key), n = typeof value === "number" ? value : Number(value), on = value === true || value === "true";
  if (k === "volume") {
    if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error("Invalid volume");
    remote.setVolume(n);
    return;
  }
  if (k === "seek" && (!Number.isFinite(n) || n < 0)) throw new Error("Invalid position");
  const repeat = value === "all" || value === "one" ? value : "off";
  if (player.active && pod.spotify) {
    switch (k) {
      case "play": case "pause": case "next": case "previous": return player.command(k);
      case "seek": return pod.spotify.seek(n);
      case "shuffle": return pod.spotify.setShuffle(on);
      case "repeat": return pod.spotify.setRepeat(repeat);
    }
  }
  switch (k) {
    case "play": case "pause": case "next": case "previous": return remote.command(CMD[k]);
    case "seek": return remote.command(CMD.seek, { position: n });
    case "shuffle": return remote.command(CMD.shuffle, { shuffle: on });
    case "repeat": return remote.command(CMD.repeat, { repeat });
  }
  throw new Error("Unknown action");
}

// A Spotify player that is one of these HomePods: its volume is the speaker's own, read and set right there, so there is
// never a second one (and Spotify needn't be active). By name: Spotify gives the player an id of its own. null: another
// player, or a HomePod that isn't connected
export function homepodVolume(name: string | undefined): { volume: number; set: (v: number) => void } | null {
  if (!name) return null;
  for (const s of g.states.values()) for (const p of s.pods.values()) {
    if (p.spotify && p.remote.connected && p.remote.volume !== null && p.info.name === name) return { volume: p.remote.volume, set: v => p.remote.setVolume(v) };
  }
  return null;
}
export function onHomepodVolume(fn: (name: string, volume: number) => void) {
  (g.volumes ??= new Set()).add(fn);
  return () => { g.volumes!.delete(fn); };
}

// ---- Spotify on HomePods: set up in the Spotify integration, for all of them; each is chosen once in the Spotify app ----

// The key changed or went: every HomePod goes on with the one there is now, or without Spotify
export async function restartHomepodSpotify() {
  const key = await soloistKey();
  for (const [id, s] of g.states) for (const p of s.pods.values()) {
    await p.spotify?.stop();
    p.spotify = null;
    if (key) receive(id, p, key, await spotifySession(id, p.info.id));
    changed(id, p.info.id);
  }
}

// How far each HomePod is, for the Spotify page
export function homepodSpotify(): Speaker[] {
  const say = (s: SpotifyStatus): Omit<Speaker, "name"> => {
    if (s.state === "ready") return { state: "ready", text: "Ready" };
    if (s.state === "starting") return { state: "wait", text: "Starting" };
    if (s.state === "pair") return s.elsewhere ? { state: "problem", text: "Tiberius isn't on its network" } : { state: "pair", text: "Waiting for the Spotify app" };
    return { state: "problem", text: s.error ?? "" };
  };
  return [...g.states.values()].flatMap(s => [...s.pods.values()].map(p => ({ name: p.info.name, ...(p.spotify ? say(p.spotify.status) : { state: "problem" as const, text: "Needs the Soloist key (Edit)" }) })));
}
