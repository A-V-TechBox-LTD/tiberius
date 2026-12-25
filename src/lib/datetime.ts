// Browser-safe date/time formatting driven by Settings → Timezone.
// The ONLY place dates and times are formatted, parsed from user input, or read in a timezone
// (enforced at build time by scripts/check-datetime.mjs). Two kinds of value:
// - instants (Date / timestamp): shown in the configured timezone via formatDate / formatTime / formatDateTime;
// - calendar dates (no time, e.g. an expiry date): a CalendarDate, shown and typed in the configured date format.

export const DATE_FORMATS = ["DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD", "DD MMM YYYY", "MMM DD, YYYY"] as const;
export const TIME_FORMATS = ["24h", "12h"] as const;

export type DateFormat = typeof DATE_FORMATS[number];
export type TimeFormat = typeof TIME_FORMATS[number];
export interface DateTimePrefs { timezone: string; dateFormat: DateFormat; timeFormat: TimeFormat }

export const DEFAULT_DATETIME: DateTimePrefs = { timezone: "UTC", dateFormat: "DD/MM/YYYY", timeFormat: "24h" };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function parts(value: Date | string, timezone: string) {
  const date = typeof value === "string" ? new Date(value) : value;
  const opts: Intl.DateTimeFormatOptions = { year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23" };
  let fmt: Intl.DateTimeFormat;
  try { fmt = new Intl.DateTimeFormat("en-US", { ...opts, timeZone: timezone }); }
  catch { fmt = new Intl.DateTimeFormat("en-US", { ...opts, timeZone: "UTC" }); }
  const p = Object.fromEntries(fmt.formatToParts(date).map(x => [x.type, x.value]));
  return { y: p.year, mo: Number(p.month), d: Number(p.day), h: Number(p.hour) % 24, mi: p.minute };
}

// The browser's own timezone name (information about a phone, never used to show a time)
export const browserTimezone = () => new Intl.DateTimeFormat().resolvedOptions().timeZone;
export const isTimezone = (name: string) => { try { new Intl.DateTimeFormat("en-US", { timeZone: name }); return true; } catch { return false; } };

const pad = (n: number) => String(n).padStart(2, "0");

function applyDateFormat(y: number, mo: number, d: number, format: DateFormat): string {
  return format
    .replace("YYYY", String(y))
    .replace("MMM", MONTHS[mo - 1])
    .replace("MM", pad(mo))
    .replace("DD", pad(d));
}

export function formatDate(value: Date | string, prefs: DateTimePrefs): string {
  const { y, mo, d } = parts(value, prefs.timezone);
  return applyDateFormat(Number(y), mo, d, prefs.dateFormat);
}

export function formatTime(value: Date | string, prefs: DateTimePrefs): string {
  const { h, mi } = parts(value, prefs.timezone);
  return prefs.timeFormat === "24h" ? `${pad(h)}:${mi}` : `${h % 12 || 12}:${mi} ${h >= 12 ? "PM" : "AM"}`;
}

// A wall clock's time, with seconds when asked; the 12-hour form gives its AM/PM apart (shown smaller)
export function formatClock(value: Date | string, prefs: DateTimePrefs, seconds = false): { time: string; suffix: string } {
  const date = typeof value === "string" ? new Date(value) : value;
  const { h, mi } = parts(date, prefs.timezone);
  const s = seconds ? `:${pad(date.getUTCSeconds())}` : "";
  return prefs.timeFormat === "24h" ? { time: `${pad(h)}:${mi}${s}`, suffix: "" } : { time: `${h % 12 || 12}:${mi}${s}`, suffix: h >= 12 ? "PM" : "AM" };
}

// The day of the week in the configured timezone ("Monday"), e.g. above the date on a wall clock
export function formatWeekday(value: Date | string, prefs: DateTimePrefs): string {
  const date = typeof value === "string" ? new Date(value) : value;
  try { return new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: prefs.timezone }).format(date); }
  catch { return new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" }).format(date); }
}

export function formatDateTime(value: Date | string, prefs: DateTimePrefs): string {
  return `${formatDate(value, prefs)} ${formatTime(value, prefs)}`;
}

// Recent instants in lists: the time alone when it is today in the configured timezone, else date and time
export function formatRecent(value: Date | string, prefs: DateTimePrefs, now: Date = new Date()): string {
  const a = parts(value, prefs.timezone), b = parts(now, prefs.timezone);
  return a.y === b.y && a.mo === b.mo && a.d === b.d ? formatTime(value, prefs) : formatDateTime(value, prefs);
}

