// Weather at Home, from Open-Meteo (free for a home, no account and no key; only the Home zone's rounded position is
// sent). One device: the weather now, today's rain, the sun, and the next days for the forecast cards.
import { calendarDateIn, formatTime, type CalendarDate } from "@/lib/datetime";
import { getDateTimePrefs } from "@/lib/datetime-server";
import { getHome } from "@/lib/location/zones";
import type { Zone } from "@/lib/location/zone-types";
import { shared } from "@/lib/shared";
import { sunTimes, type Sun, type SunOf } from "@/lib/automations/sun";
import { devices, knownDevices, type PushEmit } from "./hub";
import { listIntegrations, type Integration } from "./store";
import type { Device, Reading, Weather } from "./types";
import { weatherText } from "./weather-codes";
import { fetchAgain } from "./again";

interface Day { date: string; code: number; max: number; min: number; rain: number | null; amount: number | null; uv: number | null; sun: Sun | null }
interface Forecast {
  at: number;
  place: string;                // the position it is for
  timezone: string;             // Home's, which its days follow
  now: { temperature: number; feels: number; humidity: number; clouds: number; wind: number; gusts: number; pressure: number; code: number; day: boolean };
  days: Day[];
}

const FRESH = 5 * 60_000;       // the service has new values every 15 minutes: pages opened one after the other share a read
const LATE = 20 * 60_000;       // a read every 15 minutes that didn't come: tried again each minute
const state = shared("weather", () => ({ latest: null as Forecast | null, reading: null as Promise<Forecast> | null }));

const rounded = (n: number) => Math.round(n * 100) / 100;
const placeOf = (home: Zone) => `${rounded(home.latitude)},${rounded(home.longitude)}`;
const two = (n: number) => String(n).padStart(2, "0");
const dateOf = (d: CalendarDate) => `${d.y}-${two(d.m)}-${two(d.d)}`;

async function fetchForecast(home: Zone): Promise<Forecast> {
  const q = new URLSearchParams({
    latitude: String(rounded(home.latitude)), longitude: String(rounded(home.longitude)), timezone: "auto", timeformat: "unixtime", forecast_days: "7",
    current: "temperature_2m,apparent_temperature,relative_humidity_2m,cloud_cover,wind_speed_10m,wind_gusts_10m,pressure_msl,weather_code,is_day",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_sum,precipitation_probability_max",
  });
  const res = await fetchAgain(`https://api.open-meteo.com/v1/forecast?${q}`, { headers: { "User-Agent": "Tiberius" } }, { wait: 10_000 })
    .catch(() => { throw new Error("Open-Meteo, the forecast service, didn't answer"); });
  if (!res.ok) throw new Error(`Open-Meteo, the forecast service, answered ${res.status}`);
  const j = await res.json() as { timezone: string; current: Record<string, number>; daily: Record<string, (number | null)[]> };
  const { current: c, daily } = j;
  return {
    at: Date.now(), place: placeOf(home), timezone: j.timezone,
    now: {
      temperature: c.temperature_2m, feels: c.apparent_temperature, humidity: c.relative_humidity_2m, clouds: c.cloud_cover, wind: c.wind_speed_10m,
      gusts: c.wind_gusts_10m, pressure: c.pressure_msl, code: c.weather_code, day: c.is_day === 1,
    },
    // A day starts at Home's midnight; its noon is that day also when the clocks change
    days: daily.time.map((start, n): Day => ({
      date: dateOf(calendarDateIn(new Date((start! + 12 * 3600) * 1000), j.timezone)),
      code: daily.weather_code[n]!, max: daily.temperature_2m_max[n]!, min: daily.temperature_2m_min[n]!,
      rain: daily.precipitation_probability_max[n], amount: daily.precipitation_sum[n], uv: daily.uv_index_max[n],
      sun: sunIn(start!, daily.sunrise[n], daily.sunset[n]),
    })),
  };
}

// Where the sun doesn't rise or set that day the service has no usable times: null, and our own calculation says which
function sunIn(start: number, sunrise: number | null, sunset: number | null): Sun | null {
  if (!sunrise || !sunset || sunset <= sunrise || Math.abs(sunrise - start) > 36 * 3600 || Math.abs(sunset - start) > 36 * 3600) return null;
  return { sunrise: new Date(sunrise * 1000), sunset: new Date(sunset * 1000) };
}

async function forecast(home: Zone, again: boolean): Promise<Forecast> {
  const f = state.latest;
  if (f && !again && f.place === placeOf(home) && Date.now() - f.at < FRESH) return f;
  const under = await state.reading?.catch(() => null);   // one at a time; asked for the same place: that one's answer
  if (under?.place === placeOf(home)) return under;
  const reading = fetchForecast(home);
  state.reading = reading;
  try { return state.latest = await reading; }
  finally { if (state.reading === reading) state.reading = null; }
}

