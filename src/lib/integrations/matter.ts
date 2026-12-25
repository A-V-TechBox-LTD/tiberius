import { randomBytes } from "crypto";
import { readFile } from "fs/promises";
import { networkInterfaces } from "os";
import { describeError } from "@/lib/errors";
import { shared } from "@/lib/shared";
import type { PushEmit } from "./hub";
import { linkData, saveLinkData, type LinkData } from "./links";
import { matterDevices, matterCommand, pressOf, type MatterEndpoint, type Struct } from "./matter-clusters";
import type { Integration } from "./store";
import type { Device } from "./types";
import type { ServerNode } from "@matter/main";
import type { ClientNode } from "@matter/node";

// Matter devices, with Tiberius as their controller (matter.js, github.com/matter-js/matter.js): no hub, no cloud. A device can belong to
// several controllers at once, so one that is in Apple Home stays there and is shared with Tiberius by a pairing code.
// Thread devices (battery sensors) speak a radio this server hasn't: any Thread border router near them (a HomePod mini,
// an Apple TV) carries their network packets to and fro, as a router does; what they say is encrypted for Tiberius.
// Everything the controller keeps (its keys, the devices paired with it and their last state) is in the database, inside
// the integration's encrypted link data; nothing is written on disk.

type Store = Record<string, Record<string, unknown>>;
interface Runtime {
  node: ServerNode;
  save: (soon?: boolean) => void;
  flush: () => Promise<void>;
  closed: boolean;
  listeners: Set<PushEmit>;
  pressed: Map<string, { text: string; timer: ReturnType<typeof setTimeout> }>;   // "node:endpoint": a button's last press
}

const runtimes = shared("matter controllers", () => new Map<number, Promise<Runtime>>());
const stores = shared("matter stores", () => new Map<string, Store>());

// matter.js is only loaded once there is a Matter integration. By itself it would keep files in the home folder, read
// the command line and answer signals: all off, before anything else of it loads
const load = () => shared("matter library", async () => {
  const { config } = await import("@matter/nodejs/config");
  Object.assign(config, { initializeStorage: false, installFilesystem: false, trapProcessSignals: false, trapUnhandledErrors: false, setProcessExitCodeOnError: false, loadProcessArgv: false, loadProcessEnv: false, loadConfigFile: false });
  await import("@matter/nodejs");
  const [main, node, protocol, general, types] = await Promise.all([import("@matter/main"), import("@matter/node"), import("@matter/protocol"), import("@matter/general"), import("@matter/types")]);
  main.Logger.level = "error";
  main.Logger.format = "plain";
  const service = main.Environment.default.get(main.StorageService);
  service.registerDriver({
    id: "database",
    create: ({ namespace }: { namespace: string }) => {
      const store = stores.get(namespace);
      if (!store) throw new Error(`No Matter storage for "${namespace}"`);
      const driver = new Watched(store as never, namespace);
      driver.initialize();
      return driver;
    },
  });
  service.defaultDriver = "database";

  // Memory, whose every change is told to the controller it is of
  class Watched extends main.MemoryStorageDriver {
    constructor(store: never, readonly of: string) { super(store); }
    override set(contexts: string[], key: never, value?: never) { super.set(contexts, key, value as never); changed.get(this.of)?.(contexts); }
    override delete(contexts: string[], key: string) { super.delete(contexts, key); changed.get(this.of)?.(contexts); }
    override clearAll(contexts: string[]) { super.clearAll(contexts); changed.get(this.of)?.(contexts); }
  }
  return { main, node, protocol, general, types };
});
const changed = shared("matter store changes", () => new Map<string, (contexts: string[]) => void>());

// A device's state moves all the time: kept every minute. Keys and pairings are kept at once
const SLOW = 60_000, SOON = 1000;

