import type { IClientOptions, MqttClient } from "mqtt";
import { describeError } from "@/lib/errors";
import { shared } from "@/lib/shared";
import type { PushEmit } from "./hub";
import { deviceIdOf, mqttDevice, topicsOf, type Entity, type Message, type Outgoing } from "./mqtt-entities";
import { expand } from "./mqtt-names";
import type { Integration, MqttConfig } from "./store";
import type { Device } from "./types";

// An MQTT broker (Mosquitto, EMQX, a NAS's own…): one connection each, kept open (mqtt.js opens it again by itself).
// Devices are those that announce themselves by MQTT discovery under the prefix ("homeassistant" is what they all use by
// default; it is only the name of the format). Everything is pushed: nothing is polled. Flows can also wait for a message
// on any topic, and send one.

interface Conn {
  client: MqttClient;
  key: string;                          // the settings it was made with
  connected: boolean;
  error: string | null;
  configs: Map<string, Entity[]>;       // by discovery topic: what it announces
  topics: Map<string, Message>;
  index: { devices: Map<string, Entity[]>; topics: Map<string, Map<string, Entity[]>> } | null;   // worked out from configs
  subscribed: Set<string>;
  told: Map<string, { text: string; at: number }>;   // by topic: what the flows were last told
  sent: Map<string, unknown>;           // "device key": what was last set on something that tells no state
  settled: Promise<void>;               // the first announcements are in
  listeners: Set<PushEmit>;
  pending: Map<string, ReturnType<typeof setTimeout>>;
  tick: ReturnType<typeof setInterval>;
}
const conns = shared("mqtt connections", () => new Map<number, Conn>());

// Messages flows wait for, by integration, and who is told
const wanted = shared("mqtt flow topics", () => new Map<number, Set<string>>());
type Arrived = { integrationId: number; topic: string; payload: string };
const listeners = shared("mqtt flow listeners", () => new Set<(m: Arrived) => void>());

const HOLD = 100;          // messages that come together are one change
const LARGEST = 100_000;   // a message longer than this is a picture or a file, not a state
const keyOf = (c: MqttConfig) => JSON.stringify([c.host, c.tls, c.username, c.password, c.prefix]);

async function open(id: number, c: MqttConfig): Promise<Conn> {
  const { connect } = await import("mqtt");
  const options: IClientOptions = {
    clientId: `tiberius-${id}-${Math.random().toString(16).slice(2, 8)}`, clean: true, keepalive: 30, connectTimeout: 10_000, reconnectPeriod: 5000, resubscribe: false,
    ...(c.username ? { username: c.username, password: c.password } : {}),
    rejectUnauthorized: false,   // a broker at home has its own certificate
  };
  const client = connect(`${c.tls ? "mqtts" : "mqtt"}://${/:\d+$/.test(c.host) ? c.host : `${c.host}:${c.tls ? 8883 : 1883}`}`, options);
  let settle = () => {}, quiet: ReturnType<typeof setTimeout> | undefined;
  const conn: Conn = {
    client, key: keyOf(c), connected: false, error: null, configs: new Map(), topics: new Map(), index: null, subscribed: new Set(), told: new Map(), sent: new Map(),
    settled: new Promise(resolve => { settle = resolve; }), listeners: new Set(), pending: new Map(),
    // Values that end by themselves (a sensor that went quiet) are looked at every half minute
    tick: setInterval(() => { for (const [device, list] of devicesIn(conn)) if (list.some(e => e.config.expire_after || e.config.off_delay)) tell(conn, device); }, 30_000),
  };
  const soon = (ms: number) => { clearTimeout(quiet); quiet = setTimeout(settle, ms); };
  const discovery = `${c.prefix}/`;

  client.on("connect", () => {
    conn.connected = true;
    conn.error = null;
    conn.subscribed.clear();
    subscribe(conn, [`${discovery}#`, ...[...conn.configs.values()].flat().flatMap(topicsOf), ...(wanted.get(id) ?? [])]);
    // What devices listen for to announce themselves again, with their state
    client.publish(`${discovery}status`, "online");
    soon(1500);
    for (const l of conn.listeners) { l.covers("all"); l.changed(); }
  });
  client.on("close", () => {
    if (!conn.connected) return;
    conn.connected = false;
    for (const l of conn.listeners) { l.covers([]); l.changed(); }
  });
  client.on("error", err => { conn.error = describeError(err); settle(); });
  client.on("message", (topic, data, packet) => {
    if (data.length > LARGEST) return;
    const text = data.toString("utf8");
    const announces = topic.startsWith(discovery) && topic.endsWith("/config");
    if (announces) {
      const before = conn.configs.get(topic) ?? [], now = entitiesFrom(topic.slice(discovery.length), text);
      soon(400);
      if (JSON.stringify(before) === JSON.stringify(now)) return;
      if (now.length) conn.configs.set(topic, now); else conn.configs.delete(topic);
      conn.index = null;
      subscribe(conn, now.flatMap(topicsOf));
      for (const l of conn.listeners) l.changed();
      return;
    }
    if (!packet.retain && wanted.get(id)?.size && !isCopy(conn, topic, text)) for (const f of listeners) f({ integrationId: id, topic, payload: text });
    const known = conn.topics.get(topic);
    conn.topics.set(topic, { text, at: Date.now(), retained: packet.retain });
    for (const [device, mine] of indexOf(conn).topics.get(topic) ?? []) {
      const moment = mine.some(e => e.component === "event" || e.component === "device_automation") && !packet.retain;
      if (known?.text === text && !moment && !mine.some(e => e.config.off_delay || e.config.expire_after)) continue;
      tell(conn, device);
      if (moment) setTimeout(() => tell(conn, device), 2100).unref();                   // and "Not pressed" again
      for (const e of mine) if (Number(e.config.off_delay)) setTimeout(() => tell(conn, device), Number(e.config.off_delay) * 1000 + 100).unref();
    }
  });
  return conn;
}