// ── Instants in the configured timezone ─────────────────────────────────────

// The calendar day an instant falls on in the configured timezone
export function calendarDateIn(value: Date, timezone: string): CalendarDate {
  const { y, mo, d } = parts(value, timezone);
  return { y: Number(y), m: mo, d };
}

// Minutes since midnight (0–1439) and day of the week (0 Monday … 6 Sunday) in the configured timezone: when flows run
export function clockIn(value: Date, timezone: string): { minutes: number; weekday: number } {
  const { y, mo, d, h, mi } = parts(value, timezone);
  return { minutes: h * 60 + Number(mi), weekday: (new Date(Date.UTC(Number(y), mo - 1, d)).getUTCDay() + 6) % 7 };
}

// A time of day (minutes since midnight) in the configured time format: "07:30" or "7:30 AM"
export function formatTimeOfDay(minutes: number, prefs: DateTimePrefs): string {
  const h = Math.floor(minutes / 60) % 24, mi = pad(minutes % 60);
  return prefs.timeFormat === "24h" ? `${pad(h)}:${mi}` : `${h % 12 || 12}:${mi} ${h >= 12 ? "PM" : "AM"}`;
}

// A typed time of day ("7:30", "07:30", "7:30 pm", "19.30") → minutes since midnight; null when it isn't one
export function parseTimeOfDay(text: string): number | null {
  const m = text.trim().match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?$/i);
  if (!m) return null;
  let h = Number(m[1]);
  const mi = Number(m[2] ?? 0);
  const half = m[3]?.[0].toLowerCase();
  if (mi > 59 || (half ? h < 1 || h > 12 : h > 23)) return null;
  if (half) h = (h % 12) + (half === "p" ? 12 : 0);
  return h * 60 + mi;
}

// ── Calendar dates (no time of day, no timezone) ─────────────────────────────

export interface CalendarDate { y: number; m: number; d: number }

function validDate(y: number, m: number, d: number): CalendarDate | null {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? { y, m, d } : null;
}

export function formatCalendarDate(date: CalendarDate, prefs: DateTimePrefs): string {
  return applyDateFormat(date.y, date.m, date.d, prefs.dateFormat);
}

// Parse what a person typed, in the configured date format. Separators are flexible (/ - . space ,),
// month names (for the MMM formats) are matched case-insensitively. Impossible dates (31/02) are rejected.
export function parseCalendarDate(text: string, format: DateFormat): CalendarDate | null {
  const tokens = text.trim().split(/[\s/.,-]+/).filter(Boolean);
  const order = format.split(/[\s/.,-]+/).filter(Boolean);
  if (tokens.length !== 3 || order.length !== 3) return null;
  let y = NaN, m = NaN, d = NaN;
  order.forEach((part, i) => {
    const t = tokens[i];
    if (part === "YYYY") y = /^\d{4}$/.test(t) ? Number(t) : NaN;
    else if (part === "DD") d = /^\d{1,2}$/.test(t) ? Number(t) : NaN;
    else if (part === "MM") m = /^\d{1,2}$/.test(t) ? Number(t) : NaN;
    else if (part === "MMM") m = MONTHS.findIndex(n => n.toLowerCase() === t.slice(0, 3).toLowerCase()) + 1 || NaN;
  });
  return Number.isNaN(y + m + d) ? null : validDate(y, m, d);
}

// Days from one calendar date to another (negative when `to` is earlier)
export function daysBetween(from: CalendarDate, to: CalendarDate): number {
  return Math.round((Date.UTC(to.y, to.m - 1, to.d) - Date.UTC(from.y, from.m - 1, from.d)) / 86_400_000);
}

// ── Storage format ──────────────────────────────────────────────────────────
// Calendar dates are stored (and set through env vars, e.g. TIBERIUS_M365_EXPIRY_DATE) as dd-mm-yyyy.
// That format is for storage only: never show it, convert with formatCalendarDate / parseCalendarDate.

export function parseStoredDate(value: string): CalendarDate | null {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(value.trim());
  return m ? validDate(Number(m[3]), Number(m[2]), Number(m[1])) : null;
}

export function toStoredDate(date: CalendarDate): string {
  return `${pad(date.d)}-${pad(date.m)}-${date.y}`;
}

// A length of time, not a moment (a song's position and length): "3:07", "1:02:03". The same in every setting
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), r = s % 60;
  return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(r).padStart(2, "0")}`;
}