async function start(id: number): Promise<Runtime> {
  const { main, node: lib, protocol, general } = await load();
  const name = `tiberius-${id}`;
  const kept = (await linkData(id)).matter;
  const store = (kept?.store ? general.fromJson(kept.store) : {}) as Store;
  stores.set(name, store);

  let timer: ReturnType<typeof setTimeout> | undefined, due = 0, writing: Promise<void> = Promise.resolve();
  const runtime = { closed: false, listeners: new Set(), pressed: new Map() } as unknown as Runtime;
  runtime.flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (runtime.closed) return writing;
    return writing = edit(id, m => ({ ...m, store: general.toJson(store as never) }));
  };
  runtime.save = soon => {
    if (runtime.closed) return;
    const at = Date.now() + (soon ? SOON : SLOW);
    if (timer && due <= at) return;
    clearTimeout(timer);
    due = at;
    timer = setTimeout(() => runtime.flush().catch(err => console.error(`[matter] not saved: ${describeError(err)}`)), at - Date.now());
  };
  changed.set(name, contexts => runtime.save(!contexts.includes("endpoints")));

  const root = main.ServerNode.RootEndpointWithoutGroupcast.with(lib.ControllerBehavior);
  const node = await main.ServerNode.create(root, { id: name, commissioning: { enabled: false }, controller: { adminFabricLabel: "Tiberius" } }) as unknown as ServerNode;
  try {
    await (await node.env.load(protocol.FabricAuthority)).defaultFabric({ adminFabricLabel: "Tiberius" } as never);
    await node.start();
  } catch (err) {
    await node.close().catch(() => {});
    throw err;
  }
  runtime.node = node;

  // Every change of every device, as it is told
  const pending = new Map<string, ReturnType<typeof setTimeout>>();
  const tell = (peer: ClientNode) => {
    if (pending.has(peer.id)) return;
    pending.set(peer.id, setTimeout(() => {
      pending.delete(peer.id);
      if (runtime.closed) return;
      devicesOf(id, runtime, peer).then(list => { for (const l of runtime.listeners) l.devices(list); }).catch(() => {});
    }, 50));
  };
  const peerOf = (e: { owner?: unknown } | undefined): ClientNode | undefined => {
    for (let x = e; x; x = x.owner as { owner?: unknown }) if (peers(node).includes(x as ClientNode)) return x as ClientNode;
    return undefined;
  };
  node.env.get(lib.ChangeNotificationService).change.on(c => {
    const peer = peerOf(c.endpoint as never);
    if (!peer) return;
    if (c.kind === "delete") { for (const l of runtime.listeners) l.changed(); return; }
    if (c.kind === "event") {
      const text = pressOf(c.behavior.id, c.event.name, c.payload as Struct | undefined);
      if (!text) return;
      const key = `${peer.id}:${c.endpoint.number}`;
      clearTimeout(runtime.pressed.get(key)?.timer);
      runtime.pressed.set(key, { text, timer: setTimeout(() => { runtime.pressed.delete(key); tell(peer); }, 2000) });   // the same again is a new press
    }
    tell(peer);
  });
  const follow = (peer: ClientNode) => peer.lifecycle.connectionStateChanged.on(() => tell(peer));
  peers(node).forEach(follow);
  node.peers.added.on(peer => { follow(peer as ClientNode); });
  runtime.save(true);
  return runtime;
}

const peers = (node: ServerNode) => node.peers.commissioned as ClientNode[];

function runtimeOf(id: number): Promise<Runtime> {
  let r = runtimes.get(id);
  if (!r) {
    r = start(id);
    runtimes.set(id, r);
    r.catch(() => { if (runtimes.get(id) === r) runtimes.delete(id); });
  }
  return r;
}

// The saved data has several writers: one at a time, each on what the one before it left
const queues = shared("matter saves", () => new Map<number, Promise<unknown>>());
type Kept = NonNullable<LinkData["matter"]>;
function edit(id: number, change: (m: Kept) => Kept): Promise<void> {
  const work = (queues.get(id) ?? Promise.resolve()).catch(() => {}).then(async () => {
    const data = await linkData(id);
    await saveLinkData(id, { ...data, matter: change({ ...data.matter, nodes: { ...data.matter?.nodes } }) });
  });
  queues.set(id, work);
  return work;
}

