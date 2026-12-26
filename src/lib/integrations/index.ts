import { describeError } from "@/lib/errors";
import { listShellyDevices, shellyAction } from "./shelly";
import { listTuyaDevices, searchingLocally, tuyaAction, withTuyaSpecification } from "./tuya";
import { listReolinkDevices, reolinkAction } from "./reolink";
import { frigateAction, listFrigateDevices } from "./frigate";
import { esphomeAction, listEsphome } from "./esphome";
import { listRtsp } from "./rtsp";
import { listRoborockDevices, roborockAction, roborockSearching } from "./roborock";
import { broadlinkAction, listBroadlinkDevices } from "./broadlink";
import { listSpotifyDevices, spotifyAction } from "./spotify";
import { homepodAction, listHomePods } from "./homepod";
import { listWeather } from "./weather";
import { listMatterDevices, matterAction } from "./matter";
import { listMqttDevices, mqttAction } from "./mqtt";
import { listUnifiDevices, unifiAction } from "./unifi";
import { isAiIntegration, loadAi } from "./ai";
import { isElevenLabs, loadElevenLabs } from "./elevenlabs";
import { keepReports, reportOf } from "./coverage";
import { devices as lastRead, publish } from "./hub";
import { countOf } from "./state";
import { logProblem } from "./log";
import { countLinks, saveLinkCounts } from "./links";
import { listIntegrations, setIntegrationStatus, summarize, type Integration } from "./store";
import { isDeviceless, type Device, type IntegrationDevices } from "./types";
import { asCommand } from "./again";

// One entry point per job, whatever the platform

// An integration that can't be checked yet (Shelly before its first sign-in) stays "Not connected", not "Error"
class NotConnected extends Error {}

async function devicesOf(i: Integration, search: boolean): Promise<Device[]> {
  const c = i.config;
  switch (c.provider) {
    case "shelly":
      if (c.method === "oauth" && !c.accessToken) throw new NotConnected("Not signed in to Shelly yet. Sign in to connect.");
      return listShellyDevices(i);
    case "spotify":
      if (!c.accessToken) throw new NotConnected("Not signed in to Spotify yet. Sign in to connect.");
      return listSpotifyDevices(i);
    case "tuya": return listTuyaDevices(i);
    case "roborock": return listRoborockDevices(i, search);
    // Local-only platforms: every device is reached on the local network
    case "reolink": return (await listReolinkDevices(i)).map(d => ({ ...d, via: "local" as const }));
    case "frigate": return (await listFrigateDevices(c)).map(d => ({ ...d, via: "local" as const }));
    case "rtsp": return listRtsp(i, c);
    case "esphome": return listEsphome(i, c);
    case "broadlink": return (await listBroadlinkDevices(c)).map(d => ({ ...d, via: "local" as const }));
    case "homepod": return listHomePods(i, search);
    case "matter": return listMatterDevices(i);
    case "mqtt": return listMqttDevices(i, c);
    case "unifi": return listUnifiDevices(i, c);
    case "weather": return listWeather(i, search);
    case "anthropic": case "openai": case "elevenlabs": return [];   // loadAi, loadElevenLabs
  }
}

