import assert from "node:assert/strict";
import { test } from "node:test";
import { clockDue, isDue } from "@/lib/automations/due";
import { sunTimes } from "@/lib/automations/sun";
import { calendarDateIn, formatDateTime, parseCalendarDate, parseTimeOfDay } from "@/lib/datetime";

const ZONE = "Europe/London";
const minuteOf = (iso: string) => Date.parse(iso) / 60_000;
const time = (at: number, days: number[] = []) => ({ type: "time", params: { at, days } });

test("a time of day is typed in either way, and one that doesn't exist is refused", () => {
  assert.equal(parseTimeOfDay("07:30"), 450);
  assert.equal(parseTimeOfDay("7:30 pm"), 1170);
  assert.equal(parseTimeOfDay("25:00"), null);
  assert.equal(parseTimeOfDay("12:60"), null);
});

test("dates follow the settings", () => {
  assert.equal(formatDateTime("2026-07-01T22:30:00Z", { timezone: ZONE, dateFormat: "DD/MM/YYYY", timeFormat: "24h" }), "01/07/2026 23:30");
  assert.deepEqual(parseCalendarDate("31/12/2026", "DD/MM/YYYY"), { y: 2026, m: 12, d: 31 });
  assert.equal(parseCalendarDate("31/02/2026", "DD/MM/YYYY"), null);
  assert.deepEqual(calendarDateIn(new Date("2026-07-01T23:30:00Z"), ZONE), { y: 2026, m: 7, d: 2 });
});

test("a flow's time comes up once a day, on its days", () => {
  const monday = minuteOf("2026-06-01T07:00:00Z");   // 08:00 in London
  assert.equal(isDue(time(480), monday, ZONE, null), true);
  assert.equal(isDue(time(480), monday + 1, ZONE, null), false);
  assert.equal(isDue(time(480, [0]), monday, ZONE, null), true);
  assert.equal(isDue(time(480, [1]), monday, ZONE, null), false);
});

test("the clock change neither skips a time nor runs it twice", () => {
  // 29 March 2026, 01:00 → 02:00: 01:30 comes up right after the jump
  assert.equal(isDue(time(90), minuteOf("2026-03-29T01:00:00Z"), ZONE, null), true);
  // 25 October 2026, 02:00 → 01:00: 01:30 comes twice
  assert.equal(isDue(time(90), minuteOf("2026-10-25T00:30:00Z"), ZONE, null), true);
  assert.equal(isDue(time(90), minuteOf("2026-10-25T01:30:00Z"), ZONE, null), false);
  assert.equal(clockDue(minuteOf("2026-10-25T01:30:00Z"), ZONE).repeated, true);
});

test("sunrise and sunset", () => {
  const day = sunTimes({ y: 2026, m: 6, d: 21 }, 51.48, 0);
  assert.ok(typeof day === "object");
  assert.ok(Math.abs(day.sunrise.getTime() - Date.parse("2026-06-21T03:43:00Z")) < 5 * 60_000, day.sunrise.toISOString());
  assert.ok(Math.abs(day.sunset.getTime() - Date.parse("2026-06-21T20:21:00Z")) < 5 * 60_000, day.sunset.toISOString());
  assert.equal(sunTimes({ y: 2026, m: 6, d: 21 }, 78, 15), "day");
  assert.equal(sunTimes({ y: 2026, m: 12, d: 21 }, 78, 15), "night");
});
