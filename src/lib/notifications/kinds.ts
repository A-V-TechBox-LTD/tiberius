// What Tiberius tells by itself, each user choosing (Configuration → Settings → Notifications): only what stops working.
// Everything else is a flow with "Send a notification". No Node imports: the page and the server share it
export const KINDS = [
  { value: "offline", label: "A device goes offline", description: "It hasn't answered for 10 minutes" },
  { value: "integrations", label: "An integration disconnects", description: "It stopped answering or needs signing in" },
] as const;
export type Kind = (typeof KINDS)[number]["value"];
export type NotifyPrefs = Record<Kind, boolean>;

// Off until chosen
export function readPrefs(stored: string | null | undefined): NotifyPrefs {
  let raw: Partial<NotifyPrefs> = {};
  try { raw = stored ? JSON.parse(stored) : {}; } catch { /* a broken one means the defaults */ }
  return Object.fromEntries(KINDS.map(k => [k.value, raw[k.value] === true])) as NotifyPrefs;
}
