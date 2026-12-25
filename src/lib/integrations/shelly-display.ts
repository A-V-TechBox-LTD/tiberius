import { shared } from "@/lib/shared";
import type { ShellyLink } from "./links";
import type { DeviceControl } from "./types";
import { fetchAgain } from "./again";

// Shelly Wall Displays (XL, X2i, X1i, X2…): what they have besides a relay and sensors, only on their own API. Their
// screen as a picture (GET /screenshot), a touch on it (Ui.Tap, Ui.Swipe, in that picture's own pixels), the screen on
// and off, brightness, lock, screen saver and sound. None of it is in Shelly's API documentation: a display is asked
// what it can do (Shelly.ListMethods), and only that is offered.

export const isDisplay = (code?: string) => !!code?.startsWith("SAWD-");

interface Ui {
  lock_type?: string;
  screen_saver?: { enable?: boolean };
  brightness?: { auto?: boolean; level?: number; min_level?: number };
}
type Option = { value: string; label: string };
interface Known { methods: Set<string>; ui: Ui; locks: string[]; radios: Option[]; ringtones: Option[]; relay: string; at: number; button: string; swipe: number }
const displays = shared("shelly displays", () => new Map<string, Known>());
// Set while a display is connected (watchShelly): its settings aren't part of its status, so a change is told from here
export const showDisplay = shared("shelly displays shown", () => new Map<string, () => void>());
export const displayOf = (id: string) => displays.get(id);

class Refused extends Error {}   // the display answered, and said no

async function call<T>(ip: string, method: string, params: Record<string, unknown> = {}, wait = 4000): Promise<T> {
  const res = await fetchAgain(`http://${ip}/rpc`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: 1, src: "tiberius", method, params }),
    cache: "no-store",
  }, { wait });
  const json = await res.json().catch(() => null) as { result?: T; error?: { code?: number; message?: string } } | null;
  if (json?.error) throw new Refused(`The display refused: ${json.error.message ?? `error ${json.error.code}`}`);
  if (!res.ok || !json) throw new Refused(`The display answered HTTP ${res.status}`);
  return (json.result ?? null) as T;
}

// Its screen's settings are read each time; what it can do, its radio stations and its ringtones every 10 minutes
const LISTS_AGE = 10 * 60_000;
export async function readDisplay(d: ShellyLink) {
  const ip = d.ip!, was = displays.get(d.id);
  if (was && Date.now() - was.at < LISTS_AGE) {
    was.ui = await call<Ui>(ip, "Ui.GetConfig", {}, 2500).catch(() => null) ?? was.ui;
    return;
  }
  const listed = await call<{ methods?: string[] }>(ip, "Shelly.ListMethods", {}, 2500).catch(() => null);
  if (!listed?.methods) return;
  const methods = new Set(listed.methods);
  const ask = <T>(method: string, params?: Record<string, unknown>) => methods.has(method) ? call<T>(ip, method, params, 2500).catch(() => null) : null;
  const [ui, can, radios, media, relay] = await Promise.all([
    ask<Ui>("Ui.GetConfig"),
    ask<{ lock_types?: unknown }>("Ui.ListAvailable"),
    ask<{ list?: { id?: number; name?: string }[] }>("Media.Radio.ListFavourites"),
    ask<{ list?: { id?: number; title?: string; filename?: string; type?: string }[] }>("Media.List", { type: "ringtone" }),
    ask<{ name?: string | null }>("Switch.GetConfig", { id: 0 }),
  ]);
  const options = (list: { id?: number; name?: string }[] | undefined): Option[] =>
    Array.isArray(list) ? list.filter(x => typeof x.id === "number").slice(0, 100).map(x => ({ value: String(x.id), label: String(x.name || x.id).slice(0, 80) })) : [];
  displays.set(d.id, {
    methods, ui: ui ?? was?.ui ?? {}, at: Date.now(), button: was?.button ?? "Not pressed", swipe: was?.swipe ?? 0,
    locks: Array.isArray(can?.lock_types) ? can.lock_types.filter((x): x is string => typeof x === "string") : [],
    relay: relay?.name || was?.relay || "Relay",
    radios: options(Array.isArray(radios?.list) ? radios.list : undefined),
    ringtones: options(Array.isArray(media?.list) ? media.list.filter(x => !x.type || /ringtone/i.test(x.type)).map(x => ({ id: x.id, name: x.title || x.filename })) : undefined),
  });
}