// A device's id here is its own, never the number it has with the controller: that may go to another device later
async function kept(id: number, peer: ClientNode) {
  const key = String(peer.peerAddress?.nodeId ?? peer.id), read = async () => (await linkData(id)).matter?.nodes[key];
  let known = await read();
  if (!known) {
    await edit(id, m => { m.nodes[key] ??= { id: randomBytes(5).toString("hex") }; return m; });
    known = (await read())!;
  }
  return { key, ...known };
}

const endpointsOf = (peer: ClientNode): MatterEndpoint[] => [...peer.endpoints].map(e => ({
  number: Number(e.number),
  clusters: Object.keys(e.behaviors.supported),
  state: (cluster: string) => e.maybeStateOf(cluster) as Struct | undefined,
}));

async function devicesOf(id: number, r: Runtime, peer: ClientNode): Promise<Device[]> {
  const { id: own, name } = await kept(id, peer);
  const names = (await linkData(id)).matter?.names ?? {};
  // Lost a moment ago and being looked for on its known address isn't gone yet
  const state = Number(peer.lifecycle.connectionState), online = state === 0 || state === 2;
  return matterDevices(endpointsOf(peer), { id: own, name, names, online, pressed: n => r.pressed.get(`${peer.id}:${n}`)?.text });
}

export async function listMatterDevices(i: Integration): Promise<Device[]> {
  const r = await runtimeOf(i.id);
  return (await Promise.all(peers(r.node).map(p => devicesOf(i.id, r, p)))).flat().sort((a, b) => a.name.localeCompare(b.name));
}

export function watchMatter(i: Integration, emit: PushEmit) {
  let stopped = false, r: Runtime | undefined;
  runtimeOf(i.id).then(x => {
    if (stopped) return;
    r = x;
    r.listeners.add(emit);
    emit.covers("all");
    emit.changed();
  }).catch(err => console.error(`[matter] ${i.name}: ${describeError(err)}`));
  return () => { stopped = true; r?.listeners.delete(emit); };
}

async function find(i: Integration, deviceId: string) {
  const r = await runtimeOf(i.id), [own, bridged] = deviceId.split("-");
  for (const peer of peers(r.node)) if ((await kept(i.id, peer)).id === own) return { r, peer, bridged };
  throw new Error("This device isn't paired with Tiberius any more");
}

export async function matterAction(i: Integration, deviceId: string, key: string, value: unknown) {
  const { peer } = await find(i, deviceId);
  if (!peer.lifecycle.isConnected) throw new Error("The device doesn't answer");
  const to = matterCommand(endpointsOf(peer), key, value);
  const endpoint = [...peer.endpoints].find(e => Number(e.number) === to.endpoint);
  if (!endpoint) throw new Error("Unsupported action");
  const work = "command" in to
    ? endpoint.commandsOf(to.cluster)[to.command](to.fields as never)
    : endpoint.setStateOf(to.cluster, to.write as never);
  await within(Promise.resolve(work as Promise<unknown>), 20, "The device didn't answer in time");
}

function within<T>(work: Promise<T>, seconds: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([work, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error(message)), seconds * 1000); })]).finally(() => clearTimeout(timer));
}

// The 11 or 21 digits, however they are spaced, or the text of the QR code (MT:…)
export function pairingCode(text: string): string | null {
  const code = text.trim();
  if (/^MT:[A-Z0-9.-]{19,}$/i.test(code)) return code.toUpperCase();
  const digits = code.replace(/[\s-]/g, "");
  return /^(\d{11}|\d{21})$/.test(digits) ? digits : null;
}

// Thread devices are reached over IPv6, by the route their border router announces. What this server lacks for that, if
// anything: the kernel's table has a /64 behind a gateway once the route was learned
async function threadWay(): Promise<string> {
  const ipv6 = Object.values(networkInterfaces()).flat().some(a => a && !a.internal && a.family === "IPv6" && !a.address.startsWith("fe80"));
  if (!ipv6) return " If it is a Thread device: this server has no IPv6 address, which Thread needs";
  const routes = await readFile("/proc/net/ipv6_route", "utf8").catch(() => null);
  const learned = routes === null || routes.split("\n").some(l => { const [, size, , , by] = l.trim().split(/\s+/); return size === "40" && !!by && !/^0+$/.test(by); });
  return learned ? "" : " If it is a Thread device: this server hasn't learned the way to the Thread network (its IPv6 must accept router advertisements with routes)";
}

