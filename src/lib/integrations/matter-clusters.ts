import { tracked } from "./coverage";
import { formatEnergy, formatPower, type Device, type DeviceControl, type DeviceKind, type Reading } from "./types";

// What a Matter device is and can do, from its clusters (Matter 1.5 Application Cluster and Device Library
// specifications, attribute names as in matter.js), and which command or attribute each control becomes.
// A control's key is "<what>:<endpoint number>", so a power strip's sockets and a bridge's lamps are told apart.

export type Struct = Record<string, unknown>;
export interface MatterEndpoint { number: number; clusters: string[]; state: (cluster: string) => Struct | undefined }

const n = (v: unknown) => typeof v === "number" ? v : typeof v === "bigint" ? Number(v) : undefined;
const fixed = (v: number, digits = 1) => String(Math.round(v * 10 ** digits) / 10 ** digits);
const list = (v: unknown) => Array.isArray(v) ? v as Struct[] : [];
const words = (s: string) => { const t = s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

const typesOf = (e: MatterEndpoint) => list(e.state("descriptor")?.deviceTypeList).map(t => Number(t.deviceType));
const LIGHTS = [0x100, 0x101, 0x10c, 0x10d], PLUGS = [0x10a, 0x10b], REMOTES = [0x0f, 0x103, 0x104, 0x105];
const SENSORS = [0x15, 0x2c, 0x41, 0x43, 0x44, 0x76, 0x106, 0x107, 0x302, 0x305, 0x306, 0x307, 0x510];
function kindOf(types: number[]): DeviceKind {
  const has = (of: number[]) => types.some(t => of.includes(t));
  return has([0x202]) ? "cover" : has(LIGHTS) ? "light" : has(PLUGS) ? "plug" : has([0x74]) ? "vacuum" : has([0x100, 0x10f, 0x110]) ? "switch"
    : has(REMOTES) ? "remote" : has(SENSORS) ? "sensor" : "other";
}

const SYSTEM_MODES: Record<number, string> = { 0: "Off", 1: "Auto", 3: "Cool", 4: "Heat", 5: "Emergency heat", 6: "Precooling", 7: "Fan only", 8: "Dry", 9: "Sleep" };
const FAN_MODES: Record<number, string> = { 0: "Off", 1: "Low", 2: "Medium", 3: "High", 5: "Auto" };
const FAN_SEQUENCES = [[0, 1, 2, 3], [0, 1, 3], [0, 1, 2, 3, 5], [0, 1, 3, 5], [0, 3, 5], [0, 3]];
const LOCK_STATES = ["Not fully locked", "Locked", "Unlocked", "Unlatched"];
const AIR = ["Unknown", "Good", "Fair", "Moderate", "Poor", "Very poor", "Extremely poor"];
const UNITS = ["ppm", "ppb", "ppt", "mg/m³", "µg/m³", "ng/m³", "/m³", "Bq/m³"];
const GASES: Record<string, string> = {
  carbonDioxideConcentrationMeasurement: "Carbon dioxide", carbonMonoxideConcentrationMeasurement: "Carbon monoxide", nitrogenDioxideConcentrationMeasurement: "Nitrogen dioxide",
  ozoneConcentrationMeasurement: "Ozone", pm1ConcentrationMeasurement: "PM1", pm25ConcentrationMeasurement: "PM2.5", pm10ConcentrationMeasurement: "PM10",
  formaldehydeConcentrationMeasurement: "Formaldehyde", radonConcentrationMeasurement: "Radon", totalVolatileOrganicCompoundsConcentrationMeasurement: "Volatile compounds",
};
// About the connection and its management, not about what the device does
const PLUMBING = new Set(["accessControl", "administratorCommissioning", "basicInformation", "binding", "bridgedDeviceBasicInformation", "commissioning", "descriptor", "diagnosticLogs", "fixedLabel", "generalCommissioning",
  "generalDiagnostics", "groupKeyManagement", "groupcast", "groups", "icdManagement", "identify", "index", "localizationConfiguration", "network", "networkCommissioning", "operationalCredentials", "otaSoftwareUpdateRequestor", "otaSoftwareUpdateProvider", "parts",
  "powerSourceConfiguration", "powerTopology", "scenesManagement", "softwareDiagnostics", "subscriptions", "threadNetworkDiagnostics", "timeFormatLocalization", "timeSynchronization", "unitLocalization", "userLabel", "wiFiNetworkDiagnostics", "ethernetNetworkDiagnostics"]);
const GLOBAL = /^(clusterRevision|featureMap|attributeList|acceptedCommandList|generatedCommandList|eventList)$|Setpoint(Limit|Hold)|^(min|max)MeasuredValue$|tolerance|accuracy|Reserved/;

// A press of a button: an event, never a state. While a double press may still follow, the first press isn't told
export function pressOf(cluster: string, event: string, payload?: Struct): string | null {
  if (cluster !== "switch") return null;
  if (event === "MultiPressComplete") {
    const times = n(payload?.totalNumberOfPressesCounted) ?? 0;
    return times === 1 ? "Pressed" : times === 2 ? "Pressed twice" : times > 2 ? `Pressed ${times} times` : null;
  }
  return event === "LongPress" ? "Held" : null;
}

interface Options { id: string; name?: string; names: Record<string, string>; online: boolean; pressed: (endpoint: number) => string | undefined }

// One device per Matter node; a bridge's devices each on their own, beside the bridge itself
export function matterDevices(endpoints: MatterEndpoint[], o: Options): Device[] {
  const root = endpoints.find(e => e.number === 0);
  const info = root?.state("basicInformation");
  if (!root || !info) return [];
  const bridged = endpoints.filter(e => e.clusters.includes("bridgedDeviceBasicInformation"));
  const behind = new Set<number>();
  const groups = bridged.map(e => {
    const parts = new Set([e.number, ...list(e.state("descriptor")?.partsList).map(Number)]);
    parts.forEach(p => behind.add(p));
    return { e, parts };
  });
  const thread = root.clusters.includes("threadNetworkDiagnostics");
  const connection = thread ? "Thread, through the border router near it" : root.clusters.includes("wiFiNetworkDiagnostics") ? "Wi-Fi" : root.clusters.includes("ethernetNetworkDiagnostics") ? "Ethernet" : undefined;
  const own = deviceFrom(endpoints.filter(e => !behind.has(e.number)), info, { id: o.id, name: o.name, online: o.online, bridge: bridged.length || undefined, connection, pressed: o.pressed, reach: thread ? { radio: "thread" } : { via: "local" } });
  return [own, ...groups.map(({ e, parts }) => {
    const about = e.state("bridgedDeviceBasicInformation") ?? {}, id = `${o.id}-${e.number}`;
    return deviceFrom(endpoints.filter(x => parts.has(x.number)), about, { id, name: o.names[id], online: o.online && about.reachable !== false, connection: `Behind ${own.name}`, pressed: o.pressed, reach: { via: "local" } });
  })];
}

function deviceFrom(endpoints: MatterEndpoint[], info: Struct, o: { id: string; name?: string; online: boolean; bridge?: number; connection?: string; pressed: Options["pressed"]; reach: Pick<Device, "via" | "radio"> }): Device {
  const controls: DeviceControl[] = [], readings: Reading[] = [], more: { label: string; value: string }[] = [];
  const device: Partial<Device> = {};
  // The same thing on several endpoints (the sockets of a strip) is numbered
  const holders = (cluster: string) => endpoints.filter(e => e.clusters.includes(cluster));
  const of = (cluster: string, e: MatterEndpoint) => { const all = holders(cluster); return all.length > 1 ? ` ${all.indexOf(e) + 1}` : ""; };
  const kind = o.bridge ? "other" : kindOf(endpoints.flatMap(typesOf));

  for (const e of endpoints) {
    const types = typesOf(e), light = types.some(t => LIGHTS.includes(t));
    for (const cluster of e.clusters) {
      const raw = PLUMBING.has(cluster) ? undefined : e.state(cluster);
      if (!raw) continue;
      const t = tracked(raw, { prefix: cluster, ignore: GLOBAL }), s = t.value;
      const suffix = of(cluster, e), key = (what: string) => `${what}:${e.number}`;
      const read = (what: string, label: string, value: string | undefined, extra: Partial<Reading> = {}) => { if (value !== undefined) readings.push({ key: key(what), label: `${label}${suffix}`, value, group: "sensor", ...extra }); };
      const diag = (what: string, label: string, value: string | undefined, track = false) => read(what, label, value, { group: "diagnostic", track });
      const state = (what: string, label: string, value: string | undefined, quiet = false) => read(what, label, value, { track: true, ...(quiet ? { quiet } : {}) });
      const measured = (what: string, label: string, divide: number, unit: string, digits = 1) => { const v = n(s.measuredValue); if (v !== undefined) read(what, label, `${fixed(v / divide, digits)} ${unit}`); };
      const number = (what: string, label: string, value: number | null, min: number, max: number, step: number, unit?: string, scale?: number) =>
        controls.push({ type: "number", key: key(what), label: `${label}${suffix}`, value, min, max, step, ...(unit ? { unit } : {}), ...(scale ? { scale } : {}) });

      switch (cluster) {
        case "onOff":
          controls.push({ type: "switch", key: key("switch"), label: `${light ? "Light" : "Power"}${suffix}`, on: s.onOff === true });
          break;
        case "levelControl": {
          const max = n(s.maxLevel) ?? 254, level = n(s.currentLevel);
          if (light) number("brightness", "Brightness", level === undefined ? null : clamp(Math.round(level / max * 100), 1, 100), 1, 100, 1, "%");
          break;
        }
        case "colorControl": {
          const can = s.colorCapabilities as Struct | undefined;
          const coldest = n(s.colorTempPhysicalMinMireds), warmest = n(s.colorTempPhysicalMaxMireds), now = n(s.colorTemperatureMireds);
          if (can?.colorTemperature && coldest && warmest) {
            const min = Math.ceil(1e6 / warmest / 50) * 50, max = Math.floor(1e6 / coldest / 50) * 50;
            number("color_temperature", "Color temperature", now ? clamp(Math.round(1e6 / now / 50) * 50, min, max) : null, min, max, 50, "K");
          }
          if (can?.hueSaturation) {
            const hue = n(s.currentHue), saturation = n(s.currentSaturation);
            number("hue", "Hue", hue === undefined ? null : Math.round(hue / 254 * 360), 0, 360, 1, "°");
            number("saturation", "Saturation", saturation === undefined ? null : Math.round(saturation / 254 * 100), 0, 100, 1, "%");
          }
          break;
        }
        case "windowCovering": {
          for (const v of ["open", "stop", "close"]) controls.push({ type: "button", key: `cover:${e.number}:${v}`, label: `${words(v)}${suffix}` });
          // Matter counts how far it is closed; everywhere here it is how far it is open
          const lift = n(s.currentPositionLiftPercent100ths), tilt = n(s.currentPositionTiltPercent100ths), going = (s.operationalStatus as Struct | undefined)?.global;
          if (lift !== undefined) controls.push({ type: "number", key: `cover:${e.number}:position`, label: `Position${suffix}`, value: 100 - Math.round(lift / 100), min: 0, max: 100, step: 1, unit: "%" });
          if (tilt !== undefined) controls.push({ type: "number", key: `cover:${e.number}:slat`, label: `Slat position${suffix}`, value: 100 - Math.round(tilt / 100), min: 0, max: 100, step: 1, unit: "%" });
          state("cover_state", "State", going === 1 ? "Opening" : going === 2 ? "Closing" : lift === undefined ? undefined : lift >= 9950 ? "Closed" : lift <= 50 ? "Open" : "Partly open", true);
          break;
        }
        case "booleanState": {
          const on = s.stateValue === true;
          if (types.includes(0x43)) state("leak", "Leak", on ? "Detected" : "Clear");
          else if (types.includes(0x41)) state("freeze", "Freezing", on ? "Detected" : "Clear");
          else if (types.includes(0x44)) state("rain", "Rain", on ? "Detected" : "Clear");
          else if (types.includes(0x15)) state("contact", "Door/window", on ? "Closed" : "Open");   // true: the two halves touch
          else state("state", "State", on ? "On" : "Off");
          break;
        }
        case "occupancySensing": state("motion", "Motion", (s.occupancy as Struct | undefined)?.occupied ? "Detected" : "Clear"); break;
        case "temperatureMeasurement": measured("temperature", "Temperature", 100, "°C"); break;
        case "relativeHumidityMeasurement": measured("humidity", "Humidity", 100, "%", 0); break;
        case "pressureMeasurement": measured("pressure", "Pressure", 1, "hPa", 0); break;
        case "flowMeasurement": measured("flow", "Flow", 10, "m³/h"); break;
        case "soilMeasurement": read("soil", "Soil moisture", n(s.soilMoistureMeasuredValue) === undefined ? undefined : `${n(s.soilMoistureMeasuredValue)} %`); break;
        case "illuminanceMeasurement": { const v = n(s.measuredValue); if (v !== undefined) read("illuminance", "Illuminance", `${v ? Math.round(10 ** ((v - 1) / 10000)) : 0} lx`); break; }
        case "airQuality": state("air_quality", "Air quality", AIR[n(s.airQuality) ?? 0], true); break;
        case "smokeCoAlarm":
          if (n(s.smokeState) !== undefined) state("smoke", "Smoke", s.smokeState ? "Detected" : "Clear");
          if (n(s.coState) !== undefined) state("co", "Carbon monoxide", s.coState ? "Detected" : "Clear");
          if (s.batteryAlert) state("battery_alert", "Battery problem", "Yes");
          if (s.hardwareFaultAlert === true) state("fault", "Fault", "Yes");
          if (n(s.endOfServiceAlert) === 1) state("end", "End of service", "Yes");
          controls.push({ type: "button", key: key("sys:test"), label: "Test the alarm" });
          break;
        case "powerSource": {
          const percent = n(s.batPercentRemaining), volts = n(s.batVoltage), level = n(s.batChargeLevel);
          if (percent !== undefined) read("battery", "Battery", `${Math.round(percent / 2)} %`);
          else if (level !== undefined) state("battery_level", "Battery level", ["Good", "Low", "Critical"][level], true);
          if (volts !== undefined) diag("battery_voltage", "Battery voltage", `${fixed(volts / 1000, 2)} V`);
          if (s.batReplacementNeeded === true) state("battery_replace", "Replace battery", "Yes");
          if (typeof s.batReplacementDescription === "string" && s.batReplacementDescription) diag("battery_type", "Battery type", `${n(s.batQuantity) ? `${n(s.batQuantity)} × ` : ""}${s.batReplacementDescription}`);
          break;
        }
        case "electricalPowerMeasurement": {
          const watts = n(s.activePower), volts = n(s.rmsVoltage) ?? n(s.voltage), amps = n(s.rmsCurrent) ?? n(s.activeCurrent), hz = n(s.frequency), pf = n(s.powerFactor);
          if (watts !== undefined) { device.power = (device.power ?? 0) + watts / 1000; read("power", "Power now", formatPower(watts / 1000)); }
          if (volts !== undefined) read("voltage", "Voltage", `${fixed(volts / 1000)} V`);
          if (amps !== undefined) read("current", "Current", `${fixed(amps / 1000, 2)} A`);
          if (hz !== undefined) diag("frequency", "Frequency", `${fixed(hz / 1000)} Hz`);
          if (pf !== undefined) diag("pf", "Power factor", fixed(pf / 10000, 2));
          break;
        }
        case "electricalEnergyMeasurement": {
          const used = n((s.cumulativeEnergyImported as Struct | undefined)?.energy), given = n((s.cumulativeEnergyExported as Struct | undefined)?.energy);
          if (used !== undefined) { device.energy = (device.energy ?? 0) + used / 1000; read("energy", "Energy total", formatEnergy(used / 1000)); }
          if (given) read("energy_returned", "Energy returned", formatEnergy(given / 1000));
          break;
        }
        case "doorLock":
          controls.push({ type: "button", key: key("lock"), label: `Lock${suffix}` }, { type: "button", key: key("unlock"), label: `Unlock${suffix}` });
          state("lock_state", "Lock", LOCK_STATES[n(s.lockState) ?? -1] ?? "Unknown");
          if (n(s.doorState) !== undefined) state("door", "Door", s.doorState === 1 ? "Closed" : s.doorState === 0 ? "Open" : "Problem");
          break;
        case "thermostat": {
          const local = n(s.localTemperature), heat = n(s.occupiedHeatingSetpoint), cool = n(s.occupiedCoolingSetpoint), mode = n(s.systemMode), sequence = n(s.controlSequenceOfOperation);
          if (local !== undefined) read("local_temperature", "Temperature", `${fixed(local / 100)} °C`);
          if (heat !== undefined) number("heat_to", "Heat to", heat, n(s.minHeatSetpointLimit) ?? 700, n(s.maxHeatSetpointLimit) ?? 3000, 50, "°C", 2);
          if (cool !== undefined) number("cool_to", "Cool to", cool, n(s.minCoolSetpointLimit) ?? 1600, n(s.maxCoolSetpointLimit) ?? 3200, 50, "°C", 2);
          const modes = [0, ...(heat !== undefined && cool !== undefined ? [1] : []), ...(cool !== undefined && sequence !== 2 && sequence !== 3 ? [3] : []), ...(heat !== undefined && sequence !== 0 && sequence !== 1 ? [4] : [])];
          if (mode !== undefined && !modes.includes(mode)) modes.push(mode);
          if (mode !== undefined) controls.push({ type: "select", key: key("thermostat_mode"), label: `Mode${suffix}`, value: String(mode), options: modes.map(m => ({ value: String(m), label: SYSTEM_MODES[m] ?? `Mode ${m}` })) });
          break;
        }
        case "fanControl": {
          const mode = n(s.fanMode), speed = n(s.percentSetting) ?? n(s.percentCurrent);
          if (mode !== undefined) {
            const modes = FAN_SEQUENCES[n(s.fanModeSequence) ?? 0] ?? FAN_SEQUENCES[0];
            controls.push({ type: "select", key: key("fan_mode"), label: `Fan${suffix}`, value: String(mode), options: (modes.includes(mode) ? modes : [...modes, mode]).map(m => ({ value: String(m), label: FAN_MODES[m] ?? `Mode ${m}` })) });
          }
          number("fan_speed", "Fan speed", speed ?? null, 0, 100, 1, "%");
          break;
        }
        case "valveConfigurationAndControl":
          controls.push({ type: "button", key: key("valve_open"), label: `Open${suffix}` }, { type: "button", key: key("valve_close"), label: `Close${suffix}` });
          state("valve", "Valve", ["Closed", "Open", "Moving"][n(s.currentState) ?? -1], true);
          break;
        case "switch":
          if (o.pressed) state("button", "Button", o.pressed(e.number) ?? "Not pressed", true);
          break;
        case "rvcOperationalState":
          state("activity", "State", ({ 0: "Stopped", 1: "Running", 2: "Paused", 3: "Error", 0x40: "Going to the dock", 0x41: "Charging", 0x42: "Docked" } as Record<number, string>)[n(s.operationalState) ?? -1], true);
          for (const [v, label] of [["pause", "Pause"], ["resume", "Resume"], ["goHome", "Dock"]]) controls.push({ type: "button", key: key(v), label });
          break;
        default: {
          if (GASES[cluster]) {
            const v = n(s.measuredValue), level = n(s.levelValue);
            if (v !== undefined) read("gas", GASES[cluster], `${fixed(v, v < 10 ? 2 : 0)} ${UNITS[n(s.measurementUnit) ?? 0] ?? ""}`.trim());
            else if (level) state("gas_level", GASES[cluster], ["Unknown", "Low", "Medium", "High", "Critical"][level], true);
            const last = readings.at(-1);
            if (last && (v !== undefined || level)) last.key = `${cluster}:${e.number}`;
          } else if (Array.isArray(s.supportedModes) && n(s.currentMode) !== undefined) {
            // Any list of modes: a vacuum's, a washing machine's, a device's own
            controls.push({ type: "select", key: `mode|${cluster}:${e.number}`, label: typeof s.description === "string" && s.description ? s.description : words(cluster.replace(/Mode$/, " mode").replace(/^rvc/, "")), value: String(n(s.currentMode)),
              options: list(s.supportedModes).map(m => ({ value: String(m.mode), label: String(m.label) })) });
          }
        }
      }
      more.push(...t.left());
    }
  }
  if (o.connection && !readings.length && !controls.length && o.bridge) readings.push({ key: "devices", label: "Devices behind it", value: String(o.bridge), group: "sensor" });
  const root = endpoints.find(e => e.number === 0), text = (v: unknown) => typeof v === "string" && v.trim() ? v.trim() : undefined;
  if (endpoints.some(e => e.clusters.includes("identify") && n(e.state("identify")?.identifyType))) controls.push({ type: "button", key: `sys:identify:${endpoints.find(e => n(e.state("identify")?.identifyType))!.number}`, label: "Identify (blink or beep)" });
  const wifi = n(root?.state("wiFiNetworkDiagnostics")?.rssi), up = n(root?.state("generalDiagnostics")?.upTime);
  if (wifi !== undefined) readings.push({ key: "rssi", label: "Wi-Fi signal", value: `${wifi} dBm`, group: "diagnostic" });
  if (up !== undefined && up > 0) readings.push({ key: "uptime", label: "Uptime", value: up >= 86400 ? `${Math.floor(up / 86400)} d ${Math.floor(up % 86400 / 3600)} h` : `${Math.floor(up / 3600)} h ${Math.floor(up % 3600 / 60)} min`, group: "diagnostic" });
  const maker = text(info.vendorName), model = text(info.productName) ?? text(info.productLabel);
  const details = [["Maker", maker], ["Model", model], ["Name on the device", text(info.nodeLabel)], ["Firmware", text(info.softwareVersionString)], ["Hardware", info.hardwareVersionString === "0" ? "" : text(info.hardwareVersionString)], ["Serial number", text(info.serialNumber)], ["Connection", o.connection]]
    .filter((d): d is [string, string] => !!d[1]).map(([label, value]) => ({ label, value }));
  return { id: o.id, name: o.name || text(info.nodeLabel) || model || maker || "Matter device", model, kind, online: o.online, ...o.reach, ...device, controls, readings, details, report: { more, missed: [] } };
}

export type MatterCommand = { endpoint: number; cluster: string } & ({ command: string; fields?: Struct } | { write: Struct });

// A control's command. Whole seconds of transition are left to the device (null: as it is set)
export function matterCommand(endpoints: MatterEndpoint[], key: string, value: unknown): MatterCommand {
  const cover = key.match(/^cover:(\d+):(\w+)$/), m = key.match(/^(.+):(\d+)$/);
  const endpoint = Number(cover?.[1] ?? m?.[2] ?? NaN), what = cover ? `cover:${cover[2]}` : m?.[1] ?? "";
  const e = endpoints.find(x => x.number === endpoint);
  const number = typeof value === "number" && Number.isFinite(value) ? value : null;
  const percent = number === null ? null : clamp(number, 0, 100);
  const at = (cluster: string, command: string, fields?: Struct): MatterCommand => ({ endpoint, cluster, command, fields });
  const options = { optionsMask: { executeIfOff: true }, optionsOverride: { executeIfOff: true } };
  if (e) {
    if (what === "switch" && typeof value === "boolean") return at("onOff", value ? "on" : "off");
    if (what === "brightness" && percent !== null) return at("levelControl", "moveToLevelWithOnOff", { level: Math.max(1, Math.round(percent / 100 * (n(e.state("levelControl")?.maxLevel) ?? 254))), transitionTime: null, optionsMask: {}, optionsOverride: {} });
    if (what === "color_temperature" && number) return at("colorControl", "moveToColorTemperature", { colorTemperatureMireds: Math.round(1e6 / number), transitionTime: 0, ...options });
    if (what === "hue" && number !== null) return at("colorControl", "moveToHue", { hue: Math.round(clamp(number, 0, 360) / 360 * 254), direction: 0, transitionTime: 0, ...options });
    if (what === "saturation" && percent !== null) return at("colorControl", "moveToSaturation", { saturation: Math.round(percent / 100 * 254), transitionTime: 0, ...options });
    if (what === "cover:open") return at("windowCovering", "upOrOpen");
    if (what === "cover:close") return at("windowCovering", "downOrClose");
    if (what === "cover:stop") return at("windowCovering", "stopMotion");
    if (what === "cover:position" && percent !== null) return at("windowCovering", "goToLiftPercentage", { liftPercent100thsValue: Math.round((100 - percent) * 100) });
    if (what === "cover:slat" && percent !== null) return at("windowCovering", "goToTiltPercentage", { tiltPercent100thsValue: Math.round((100 - percent) * 100) });
    if (what === "lock") return at("doorLock", "lockDoor", {});
    if (what === "unlock") return at("doorLock", "unlockDoor", {});
    if (what === "heat_to" && number !== null) return { endpoint, cluster: "thermostat", write: { occupiedHeatingSetpoint: Math.round(number) } };
    if (what === "cool_to" && number !== null) return { endpoint, cluster: "thermostat", write: { occupiedCoolingSetpoint: Math.round(number) } };
    if (what === "thermostat_mode" && Number(value) in SYSTEM_MODES) return { endpoint, cluster: "thermostat", write: { systemMode: Number(value) } };
    if (what === "fan_mode" && Number(value) in FAN_MODES) return { endpoint, cluster: "fanControl", write: { fanMode: Number(value) } };
    if (what === "fan_speed" && percent !== null) return { endpoint, cluster: "fanControl", write: { percentSetting: Math.round(percent) } };
    if (what === "valve_open") return at("valveConfigurationAndControl", "open", {});
    if (what === "valve_close") return at("valveConfigurationAndControl", "close");
    if (["pause", "resume", "goHome"].includes(what)) return at("rvcOperationalState", what);
    if (what === "sys:test") return at("smokeCoAlarm", "selfTestRequest");
    if (what === "sys:identify") return at("identify", "identify", { identifyTime: 10 });
    if (what.startsWith("mode|")) {
      const cluster = what.slice(5), modes = list(e.state(cluster)?.supportedModes);
      if (modes.some(x => String(x.mode) === String(value))) return at(cluster, "changeToMode", { newMode: Number(value) });
    }
  }
  throw new Error("Unsupported action");
}
