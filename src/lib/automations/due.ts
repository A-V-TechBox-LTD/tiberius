// Which When cards a minute starts: times of day, intervals and the sun, in the configured timezone
import { calendarDateIn, clockIn } from "@/lib/datetime";
import type { SunOf } from "./sun";

const MINUTE = 60_000;

// The times of day that come up in this minute. Usually one; when the clocks go forward, the skipped ones too. When they
// go back, the hour that comes again is `repeated`: times of day already had their turn, intervals go on.
export function clockDue(minute: number, timezone: string): { weekday: number; minutes: number[]; repeated: boolean } {
  const at = (m: number) => clockIn(new Date(m * MINUTE), timezone);
  const now = at(minute), before = at(minute - 1);
  const repeated = [30, 60].some(back => { const c = at(minute - back); return c.weekday === now.weekday && c.minutes === now.minutes; });
  const from = before.weekday !== now.weekday ? 0 : before.minutes < now.minutes ? before.minutes + 1 : now.minutes;
  return { weekday: now.weekday, minutes: Array.from({ length: now.minutes - from + 1 }, (_, n) => from + n), repeated };
}

// Whether a When card starts in this minute; false for the cards time doesn't start.
// sun: Home's sunrise and sunset (homeSun); null: Home isn't set
export function isDue(c: { type: string; params: Record<string, unknown> }, minute: number, timezone: string, sun: SunOf | null): boolean {
  const p = c.params;
  if (c.type === "time") {
    const { weekday, minutes, repeated } = clockDue(minute, timezone), days = p.days as number[];
    return !repeated && minutes.includes(p.at as number) && (!days.length || days.includes(weekday));
  }
  if (c.type === "interval") {
    const { minutes, repeated } = clockDue(minute, timezone), every = p.minutes as number;
    return (!repeated || every < 60) && minutes.some(m => m % every === 0);
  }
  if (c.type === "sun" && sun) {
    // With minutes before or after, yesterday's sunset or tomorrow's sunrise can come up today
    const today = calendarDateIn(new Date(minute * MINUTE), timezone);
    return [-1, 0, 1].some(day => {
      const s = sun(calendarDateIn(new Date(Date.UTC(today.y, today.m - 1, today.d + day, 12)), "UTC"));
      return typeof s === "object" && Math.floor((p.event === "sunrise" ? s.sunrise : s.sunset).getTime() / MINUTE) + (p.offset as number) === minute;
    });
  }
  return false;
}