const LOCKS: Record<string, string> = { none: "Not locked", home: "Home screen locked", sett: "Settings locked", full: "Fully locked" };

// status: what Shelly.GetStatus said (the sound's volume is there, 0 to 10)
export function displayControls(id: string, status: Record<string, unknown>): DeviceControl[] {
  const k = displays.get(id);
  if (!k) return [];
  const { ui, methods } = k, can = (m: string) => methods.has(m);
  const c: DeviceControl[] = [];
  const button = (key: string, label: string, method: string) => { if (can(method)) c.push({ type: "button", key, label }); };
  const percent = (key: string, label: string, value: number, min: number, max: number, step = 1) => c.push({ type: "number", key, label, value, min, max, step, unit: "%" });
  const list = (key: string, label: string, options: Option[], method: string) => { if (options.length && can(method)) c.push({ type: "select", key, label, value: "", options }); };
  button("ui:on", "Turn screen on", "Ui.Screen.Set");
  button("ui:off", "Turn screen off", "Ui.Screen.Set");
  if (can("Ui.SetConfig")) {
    const b = ui.brightness ?? {};
    if (typeof b.auto === "boolean") c.push({ type: "switch", key: "ui:auto", label: "Auto brightness", on: b.auto });
    if (typeof ui.screen_saver?.enable === "boolean") c.push({ type: "switch", key: "ui:saver", label: "Screen saver", on: ui.screen_saver.enable });
    if (typeof ui.lock_type === "string") {
      const values = [...new Set([...(k.locks.length ? k.locks : ["none", "sett", "full"]), ui.lock_type])];
      c.push({ type: "select", key: "ui:lock", label: "Screen lock", value: ui.lock_type, options: values.map(value => ({ value, label: LOCKS[value] ?? value })) });
    }
    if (typeof b.level === "number") percent("ui:level", "Brightness", b.level, 0, 100);
    if (b.auto && typeof b.min_level === "number") percent("ui:min_level", "Lowest auto brightness", b.min_level, 1, 50);
  }
  const volume = (status.media as { playback?: { volume?: unknown } } | undefined)?.playback?.volume;
  if (typeof volume === "number" && can("Media.SetVolume")) percent("sound:volume", "Volume", volume * 10, 0, 100, 10);
  list("sound:radio", "Radio station", k.radios, "Media.Radio.PlayFavourite");
  list("sound:ringtone", "Ringtone", k.ringtones, "Media.MediaPlayer.PlayRingtone");
  button("sound:play", "Play / pause", "Media.MediaPlayer.PlayOrPause");
  button("sound:previous", "Previous", "Media.MediaPlayer.Previous");
  button("sound:next", "Next", "Media.MediaPlayer.Next");
  button("sound:end", "Stop", "Media.MediaPlayer.Stop");
  button("sys:app", "Restart app", "Sys.RestartApplication");
  return c;
}

export const DISPLAY_KEY = /^(ui:(on|off|auto|saver|lock|level|min_level)|sound:(volume|radio|ringtone|play|previous|next|end)|sys:app)$/;

const PLAYER: Record<string, string> = { play: "PlayOrPause", previous: "Previous", next: "Next", end: "Stop" };

