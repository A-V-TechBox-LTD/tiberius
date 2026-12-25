// What Tiberius can notify about, each user choosing their own (Configuration → Settings → Notifications). No Node imports:
// the page and the server share it
export const KINDS = [
  { value: "flows", group: "home", label: "Flows", description: "When a flow sends a notification" },
  { value: "alarms", group: "home", label: "Alarms", description: "Smoke, gas, a water leak or overheating" },
  { value: "people", group: "home", label: "People", description: "Someone else arrives at or leaves a zone" },
  { value: "doors", group: "home", label: "Doors left open", description: "A door or window stays open" },
  { value: "offline", group: "devices", label: "Device offline", description: "It hasn't answered for 10 minutes" },
  { value: "battery", group: "devices", label: "Low battery", description: "15 % or less" },
  { value: "problems", group: "devices", label: "Device problem", description: "It reports a fault, such as a stuck vacuum" },
  { value: "integrations", group: "devices", label: "Integration problem", description: "It stopped answering or needs a new sign-in" },
] as const;
export type Kind = (typeof KINDS)[number]["value"];

export const DOOR_MINUTES = [5, 10, 30, 60] as const;

// quiet: minutes since midnight, in the Settings timezone
export interface NotifyPrefs { on: Record<Kind, boolean>; doorMinutes: number; quiet: { on: boolean; from: number; to: number } }

export const DEFAULT_PREFS: NotifyPrefs = {
  on: { flows: true, alarms: true, people: false, doors: false, offline: false, battery: false, problems: false, integrations: false },
  doorMinutes: 10,
  quiet: { on: false, from: 23 * 60, to: 7 * 60 },
};

// Anything missing (a kind added later) has its default
export function readPrefs(stored: string | null | undefined): NotifyPrefs {
  let raw: Partial<NotifyPrefs> = {};
  try { raw = stored ? JSON.parse(stored) : {}; } catch { /* a broken one means the defaults */ }
  return { ...DEFAULT_PREFS, ...raw, on: { ...DEFAULT_PREFS.on, ...raw.on }, quiet: { ...DEFAULT_PREFS.quiet, ...raw.quiet } };
}

// Whether a time of day is in the quiet hours, which may go past midnight
export const isQuiet = ({ quiet: { on, from, to } }: NotifyPrefs, minutes: number) =>
  on && from !== to && (from < to ? minutes >= from && minutes < to : minutes >= from || minutes < to);
