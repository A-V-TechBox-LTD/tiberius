// Sunrise and sunset for a day and a place (the sunrise equation, as NOAA gives it; within about a minute).
// "day" or "night": the sun doesn't rise or set that day (polar day or night)
import type { CalendarDate } from "@/lib/datetime";

const rad = Math.PI / 180;

export type Sun = { sunrise: Date; sunset: Date } | "day" | "night";
export type SunOf = (day: CalendarDate) => Sun;

export function sunTimes(day: CalendarDate, latitude: number, longitude: number): Sun {
  const julian = Date.UTC(day.y, day.m - 1, day.d, 12) / 86_400_000 + 2440587.5;
  const n = Math.round(julian - 2451545.0 + 0.0008);
  const mean = n - longitude / 360;
  const anomaly = (357.5291 + 0.98560028 * mean) % 360;
  const centre = 1.9148 * Math.sin(anomaly * rad) + 0.02 * Math.sin(2 * anomaly * rad) + 0.0003 * Math.sin(3 * anomaly * rad);
  const ecliptic = (anomaly + centre + 180 + 102.9372) % 360;
  const transit = 2451545.0 + mean + 0.0053 * Math.sin(anomaly * rad) - 0.0069 * Math.sin(2 * ecliptic * rad);
  const declination = Math.asin(Math.sin(ecliptic * rad) * Math.sin(23.4397 * rad));
  const cosHour = (Math.sin(-0.833 * rad) - Math.sin(latitude * rad) * Math.sin(declination)) / (Math.cos(latitude * rad) * Math.cos(declination));
  if (cosHour < -1) return "day";
  if (cosHour > 1) return "night";
  const hour = Math.acos(cosHour) / rad / 360;
  const toDate = (j: number) => new Date(Math.round((j - 2440587.5) * 86_400_000));
  return { sunrise: toDate(transit - hour), sunset: toDate(transit + hour) };
}