// What a control sends. The volume goes nowhere but from its own slider (or a flow): nothing else here sets it
export async function displayAction(d: ShellyLink, key: string, value: unknown) {
  const ip = d.ip!, k = displays.get(d.id), name = key.split(":")[1];
  const number = (min: number, max: number) => {
    if (typeof value !== "number" || value < min || value > max) throw new Error("Unsupported action");
    return Math.round(value);
  };
  const set = async (config: Ui) => {
    await call(ip, "Ui.SetConfig", { config });
    if (k) k.ui = { ...k.ui, ...config, ...(config.brightness ? { brightness: { ...k.ui.brightness, ...config.brightness } } : {}), ...(config.screen_saver ? { screen_saver: { ...k.ui.screen_saver, ...config.screen_saver } } : {}) };
    showDisplay.get(d.id)?.();
  };
  switch (key) {
    case "ui:on": case "ui:off": await call(ip, "Ui.Screen.Set", { on: key === "ui:on" }); return;
    case "ui:auto": case "ui:saver":
      if (typeof value !== "boolean") throw new Error("Unsupported action");
      return set(key === "ui:auto" ? { brightness: { auto: value } } : { screen_saver: { enable: value } });
    case "ui:lock":
      if (typeof value !== "string" || !/^[a-z_]{1,20}$/i.test(value)) throw new Error("Unsupported action");
      return set({ lock_type: value });
    // A brightness chosen by hand is kept only while the display doesn't choose its own
    case "ui:level": return set({ brightness: { level: number(0, 100), ...(k?.ui.brightness?.auto ? { auto: false } : {}) } });
    case "ui:min_level": return set({ brightness: { min_level: number(1, 50) } });
    case "sound:volume": await call(ip, "Media.SetVolume", { volume: Math.round(number(0, 100) / 10) }); return;
    case "sound:radio": case "sound:ringtone":
      if (typeof value !== "string" || !/^\d{1,9}$/.test(value)) throw new Error("Unsupported action");
      await call(ip, key === "sound:radio" ? "Media.Radio.PlayFavourite" : "Media.MediaPlayer.PlayRingtone", { id: Number(value) });
      return;
    case "sys:app": await call(ip, "Sys.RestartApplication"); return;
    default: await call(ip, `Media.MediaPlayer.${PLAYER[name]}`);
  }
}

export interface Touch { x: number; y: number; toX?: number; toY?: number }

// A swipe's names differ by firmware and aren't documented: both kinds at once, then each alone if the display refuses
// that. A refused swipe did nothing, so trying again never swipes twice; the way that worked is used from then on
const SWIPES: ((t: Required<Touch>) => Record<string, number>)[] = [
  t => ({ x_start: t.x, y_start: t.y, x_end: t.toX, y_end: t.toY, fromX: t.x, fromY: t.y, toX: t.toX, toY: t.toY }),
  t => ({ x_start: t.x, y_start: t.y, x_end: t.toX, y_end: t.toY }),
  t => ({ fromX: t.x, fromY: t.y, toX: t.toX, toY: t.toY }),
];
export async function touchDisplay(d: ShellyLink, t: Touch) {
  if (t.toX === undefined || t.toY === undefined) { await call(d.ip!, "Ui.Tap", { x: t.x, y: t.y }); return; }
  const k = displays.get(d.id);
  for (let n = k?.swipe ?? 0; ; n++) {
    try {
      await call(d.ip!, "Ui.Swipe", SWIPES[n](t as Required<Touch>));
      if (k) k.swipe = n;
      return;
    } catch (err) {
      if (!(err instanceof Refused) || n === SWIPES.length - 1) throw err;
    }
  }
}

export interface Picture { data: Buffer; type: string; number?: string }
// A display makes its pictures slowly, and may do nothing else meanwhile: a touch would wait for them. So everyone looking
// gets the same picture; two follow each touch (the screen may still be moving on the first), begun by the touch itself
// when somebody looks; and after those the display is left free for twice as long as a picture takes. A touch doesn't
// wait for a picture begun before it: its own is taken beside that one, two at most.
interface Shot { touches: number; picture: Promise<Picture> }
interface Screen {
  touches: number; busy: Set<Promise<unknown>>;   // touches done, and under way
  shots: Shot[]; last: { picture: Picture; touches: number; at: number; took: number } | null; since: number;   // since: pictures since the last touch
  asked: number; told: number; wake: Set<() => void>;
}
const screens = shared("shelly display screens", () => new Map<string, Screen>());
function screenOf(id: string): Screen {
  let s = screens.get(id);
  if (!s) screens.set(id, s = { touches: 0, busy: new Set(), shots: [], last: null, since: 0, asked: 0, told: 0, wake: new Set() });
  return s;
}
const SETTLE = 250;        // the screen changes a moment after a touch, and more touches may follow (less on a fast display)
const LONGEST = 5000;      // the longest it is left free while somebody looks
const WATCHED = 15_000;    // somebody looks: asked for a picture this lately