// Reads the devices and records the outcome as the integration's status; the hub gets every read. search: the integration's Check also starts a
// search of the local network for devices not found there yet (Roborock; Tuya has its own Search for Devices button)
export async function loadDevices(i: Integration, search = false): Promise<IntegrationDevices> {
  if (isAiIntegration(i)) return loadAi(i);
  if (isElevenLabs(i)) return loadElevenLabs(i);
  const since = Date.now();
  try {
    const devices = keepReports(i.id, await devicesOf(i, search));
    const message = countOf(devices);
    const link = countLinks(i.id, devices);
    logProblem(`${i.id}`, "", null);
    await setIntegrationStatus(i.id, "connected", message);
    await saveLinkCounts(i.id, link.local, link.total).catch(err => console.error(`[integration:${i.config.provider}] ${i.name}: link not saved: ${describeError(err)}`));
    const searching = (i.config.provider === "tuya" && searchingLocally(i.id)) || (i.config.provider === "roborock" && roborockSearching(i.id));
    const result: IntegrationDevices = { integration: summarize({ ...i, status: "connected", statusMessage: message, checkedAt: new Date(), link }), devices, ...(searching ? { searching } : {}) };
    return publish(result, since);   // history, graphs, flows and open pages take it from the hub
  } catch (err) {
    const message = describeError(err);
    const status = err instanceof NotConnected ? "pending" : "error";
    logProblem(`${i.id}`, `[integration:${i.config.provider}] ${i.name}`, status === "error" ? message : null);
    await setIntegrationStatus(i.id, status, message);
    const result: IntegrationDevices = { integration: summarize({ ...i, status, statusMessage: message, checkedAt: new Date() }), devices: [], error: message };
    return publish(result, since);   // with the devices as they were last
  }
}

// One integration that doesn't answer (a camera that is off can take half a minute to say so) never holds the others back:
// after a moment it is shown as it was last, and open pages get what it says when it does
const PATIENCE = 4000;
export async function loadAllDevices(): Promise<IntegrationDevices[]> {
  return Promise.all((await listIntegrations()).filter(i => !isDeviceless(i.config.provider)).map(i => {
    const read = loadDevices(i);
    read.catch(() => {});
    let timer: NodeJS.Timeout;
    const last = new Promise<IntegrationDevices>(done => { timer = setTimeout(() => done(lastRead(i.id) ?? { integration: summarize(i), devices: [], error: "Not answering yet" }), PATIENCE); });
    return Promise.race([read, last]).finally(() => clearTimeout(timer));
  }));
}

// One device's page: the integration's devices are read, then the one asked for,
// with what only its page needs (Tuya: units, scales and option lists from its specification)
export async function loadDevice(i: Integration, deviceId: string) {
  const result = await loadDevices(i);
  let device = result.devices.find(d => d.id === deviceId) ?? null;
  if (device && i.config.provider === "tuya" && device.online) {
    device = await withTuyaSpecification(i, device).catch(err => {
      console.error(`[integration:tuya] ${i.name} ${deviceId}: specification not read: ${describeError(err)}`);
      return device!;
    });
  }
  if (device) device = { ...device, report: device.report ?? reportOf(i.id, deviceId) };
  return { integration: result.integration, device, error: result.error };
}

export function runDeviceAction(i: Integration, deviceId: string, key: string, value: unknown) {
  return asCommand(`${i.id}:${deviceId}`, () => sendAction(i, deviceId, key, value));
}

async function sendAction(i: Integration, deviceId: string, key: string, value: unknown): Promise<unknown> {
  const c = i.config;
  switch (c.provider) {
    case "shelly": return shellyAction(i, deviceId, key, value);
    case "tuya": return tuyaAction(i, deviceId, key, value);
    case "roborock": return roborockAction(i, deviceId, key, value);
    case "broadlink": return broadlinkAction(c, deviceId, key, value);
    case "reolink": return reolinkAction(c, deviceId, key, value);
    case "frigate": return frigateAction(c, deviceId, key, value);
    case "spotify": return spotifyAction(i, deviceId, key, value);
    case "homepod": return homepodAction(i, deviceId, key, value);
    case "matter": return matterAction(i, deviceId, key, value);
    case "mqtt": return mqttAction(i, c, deviceId, key, value);
    case "unifi": return unifiAction(i, c, deviceId, key, value);
    case "esphome": return esphomeAction(i, c, deviceId, key, value);
    case "rtsp": throw new Error("This camera has nothing to control");
    case "weather": throw new Error("The weather can't be controlled");
    case "anthropic": case "openai": case "elevenlabs": throw new Error("It has no devices");
  }
}