// A broker may send a message once for each subscription it fits ("home/#" and "home/door"), one right after the other:
// flows hear of it once
const COPY = 100;
function isCopy(conn: Conn, topic: string, text: string): boolean {
  let fits = 0;
  for (const filter of conn.subscribed) if (topicMatches(filter, topic) && ++fits > 1) break;
  if (fits < 2) return false;
  const last = conn.told.get(topic), now = Date.now();
  if (last?.text === text && now - last.at < COPY) return true;
  conn.told.set(topic, { text, at: now });
  return false;
}

// "#" only as the whole last part, "+" only as a whole part. One that isn't would make the client refuse all it is asked with
const isTopic = (t: string) => t.length > 0 && t.split("/").every((part, n, all) => part === "+" || (part === "#" ? n === all.length - 1 : !/[+#]/.test(part)));

function subscribe(conn: Conn, topics: string[]) {
  const fresh = [...new Set(topics)].filter(t => isTopic(t) && !conn.subscribed.has(t));
  if (!fresh.length || !conn.connected) return;
  fresh.forEach(t => conn.subscribed.add(t));
  conn.client.subscribe(fresh, { qos: 0 }, err => { if (err) console.error(`[mqtt] not subscribed: ${describeError(err)}`); });
}

// "<component>/[<node>/]<object>/config": one thing, or under "device/" a device with all it has
function entitiesFrom(path: string, text: string): Entity[] {
  if (!text.trim()) return [];   // taken back
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return []; }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
  const config = expand(raw as Record<string, unknown>), [component] = path.split("/"), topic = path.replace(/\/config$/, "");
  const entity = (component: string, config: Record<string, unknown>, own: string): Entity => ({ component, config, uid: typeof config.unique_id === "string" && config.unique_id ? `${component}.${config.unique_id}` : own });
  if (component !== "device") return [entity(component, config, topic)];
  const { components, ...common } = config;
  return Object.entries((components ?? {}) as Record<string, Record<string, unknown>>).flatMap(([name, own]) => {
    if (!own || typeof own !== "object") return [];
    const one = expand({ ...own, ...(config["~"] && !own["~"] ? { "~": config["~"] } : {}) }), kind = typeof one.platform === "string" ? one.platform : "";
    return Object.keys(own).length < 2 || !kind ? [] : [entity(kind, { ...common, ...one }, `${topic}/${name}`)];   // only its platform: it was taken back
  });
}

// The devices, and who listens to which topic
function indexOf(conn: Conn): NonNullable<Conn["index"]> {
  if (conn.index) return conn.index;
  const devices = new Map<string, Entity[]>(), topics = new Map<string, Map<string, Entity[]>>(), seen = new Set<string>();
  for (const e of [...conn.configs.values()].flat()) {
    if (seen.has(e.uid)) continue;
    seen.add(e.uid);
    const id = deviceIdOf(e);
    devices.set(id, [...devices.get(id) ?? [], e]);
    for (const t of new Set(topicsOf(e))) {
      const of = topics.get(t) ?? new Map<string, Entity[]>();
      of.set(id, [...of.get(id) ?? [], e]);
      topics.set(t, of);
    }
  }
  return conn.index = { devices, topics };
}
const devicesIn = (conn: Conn) => indexOf(conn).devices;

const view = (conn: Conn, id: string, list: Entity[]) => mqttDevice(id, list, { get: t => conn.topics.get(t), sent: key => conn.sent.get(`${id} ${key}`) });

function tell(conn: Conn, id: string) {
  if (conn.pending.has(id)) return;
  conn.pending.set(id, setTimeout(() => {
    conn.pending.delete(id);
    const list = devicesIn(conn).get(id);
    if (list) for (const l of conn.listeners) l.devices([view(conn, id, list).device]);
  }, HOLD));
}

const opening = shared("mqtt opening", () => new Map<number, Promise<Conn>>());
async function connection(id: number, c: MqttConfig): Promise<Conn> {
  const known = conns.get(id);
  if (known?.key === keyOf(c)) return known;
  const busy = opening.get(id);
  if (busy) { await busy; return connection(id, c); }
  if (known) end(id);
  const made = open(id, c);
  opening.set(id, made);
  try { const conn = await made; conns.set(id, conn); return conn; } finally { opening.delete(id); }
}

function end(id: number) {
  const conn = conns.get(id);
  if (!conn) return;
  conns.delete(id);
  clearInterval(conn.tick);
  for (const t of conn.pending.values()) clearTimeout(t);
  conn.client.end(true);
}
export const forgetMqtt = (id: number) => { end(id); wanted.delete(id); };

export async function listMqttDevices(i: Integration, c: MqttConfig): Promise<Device[]> {
  const conn = await connection(i.id, c);
  await Promise.race([conn.settled, new Promise(r => setTimeout(r, 12_000))]);
  if (!conn.connected) {
    const why = conn.error;
    if (why && /not authori[sz]ed|bad user ?name|Connection refused: (4|5)/i.test(why)) throw new Error("The broker refused the username or password");
    throw new Error(why ? `The broker doesn't answer: ${why}` : `The broker at ${c.host} doesn't answer`);
  }
  return [...devicesIn(conn)].map(([id, list]) => view(conn, id, list).device).sort((a, b) => a.name.localeCompare(b.name));
}

export function watchMqtt(i: Integration, c: MqttConfig, emit: PushEmit) {
  let stopped = false, conn: Conn | undefined;
  connection(i.id, c).then(x => {
    if (stopped) return;
    conn = x;
    x.listeners.add(emit);
    if (x.connected) { emit.covers("all"); emit.changed(); }
  }).catch(err => console.error(`[mqtt] ${i.name}: ${describeError(err)}`));
  return () => { stopped = true; conn?.listeners.delete(emit); };
}

async function publish(conn: Conn, list: Outgoing[]) {
  if (!conn.connected) throw new Error("The broker doesn't answer");
  for (const { topic, payload, retain, qos } of list) await conn.client.publishAsync(topic, payload, { retain, qos });
}

export async function mqttAction(i: Integration, c: MqttConfig, deviceId: string, key: string, value: unknown) {
  const conn = await connection(i.id, c), list = devicesIn(conn).get(deviceId), send = list && view(conn, deviceId, list).sends.get(key);
  if (!send) throw new Error("The device doesn't offer this any more");
  await publish(conn, send(value));
  if (value !== undefined) conn.sent.set(`${deviceId} ${key}`, value);
  tell(conn, deviceId);
}

// ── Flows ──

// "home/+/door", "home/#"
export function topicMatches(filter: string, topic: string): boolean {
  const f = filter.split("/"), t = topic.split("/");
  for (let n = 0; n < f.length; n++) {
    if (f[n] === "#") return true;
    if (n >= t.length || (f[n] !== "+" && f[n] !== t[n])) return false;
  }
  return f.length === t.length;
}

export function onMqttMessage(f: (m: Arrived) => void) { listeners.add(f); }

export function wantMqttTopics(topics: Map<number, Set<string>>) {
  wanted.clear();
  for (const [id, set] of topics) {
    wanted.set(id, set);
    const conn = conns.get(id);
    if (conn) subscribe(conn, [...set]);
  }
}

export async function sendMqtt(i: Integration, topic: string, payload: string, retain: boolean) {
  if (i.config.provider !== "mqtt") throw new Error("That integration isn't an MQTT broker");
  await publish(await connection(i.id, i.config), [{ topic, payload, retain, qos: 0 }]);
}