// Runs what changes the screen. No picture is begun meanwhile, and those begun from then on are new ones
export async function touching<T>(d: ShellyLink, work: () => Promise<T>): Promise<T> {
  const s = screenOf(d.id), done = work(), over = done.catch(() => {}).then(() => new Promise<void>(r => setTimeout(r, Math.min(SETTLE, (s.last?.took ?? Infinity) / 2))));
  s.busy.add(over);
  void over.then(() => {
    s.busy.delete(over);
    s.touches++;
    s.since = 0;
    if (!s.busy.size && s.shots.length < 2 && Date.now() - s.asked < WATCHED) shoot(d, s).picture.catch(() => {});   // told to whoever asks
    for (const w of [...s.wake]) w();
  });
  return done;
}

function shoot(d: ShellyLink, s: Screen): Shot {
  const began = Date.now(), touches = s.touches;
  const picture = takePicture(d).then(taken => {
    const p = { ...taken, number: `${began}-${touches}` }, took = Date.now() - began;
    if (touches >= (s.last?.touches ?? 0)) s.last = { picture: p, touches, at: Date.now(), took };
    if (touches === s.touches) s.since++;
    // How long the display itself takes, once an hour: the least anyone waits after a touch
    if (Date.now() - s.told > 60 * 60_000) {
      s.told = Date.now();
      console.log(`[wall display] ${d.name}: a picture of its screen took ${took} ms (${Math.round(p.data.length / 1024)} kB, ${p.type.slice(6)})`);
    }
    return p;
  }).finally(() => { s.shots.splice(s.shots.indexOf(shot), 1); });
  const shot: Shot = { touches, picture };
  s.shots.push(shot);
  return shot;
}

// seen: the number of the picture the asker has already; they wait for a newer one
export async function displayPicture(d: ShellyLink, seen = ""): Promise<Picture> {
  const s = screenOf(d.id);
  for (;;) {
    s.asked = Date.now();
    if (s.busy.size) { await Promise.all(s.busy); continue; }
    const l = s.last, free = l?.touches === s.touches ? Math.min(LONGEST, 2 * l.took) - (Date.now() - l.at) : 0;
    if (l && free > 0 && l.picture.number !== seen) return l.picture;
    const going = s.shots.at(-1);
    if (going?.touches === s.touches) return going.picture;
    if (free > 0 && s.since > 1) {
      await new Promise<void>(done => {
        const end = () => { clearTimeout(t); s.wake.delete(end); done(); };
        const t = setTimeout(end, free);
        s.wake.add(end);
      });
      continue;
    }
    if (s.shots.length < 2) return shoot(d, s).picture;
    await s.shots[0].picture.catch(() => {});
  }
}

async function takePicture(d: ShellyLink): Promise<Picture> {
  const res = await fetchAgain(`http://${d.ip}/screenshot`, { cache: "no-store" }, { wait: 8000 });
  const type = res.headers.get("content-type")?.split(";")[0] ?? "";
  if (!res.ok) throw new Error(`The display answered HTTP ${res.status}`);
  const data = Buffer.from(await res.arrayBuffer());
  // Known by its first bytes: the type isn't always named
  const is = data[0] === 0x89 && data[1] === 0x50 ? "image/png" : data[0] === 0xff && data[1] === 0xd8 ? "image/jpeg" : data.toString("latin1", 8, 12) === "WEBP" ? "image/webp" : null;
  if (!is) throw new Error(`The display sent no picture (${type || "no type"}, ${data.length} bytes)`);
  return { data, type: is };
}

const PRESSES: Record<string, string> = { single_push: "pressed", double_push: "pressed twice", triple_push: "pressed three times", long_push: "held" };
const releases = shared("shelly display buttons", () => new Map<string, ReturnType<typeof setTimeout>>());

// A side button of the XL: told as it is pressed, never part of the status, so it is "Not pressed" again 2 s later
export function displayButton(id: string, component: unknown, event: unknown, show: () => void) {
  const n = String(component).match(/^input:([1-9])$/)?.[1], how = PRESSES[String(event)], k = displays.get(id);
  if (!n || !how || !k) return;
  const say = (text: string) => { k.button = text; show(); };
  clearTimeout(releases.get(id));
  if (k.button === `Button ${n} ${how}`) say("Not pressed");   // the same again is a new press
  say(`Button ${n} ${how}`);
  releases.set(id, setTimeout(() => say("Not pressed"), 2000).unref());
}
