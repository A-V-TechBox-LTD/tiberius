// Finding a device or one of its values for a card: by what the person wants to see (WANTS), by words (searchRows), and
// what a device is called besides its name (modelText).
import { attentionOf, isLight, isNetworkClient, powerSwitchesOf } from "@/lib/integrations/state";
import { DEVICE_KINDS, formatPower, providerInfo, type Device, type DeviceControl, type DeviceKind, type Reading } from "@/lib/integrations/types";
import type { Area } from "@/lib/location/area-types";
import { entitiesOf, parseNumber, resolve, type DeviceEntry, type DeviceMap, type EntityOption } from "./entities";

export type Filter = (o: EntityOption) => boolean;
export interface Row { key: string; entry: DeviceEntry; options: EntityOption[]; found: boolean }   // found: by its entities, not the device (then only those are left)

// Network clients aren't offered for cards: only those in `kept`, that a card shows already
export const rowsOf = (devices: DeviceMap, filter: Filter, kept: string[] = []): Row[] =>
  Object.entries(devices).filter(([key, { device }]) => !isNetworkClient(device) || kept.includes(key)).map(([key, entry]) => ({ key, entry, options: entitiesOf(entry).filter(filter), found: false })).filter(x => x.options.length)
    .sort((a, b) => a.entry.device.name.localeCompare(b.entry.device.name));

// "Shelly EM Gen3", "Tuya · Smart Plug": the maker once, then the model; without a model, what kind of device it is
export function modelText({ integration, device }: DeviceEntry) {
  const maker = providerInfo(integration.provider)?.label ?? "", model = device.model ?? DEVICE_KINDS[device.kind];
  return maker.split(" ").some(w => model.toLowerCase().includes(w.toLowerCase())) ? model : `${maker} · ${model}`;
}

interface Part { reading?: Reading; control?: DeviceControl; unit: string; label: string }
export interface Want {
  key: string; name: string; icon: string;   // icon: a key of ICONS
  words: string;                              // what people call it: the search finds it by these too
  device?: (d: Device) => boolean;           // the devices it is about…
  entity?: (p: Part) => boolean;             // …or the values, whatever the device
}

const measured = (p: Part) => !!p.reading && p.reading.group !== "diagnostic";
const kinds = (...list: DeviceKind[]) => (d: Device) => list.includes(d.kind);

export const WANTS: Want[] = [
  { key: "power", name: "Power use", icon: "zap", words: "power use watts kilowatts energy consumption electricity usage kwh meter pm", entity: p => measured(p) && /^(m?W|k[Ww]|M?W|[kM]?[Ww]h)$/.test(p.unit) },
  { key: "lights", name: "Lights", icon: "lightbulb", words: "lights lamps bulbs lighting", device: d => isLight(d) },
  { key: "switches", name: "On and off", icon: "power", words: "switches plugs sockets outlets relays", device: d => ["switch", "plug", "display", "network", "other"].includes(d.kind) && powerSwitchesOf(d).length > 0 },
  { key: "climate", name: "Climate", icon: "thermometer", words: "climate temperature humidity degrees heating cooling thermostat air conditioner", entity: p => (measured(p) && (/^(°|℃|℉)/.test(p.unit) || (p.unit.startsWith("%") && /humid|moist/i.test(p.label)))) || (p.control?.type === "number" && /°|℃|℉/.test(p.unit)) },
  { key: "covers", name: "Blinds", icon: "blinds", words: "blinds shutters curtains covers garage gate awning", device: kinds("cover") },
  { key: "states", name: "Motion and doors", icon: "radar", words: "motion presence contact door window sensor leak smoke alarm", entity: p => measured(p) && !!p.reading!.track && attentionOf(p.reading!) !== null },
  { key: "cameras", name: "Cameras", icon: "cctv", words: "cameras video doorbell", device: kinds("camera") },
  { key: "displays", name: "Displays", icon: "tv", words: "displays wall display screen touch panel", device: kinds("display") },
  { key: "media", name: "Music and players", icon: "music", words: "music media players speakers volume song", device: kinds("media") },
  { key: "vacuums", name: "Vacuums", icon: "bot", words: "vacuums robot cleaner cleaning", device: kinds("vacuum") },
  { key: "remotes", name: "Remotes", icon: "radio", words: "remotes infrared ir", device: kinds("remote") },
  { key: "network", name: "Network", icon: "router", words: "network internet wifi wi-fi router switch access point unifi", device: kinds("network") },
  { key: "batteries", name: "Batteries", icon: "battery", words: "batteries battery charge", entity: p => !!p.reading && /battery/i.test(p.label) && p.unit.startsWith("%") },
];