// Pairs the device that waits for this code; answers with its id
export async function addMatterDevice(i: Integration, code: string, name: string): Promise<{ id: string; name: string }> {
  const { main, types } = await load();
  const r = await runtimeOf(i.id);
  let peer: ClientNode;
  try {
    // Any maker's certificate is accepted: whoever types the code has the device in hand
    const [qr] = code.startsWith("MT:") ? types.QrPairingCodeCodec.decode(code) : [];
    const by = qr ? { discriminator: qr.discriminator, passcode: qr.passcode } : { pairingCode: code };
    peer = await within(Promise.resolve(r.node.peers.commission({ ...by, timeout: main.Seconds(60), autoSubscribe: true, onAttestationFailure: () => true } as never) as unknown as Promise<ClientNode>), 150, "Pairing took too long. Get a new code and try again");
  } catch (err) {
    const text = describeError(err);
    console.error(`[matter] ${i.name}: not paired: ${text}`);
    if (/discover|not found|no .*(device|node)|timed? ?out/i.test(text)) throw new Error("No device on the network waits for this code. Turn pairing mode on, and use its new code within a few minutes." + await threadWay());
    if (/checksum|invalid.*code|pairing ?code/i.test(text)) throw new Error("That isn't a valid pairing code");
    if (/fabric.*(full|table)|table ?full/i.test(text)) throw new Error("The device is in as many homes as it can hold. Remove it from one of them first");
    throw err;
  }
  const { key, id } = await kept(i.id, peer);
  if (name) await rename(i.id, key, name);
  await r.flush();
  const [device] = await devicesOf(i.id, r, peer);
  return { id: device?.id ?? id, name: device?.name ?? name };
}

async function rename(id: number, key: string, name: string) {
  await edit(id, m => { m.nodes[key] = { ...m.nodes[key], name: name || undefined }; return m; });
}

export async function renameMatterDevice(i: Integration, deviceId: string, name: string) {
  const { peer, bridged } = await find(i, deviceId);
  if (!bridged) return rename(i.id, (await kept(i.id, peer)).key, name);
  await edit(i.id, m => {   // a device behind a bridge
    const names = { ...m.names };
    if (name) names[deviceId] = name; else delete names[deviceId];
    return { ...m, names };
  });
}

// Leaves the device (and with a bridge, everything behind it). One that doesn't answer is forgotten here all the same:
// false, as it still has Tiberius among its homes
export async function removeMatterDevice(i: Integration, deviceId: string): Promise<boolean> {
  const { r, peer } = await find(i, deviceId);
  const { key, id } = await kept(i.id, peer);
  let told = true;
  try { await within(peer.decommission(), 20, "no answer"); }
  catch { told = false; await peer.delete().catch(() => {}); }
  await edit(i.id, m => {
    delete m.nodes[key];
    return { ...m, names: Object.fromEntries(Object.entries(m.names ?? {}).filter(([d]) => !d.startsWith(`${id}-`))) };
  });
  await r.flush();
  return told;
}

// The integration is deleted: its devices are told, so that they don't keep a place for Tiberius
export async function forgetMatter(id: number) {
  const running = runtimes.get(id);
  if (!running) return;
  runtimes.delete(id);
  const r = await running.catch(() => null);
  if (!r) return;
  await Promise.all(peers(r.node).map(p => within(p.decommission(), 10, "no answer").catch(() => {})));
  r.closed = true;
  await close(id, r);
  await queues.get(id)?.catch(() => {});
  queues.delete(id);
}

async function close(id: number, r: Runtime) {
  for (const p of r.pressed.values()) clearTimeout(p.timer);
  await r.node.close().catch(() => {});
  changed.delete(`tiberius-${id}`);
  stores.delete(`tiberius-${id}`);
}

// Tiberius stops: what the devices said last is kept for the next start
export async function closeMatter() {
  await Promise.all([...runtimes].map(async ([, running]) => {
    const r = await running.catch(() => null);
    await r?.flush();
    if (r) r.closed = true;
  }));
}