// Sunrise and sunset at Home for a day: the weather's, and our own calculation for a day it doesn't have (not added, no
// internet for a week, yesterday). null: Home isn't set
function sunAt(home: Zone): SunOf {
  const f = state.latest?.place === placeOf(home) ? state.latest : null;
  return day => f?.days.find(d => d.date === dateOf(day))?.sun ?? sunTimes(day, home.latitude, home.longitude);
}
export async function homeSun(): Promise<SunOf | null> {
  const home = await getHome();
  return home && sunAt(home);
}

async function deviceOf(i: Integration, f: Forecast, home: Zone): Promise<Device> {
  const prefs = await getDateTimePrefs();
  const now = new Date(), today = calendarDateIn(now, f.timezone);
  const days = f.days.filter(d => d.date >= dateOf(today));   // a forecast from before midnight
  const first = days[0]?.date === dateOf(today) ? days[0] : undefined;
  const sun = sunAt(home)(today);
  const up = typeof sun === "object" ? now >= sun.sunrise && now < sun.sunset : sun === "day";
  const n = f.now;
  // quiet: "Clear" or a UV index of 3 is nothing to look into
  const row = (key: string, label: string, value: string): Reading => ({ key, label, value, group: "sensor", quiet: true });
  const some = (key: string, label: string, value: number | null | undefined, unit = "") => value === null || value === undefined ? [] : [row(key, label, `${Math.round(value * 10) / 10}${unit}`)];
  return {
    id: "weather", name: i.name, model: "Open-Meteo", kind: "sensor", online: true, via: "cloud", controls: [],
    readings: [
      row("now", "Now", weatherText(n.code)),
      ...some("temperature", "Temperature", n.temperature, " °C"), ...some("feels", "Feels like", n.feels, " °C"), ...some("humidity", "Humidity", n.humidity, " %"),
      ...some("rain", "Rain today", first?.rain, " %"), ...some("rain_amount", "Rain amount", first?.amount, " mm"),
      ...some("wind", "Wind", Math.round(n.wind), " km/h"), ...some("gusts", "Gusts", Math.round(n.gusts), " km/h"), ...some("uv", "UV index", first?.uv),
      ...some("clouds", "Clouds", n.clouds, " %"), ...some("pressure", "Pressure", Math.round(n.pressure), " hPa"),
      ...(typeof sun === "object" ? [row("sunrise", "Sunrise", formatTime(sun.sunrise, prefs)), row("sunset", "Sunset", formatTime(sun.sunset, prefs))] : []),
      { ...row("sun", "Sun", up ? "Up" : "Down"), track: true },
    ],
    details: [{ label: "Source", value: "Open-Meteo, no account needed" }, { label: "Place", value: `${home.name} (zone)` }],
    weather: {
      now: { temperature: n.temperature, code: n.code, humidity: n.humidity, wind: n.wind, day: up },
      days: days.map(({ date, code, max, min, rain }) => ({ date, code, max, min, rain })),
    },
  };
}

export const NO_HOME = "Set Home in Location → Zones first: the weather is for there";

// again: asked for by hand (Check), so not from a read of a moment ago
export async function listWeather(i: Integration, again: boolean): Promise<Device[]> {
  const home = await getHome();
  if (!home) throw new Error(NO_HOME);
  return [await deviceOf(i, await forecast(home, again), home)];
}

// Between the reads: the sun goes up or down and a new day starts on the minute, also without internet; Home moved, or a
// read that didn't come, is read again
export function watchWeather(i: Integration, emit: PushEmit): () => void {
  const tick = async () => {
    const home = await getHome(), f = state.latest;
    if (!home || !f || f.place !== placeOf(home) || Date.now() - f.at > LATE) emit.changed();
    if (!home || f?.place !== placeOf(home)) return;
    const is = devices(i.id)?.devices[0], now = await deviceOf(i, f, home);
    if (is && JSON.stringify(is.readings) !== JSON.stringify(now.readings)) emit.devices([now]);
  };
  const timer = setInterval(() => { tick().catch(() => {}); }, 60_000);   // the database didn't answer: the next minute
  return () => clearInterval(timer);
}

// For the forecast cards. null: the Weather integration isn't added
export async function homeWeather(): Promise<Weather | null> {
  const known = knownDevices().find(d => d.weather)?.weather;
  if (known) return known;
  const i = (await listIntegrations()).find(x => x.config.provider === "weather");
  if (!i) return null;
  throw new Error(devices(i.id)?.error ?? "Reading the forecast…");
}
