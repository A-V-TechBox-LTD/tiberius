// Human-readable audit log lines and the Audit page's filter choices, shared by the page and its API

// Event-type filter. The SQL for each lives in the audit API; "Other" is anything none of them match.
export const AUDIT_CATEGORIES = [
  { value: "signin", label: "Sign-ins" },
  { value: "users", label: "Users" },
  { value: "groups", label: "Groups" },
  { value: "settings", label: "Settings" },
  { value: "notifications", label: "Notifications" },
  { value: "other", label: "Other" },
] as const;
export type AuditCategory = (typeof AUDIT_CATEGORIES)[number]["value"];

// Time filter: windows back from now, so they never depend on a timezone
export const AUDIT_PERIODS = [
  { value: "24h", label: "Last 24 hours", hours: 24 },
  { value: "7d", label: "Last 7 days", hours: 24 * 7 },
  { value: "30d", label: "Last 30 days", hours: 24 * 30 },
  { value: "90d", label: "Last 90 days", hours: 24 * 90 },
] as const;

export function formatAuditEvent(action: string, resource: string, detail: string | null): string {
  const d = detail ?? "";

  if (action === "login" && resource === "auth") return "Logged in";
  if (action === "update" && resource === "webapp") return d ? `Updated webapp settings: ${d}` : "Updated webapp settings";

  if (action === "create" && resource === "user") {
    if (d.startsWith("azure_add")) {
      const count = d.match(/count=(\d+)/)?.[1] ?? "?";
      const emails = d.match(/emails=(.+)/)?.[1];
      return `Added ${count} user${count !== "1" ? "s" : ""} from Entra ID${emails ? `: ${emails}` : ""}`;
    }
    const name = d.match(/displayName=([^;]+)/)?.[1];
    const email = d.match(/email=([^;]+)/)?.[1] ?? d.match(/username=([^;]+)/)?.[1];
    return `Created user${name ? ` ${name}` : ""}${email ? ` (${email})` : ""}`;
  }

  if (action === "update" && resource === "user") {
    const who = d.match(/user=([^;]+)/)?.[1]?.trim() ?? "";
    const whoStr = who ? ` ${who}` : "";
    const disabledM = d.match(/disabled: (\w+)→(\w+)/);
    if (disabledM) return disabledM[2] === "true" ? `Disabled user${whoStr}` : `Re-enabled user${whoStr}`;
    const changes = d.replace(/^user=[^;]+(; )?/, "").trim();
    if (changes) return `Updated user${whoStr}: ${changes}`;
    return `Updated user${whoStr}`;
  }

  if (action === "delete" && resource === "user") {
    const email = d.match(/email=([^;]+)/)?.[1];
    return `Deleted user${email ? ` ${email}` : ""}`;
  }

  if (resource === "settings.email") {
    const changes = d && d !== "no changes" ? `: ${d}` : "";
    return `Updated email settings${changes}`;
  }
  if (resource === "settings.m365") {
    const changes = d && d !== "no changes" ? `: ${d}` : "";
    return `Updated Microsoft 365 settings${changes}`;
  }

  if (resource === "group") {
    const entra = d.match(/^entra_add; members=(\d+); names=(.+)/);
    if (entra) return `Added from Entra ID: ${entra[2]} (${entra[1]} member${entra[1] === "1" ? "" : "s"})`;
    if (action === "create") return d ? `Created group: ${d}` : "Created group";
    if (action === "update") return d ? `Updated group: ${d}` : "Updated group";
    if (action === "delete") return d ? `Deleted group: ${d}` : "Deleted group";
  }

  if (resource === "notification") {
    if (action === "send") return d ? `Sent notification — ${d}` : "Sent notification";
  }

  if (resource === "notification.device") {
    if (action === "update") return d ? `Updated notification device: ${d}` : "Updated notification device";
    if (action === "delete") return d ? `Removed notification device: ${d}` : "Removed notification device";
  }

  return `${action} ${resource}${d ? ` — ${d}` : ""}`;
}
