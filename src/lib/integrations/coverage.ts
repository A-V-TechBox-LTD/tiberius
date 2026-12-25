import type { Device, DeviceReport } from "./types";

// Nothing a device says disappears silently. The code that turns a platform's answer into controls and readings reads
// it through tracked(): what it never looked at is listed on the device's page as it came ("Everything else it
// reports"), so a value a new firmware or model adds shows by itself, before Tiberius knows what it means. What was
// asked and not answered is listed there too, with the reason.

type Row = DeviceReport["more"][number];

// Never shown, whatever the platform: secrets, accounts, network names, command lines (they carry stream passwords)
const SECRET = /pass|pwd|token|secret|cookie|key$|user|mail|ssid|(^|[^l])uid|cmdline/i;
const LONGEST = 120;

// left: what was never read; used: whether one value was
export interface Tracked<T> { value: T; left: () => Row[]; used: (...path: string[]) => boolean }

export function tracked<T>(raw: T, { prefix = "", ignore }: { prefix?: string; ignore?: RegExp } = {}): Tracked<T> {
  const read = new Set<string>();
  const seen = new Map<string, unknown>();
  const at = (path: string[]) => path.join("\n");
  const wrap = (value: unknown, path: string[]): unknown => {
    if (!value || typeof value !== "object") return value;
    const key = at(path);
    if (!seen.has(key)) {
      seen.set(key, new Proxy(value, {
        get(target, name) {
          const v = Reflect.get(target, name) as unknown;
          if (typeof name === "symbol" || typeof v === "function" || !Object.hasOwn(target, name)) return v;
          const next = [...path, name];
          if (v && typeof v === "object") return wrap(v, next);
          read.add(at(next));
          return v;
        },
      }));
    }
    return seen.get(key);
  };
  const left = () => {
    const rows: Row[] = [];
    // names: the path in words; items of a list are numbered from 1, a list of one isn't
    const walk = (value: unknown, path: string[], names: string[]) => {
      if (path.length && (SECRET.test(path[path.length - 1]) || ignore?.test(path.join(".")))) return;
      if (!value || typeof value !== "object") {
        const row = read.has(at(path)) ? null : shown(value);
        if (row !== null) rows.push({ label: labelOf(prefix, names), value: row });
        return;
      }
      const entries = Object.entries(value);
      // A list of plain values is one row
      if (Array.isArray(value) && value.every(v => !v || typeof v !== "object")) {
        const row = entries.some(([n]) => read.has(at([...path, n]))) || !value.length ? null : shown(value.join(", "));
        if (row !== null) rows.push({ label: labelOf(prefix, names), value: row });
        return;
      }
      entries.forEach(([name, v], n) => walk(v, [...path, name], Array.isArray(value) ? (value.length > 1 ? [...names, String(n + 1)] : names) : [...names, name]));
    };
    walk(raw, [], []);
    return rows;
  };
  return { value: wrap(raw, []) as T, left, used: (...path) => read.has(at(path)) };
}

// A value as it came; one that carries a login (rtsp://user:password@…) is not shown
function shown(value: unknown): string | null {
  const text = typeof value === "boolean" ? (value ? "Yes" : "No") : value === null || value === undefined || value === "" ? "—" : String(value);
  if (/:\/\/[^/\s]*@/.test(text)) return null;
  return text.length > LONGEST ? `${text.slice(0, LONGEST)}…` : text;
}

// "switch:0", "aenergy", "by_minute" → "Switch 0 aenergy by minute"; "antiFlicker" → "Anti flicker"
export function labelOf(prefix: string, path: string[]) {
  const words = [prefix, ...path].join(" ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_:.\s]+/g, " ").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// ── Reports ──
// Only the device's own page shows its report, so it is kept apart from the devices: the hub compares, stores and
// pushes devices many times a minute, and a clock or a counter in a report is not a change worth telling anyone.

const reports = ((globalThis as { __tiberiusReports?: Map<string, DeviceReport> }).__tiberiusReports ??= new Map());

export function keepReports(integrationId: number, devices: Device[]): Device[] {
  return devices.map(d => {
    const { report, ...device } = d;
    if (report) reports.set(`${integrationId}:${d.id}`, report);
    return report ? device : d;
  });
}
export const reportOf = (integrationId: number, deviceId: string) => reports.get(`${integrationId}:${deviceId}`);
export function forgetReports(integrationId: number) {
  for (const key of reports.keys()) if (key.startsWith(`${integrationId}:`)) reports.delete(key);
}