function partOf({ device }: DeviceEntry, o: EntityOption): Part {
  const reading = o.ref.reading ? device.readings.find(r => r.key === o.ref.reading) : undefined;
  const control = o.ref.control ? device.controls.find(c => c.key === o.ref.control) : undefined;
  return { reading, control, label: o.label, unit: reading ? parseNumber(reading.value).unit : control?.type === "number" ? control.unit ?? "" : "" };
}

// The device's values that answer the want; null when it has nothing to do with it
export function wanted(x: Row, w: Want): EntityOption[] | null {
  if (w.device) return w.device(x.entry.device) ? [] : null;
  const list = x.options.filter(o => o.kind !== "device" && w.entity!(partOf(x.entry, o)));
  return list.length ? list : null;
}

// What a device says now beside its name in a list: its values for the want, else its state with its power
export function valueText({ integration, device }: DeviceEntry, matches: EntityOption[], devices: DeviceMap) {
  if (!device.online) return "Offline";
  const watts = device.power === undefined ? null : formatPower(device.power);
  const now = matches.map(o => ({ o, r: resolve(o.ref, devices) }));
  if (watts && now.some(({ r }) => /^k?W$/.test(r.unit))) return watts;
  if (now.length) return now.slice(0, 2).map(({ r }) => r.state).join(" · ");
  const r = resolve({ integrationId: integration.id, deviceId: device.id }, devices);
  return watts && r.on !== null ? `${r.state} · ${watts}` : r.state;
}

const areasBy = (areas: Area[]) => new Map(areas.flatMap(a => a.devices.map(k => [k, a] as const)));
// A short word ("em", "pm") only at the start of a word, or it is found in "temperature"
const says = (text: string, w: string) => w.length > 2 ? text.includes(w) : new RegExp(`(?<![\\p{L}])${w.replace(/[^\p{L}\p{N}]/gu, "\\$&")}`, "u").test(text);

// By device, maker, model, kind, integration, area or what it is used for; or by its values, their names and what they
// measure ("watts"). When no device has every word, those with the most of them.
export function searchRows(all: Row[], areas: Area[], query: string): Row[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean), areaOf = areasBy(areas);
  if (!words.length) return all;
  const texts = all.map(x => {
    const { device, integration } = x.entry;
    const uses = WANTS.filter(w => w.device?.(device)).map(w => w.words);
    const code = device.details.find(d => d.label === "Model")?.value ?? "";
    return [device.name, modelText(x.entry), code, DEVICE_KINDS[device.kind], integration.name, areaOf.get(x.key)?.name ?? "", ...uses].join(" ").toLowerCase();
  });
  const full = all.flatMap((x, n): Row[] => {
    if (words.every(w => says(texts[n], w))) return [x];
    const left = words.filter(w => !says(texts[n], w));   // the words the device doesn't have, one of its values must
    const options = x.options.filter(o => {
      if (o.kind === "device") return false;
      const p = partOf(x.entry, o), label = o.label.toLowerCase();
      const uses = WANTS.filter(w => w.entity?.(p)).map(w => w.words).join(" ");
      return left.every(w => says(label, w) || says(uses, w));
    });
    return options.length ? [{ ...x, options, found: true }] : [];
  });
  if (full.length || words.length === 1) return full;
  const scores = texts.map(t => words.filter(w => says(t, w)).length), best = Math.max(0, ...scores);
  return best ? all.filter((_, n) => scores[n] === best) : [];
}
