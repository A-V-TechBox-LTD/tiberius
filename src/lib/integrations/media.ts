// Shared by the server and the pages (no Node imports): a media player's controls and readings, made from its
// MediaState the same way for every platform (see MediaState in types.ts for the keys and values)
import type { Device, DeviceControl, MediaKey, MediaState, Reading, Song } from "./types";

// The command that plays something found in Spotify's search; it is no control of the player's own list
export const PLAY_FOUND = "spotify:play";
export const mediaKey = (key: MediaKey) => `media:${key}`;
export const isMediaKey = (key: string) => key.startsWith("media:");
// "media:volume" → "volume"; null for any other control
export function parseMediaKey(key: string): MediaKey | null {
  return isMediaKey(key) ? key.slice(6) as MediaKey : null;
}

export const REPEAT_OPTIONS = [{ value: "off", label: "Off" }, { value: "all", label: "All" }, { value: "one", label: "One" }];
export const MEDIA_LABELS: Record<MediaKey, string> = {
  play: "Play", pause: "Pause", next: "Next track", previous: "Previous track", seek: "Position",
  volume: "Volume", shuffle: "Shuffle", repeat: "Repeat", source: "Plays on",
};

const STATES: Record<MediaState["state"], string> = { playing: "Playing", paused: "Paused", idle: "Idle", off: "Off" };
export const mediaStateText = (m: MediaState) => STATES[m.state];

// What plays, in one line: the same words wherever a player is shown
export const mediaTitle = (m?: MediaState) => m?.title ?? (m?.state === "playing" || m?.state === "paused" ? "No song details" : "Nothing playing");

// The controls a media player lists. Position has no value: it moves all the time, so it isn't history
export function mediaControls(m: MediaState): DeviceControl[] {
  const has = (k: MediaKey) => m.supports.includes(k);
  const c: DeviceControl[] = [];
  for (const k of ["play", "pause", "previous", "next"] as const) if (has(k)) c.push({ type: "button", key: mediaKey(k), label: MEDIA_LABELS[k] });
  if (has("volume")) c.push({ type: "number", key: mediaKey("volume"), label: MEDIA_LABELS.volume, value: m.volume ?? null, min: 0, max: 100, step: 1, unit: "%" });
  if (has("seek") && m.duration) c.push({ type: "number", key: mediaKey("seek"), label: MEDIA_LABELS.seek, value: null, min: 0, max: Math.round(m.duration), step: 1, unit: "s" });
  if (has("shuffle")) c.push({ type: "switch", key: mediaKey("shuffle"), label: MEDIA_LABELS.shuffle, on: !!m.shuffle });
  if (has("repeat")) c.push({ type: "select", key: mediaKey("repeat"), label: MEDIA_LABELS.repeat, value: m.repeat ?? "off", options: REPEAT_OPTIONS });
  if (has("source") && m.sources?.length) c.push({ type: "select", key: mediaKey("source"), label: MEDIA_LABELS.source, value: m.source ?? "", options: m.sources });
  return c;
}

// State is history (Playing, Paused); what is playing is shown but not recorded on every song
export function mediaReadings(m: MediaState): Reading[] {
  const r: Reading[] = [{ key: "media_state", label: "State", value: mediaStateText(m), group: "sensor", track: true }];
  const now = [m.title, m.artist].filter(Boolean).join(" · ");
  if (now) r.push({ key: "media_title", label: "Now playing", value: now, group: "sensor" });
  return r;
}

// Where the song is now: the position read, moved on by the time since while it plays
export function positionNow(m: MediaState, now = Date.now()) {
  if (m.position === undefined) return null;
  const p = m.state === "playing" && m.at ? m.position + (now - m.at) / 1000 : m.position;
  return m.duration ? Math.min(p, m.duration) : p;
}

const withMedia = (d: Device, m: MediaState): Device =>
  ({ ...d, media: m, controls: mediaControls(m), readings: [...mediaReadings(m), ...d.readings.filter(r => !r.key.startsWith("media_"))] });

// What a command changes, as shown before the player answers
function changeOf(m: MediaState, key: MediaKey, value: unknown): Partial<MediaState> {
  if (key === "play" || key === "pause") return { state: key === "play" ? "playing" : "paused", position: positionNow(m) ?? undefined, at: Date.now() };
  if (key === "seek" && typeof value === "number") return { position: value, at: Date.now() };
  if (key === "volume" && typeof value === "number") return { volume: value };
  if (key === "shuffle" && typeof value === "boolean") return { shuffle: value };
  if (key === "repeat" && typeof value === "string") return { repeat: value as MediaState["repeat"] };
  if (key === "source" && typeof value === "string") return { source: value };
  return {};
}

// The player as it will be after a command
export const applyMedia = (d: Device, key: MediaKey, value?: unknown): Device => d.media ? withMedia(d, { ...d.media, ...changeOf(d.media, key, value) }) : d;

// A command from a page: shown at once, sent, and put back if the player refused it: only what this command changed,
// and only while nothing newer replaced it
export async function sendMedia(
  d: Device, key: MediaKey, value: boolean | number | string | undefined, valueLabel: string | undefined,
  run: (d: Device, key: string, label: string, value?: boolean | number | string, valueLabel?: string) => Promise<boolean>,
  update: (f: (d: Device) => Device) => void,
) {
  const before = d.media, change = before ? changeOf(before, key, value) : {};
  const fields = Object.keys(change) as (keyof MediaState)[];
  if (fields.length) update(now => now.media ? withMedia(now, { ...now.media, ...change }) : now);
  const ok = await run(d, mediaKey(key), MEDIA_LABELS[key], value, valueLabel);
  if (!ok && before && fields.length) update(now => now.media && fields.every(f => now.media![f] === change[f])
    ? withMedia(now, { ...now.media, ...Object.fromEntries(fields.map(f => [f, before[f]])) }) : now);
  return ok;
}

// Something chosen from a search, shown before the player answers
export const startSong = (d: Device, s: Song): Device => d.media ? withMedia(d, { ...d.media, state: "playing", title: s.title, artist: s.by, album: s.album, artwork: s.artwork, duration: s.duration, position: 0, at: Date.now() }) : d;

// After these the player plays something else (or elsewhere): worth reading again a moment later
export const changesTrack = (key: MediaKey) => key === "next" || key === "previous" || key === "source" || key === "play";
