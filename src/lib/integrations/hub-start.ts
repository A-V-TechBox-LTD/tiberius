import { describeError } from "@/lib/errors";
import { live, sendToSignedIn, sse } from "@/lib/live";
import { noteSamples, onSamples, startSamples } from "@/lib/dashboards/samples";
import { watchPeople } from "@/lib/dashboards/people";
import { forScreen } from "@/lib/dashboards/read";
import { loadDevices } from "./index";
import { trackDevices } from "./history";
import { configureHub, startHub, subscribe, type DeviceProvider, type PushStart } from "./hub";
import { dropYouTubeMusic, getIntegration, listIntegrations } from "./store";
import { watchShelly } from "./shelly";
import { watchTuya } from "./tuya";
import { watchEsphome } from "./esphome";
import { watchFrigate } from "./frigate";
import { joinCameras } from "./cameras";
import { applyVariables } from "./from-env";
import { watchRoborock } from "./roborock";
import { watchHomePods } from "./homepod";
import { watchSpotify } from "./spotify";
import { watchMatter } from "./matter";
import { watchMqtt } from "./mqtt";
import { watchUnifi } from "./unifi";
import { watchWeather } from "./weather";

// Started once from instrumentation: the device hub with each platform's push connections, and what listens to it

// Each platform's pushes (none: polled only). A new platform with pushes adds its case here
async function sourcesFor(id: number): Promise<{ provider: DeviceProvider; sources: [string, PushStart][] } | null> {
  const i = await getIntegration(id);
  if (!i) return null;
  const c = i.config;
  if (c.provider === "anthropic" || c.provider === "openai" || c.provider === "elevenlabs") return null;   // no devices
  const sources: [string, PushStart][] = [];
  switch (c.provider) {
    case "shelly": sources.push(["shelly", emit => watchShelly(i, emit)]); break;
    case "tuya": sources.push(["tuya-local", emit => watchTuya(i, emit)]); break;
    case "frigate": sources.push(["frigate-ws", emit => watchFrigate(c, emit)]); break;
    case "roborock": sources.push(["roborock-mqtt", emit => watchRoborock(i, emit)]); break;
    case "esphome": sources.push(["esphome", emit => watchEsphome(i, c, emit)]); break;
    case "homepod": sources.push(["homepod", emit => watchHomePods(i, emit)]); break;
    case "matter": sources.push(["matter", emit => watchMatter(i, emit)]); break;
    case "mqtt": sources.push(["mqtt", emit => watchMqtt(i, c, emit)]); break;
    case "unifi": sources.push(["unifi-events", emit => watchUnifi(i, c, emit)]); break;
    case "weather": sources.push(["weather", emit => watchWeather(i, emit)]); break;
    // The Web API has no push (its Connect events are for Spotify's own apps): polled, but for a HomePod's volume
    case "spotify": sources.push(["homepod-volume", emit => watchSpotify(i, emit)]); break;
    case "reolink":     // no push without ONVIF or Reolink's own Baichuan protocol: polled
    case "rtsp":        // RTSP tells nothing by itself: polled
    case "broadlink":   // the protocol has no push: polled
      break;
  }
  return { provider: c.provider, sources };
}

async function read(id: number) {
  const i = await getIntegration(id);
  return i ? loadDevices(i) : null;
}

export async function startDeviceHub() {
  await dropYouTubeMusic();
  await joinCameras().catch(err => console.error(`[integration:rtsp] cameras not brought together: ${describeError(err)}`));
  await applyVariables().catch(err => console.error(`[variables] not applied: ${describeError(err)}`));
  configureHub(read, sourcesFor);
  // Device history: each change, as it happens
  subscribe(async c => {
    if (c.changed.length) await trackDevices(c.integrationId, c.changed).catch(err => console.error(`[hub] history not saved: ${describeError(err)}`));
  });
  // Graph values: the latest of each, saved on the minute
  subscribe(c => noteSamples(c.integrationId, c.changed, c.result.error === undefined ? c.result.devices : null));
  // Open pages and wall screens
  subscribe(c => {
    const { integration, error, searching } = c.result;
    sendToSignedIn("devices", { integration, devices: c.changed, ...(error ? { error } : {}), ...(searching ? { searching } : {}) });
    if (!live.kiosks.size) return;
    for (const k of live.kiosks) {
      const devices = Object.fromEntries(c.changed.filter(d => k.devices.has(`${c.integrationId}:${d.id}`))
        .map(d => [`${c.integrationId}:${d.id}`, forScreen(c.result.integration, d)]));
      if (Object.keys(devices).length) k.send(sse("devices", { devices }));
      // An integration of its devices that stops answering, or answers again
      if (k.told.get(c.integrationId) !== !!error && [...k.devices].some(key => key.startsWith(`${c.integrationId}:`))) {
        k.told.set(c.integrationId, !!error);
        k.send(sse("answering", { id: c.integrationId, name: integration.name, failed: !!error }));
      }
    }
  });
  onSamples(rows => {
    sendToSignedIn("samples", { rows });
    for (const k of live.kiosks) {
      const mine = rows.filter(r => k.graphs.has(r.key));
      if (mine.length) k.send(sse("samples", { rows: mine }));
    }
  });
  startSamples();
  watchPeople();
  await startHub((await listIntegrations()).map(i => i.id));
}
