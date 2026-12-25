"use client";

// Microsoft 365 on a phone (/user/configuration/connectivity/m365), as in iOS Settings: grouped rows, each change saved as you leave the field, no
// Save button. Remind Me (/user/configuration/connectivity/m365/reminder) and the Setup Guide (/user/configuration/connectivity/m365/setup-guide) open their own pages. A
// field set by an environment variable shows the variable instead of a control.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ListSection, ListRow, ListField, LockedValue } from "@/components/ui/inset-list";
import { Switch } from "@/components/ui/switch";
import { TestConnectionRow } from "@/components/ui/test-connection-row";
import { copyRedirectUri } from "@/components/m365/M365SetupSteps";
import { useDateTime } from "@/components/DateTimeProvider";
import { parseStoredDate, toStoredDate } from "@/lib/datetime";
import { save, goUp, useInstantFields } from "@/lib/instant-save";
import type { M365Settings } from "@/lib/m365-settings";

export const REMINDER_DAYS = [7, 14, 30, 60, 90];
export const reminderLabel = (days: string) => `${days} day${days === "1" ? "" : "s"} before`;

type Values = { enabled: boolean; clientId: string; tenantId: string; expiryDate: string; reminderDays: string; reminderEmail: string };
const valuesOf = ({ enabled, clientId, tenantId, expiryDate, reminderDays, reminderEmail }: M365Settings): Values => ({ enabled, clientId, tenantId, expiryDate, reminderDays, reminderEmail });

// The API takes the whole form; an empty clientSecret keeps the saved one
const send = async (v: Values, clientSecret = "") => !!await save("/api/configuration/m365", { ...v, clientSecret });

export function PhoneM365({ initial }: { initial: M365Settings }) {
  const { env } = initial;
  const { prefs, formatCalendarDate, parseCalendarDate } = useDateTime();
  const shownDate = (stored: string) => { const d = parseStoredDate(stored); return d ? formatCalendarDate(d) : ""; };
  const { saved, draft, set, commit } = useInstantFields(valuesOf(initial), v => send(v));
  // The expiry date is typed in the format of Settings → Timezone and stored as dd-mm-yyyy
  const [expiry, setExpiry] = useState(shownDate(initial.expiryDate));
  const [secret, setSecret] = useState("");
  const [secretSet, setSecretSet] = useState(initial.clientSecretSet);

  async function commitExpiry() {
    const text = expiry.trim();
    if (!text) { await commit("expiryDate", ""); return; }
    const date = parseCalendarDate(text);
    if (!date) { toast.error(`Enter the expiry date as ${prefs.dateFormat}`); setExpiry(shownDate(saved.expiryDate)); return; }
    setExpiry(formatCalendarDate(date));
    await commit("expiryDate", toStoredDate(date));
  }

  async function commitSecret() {
    const value = secret.trim();
    if (!value) return;
    if (await send(saved, value)) { setSecret(""); setSecretSet(true); }
  }

  const anyLocked = Object.keys(env).length > 0;
  const field = (key: "clientId" | "tenantId" | "reminderEmail", label: string, placeholder: string, type?: "email") =>
    env[key] ? <ListRow label={label} value={<LockedValue name={env[key]} />} /> : (
      <ListField label={label} value={draft[key]} onChange={v => set(key, v)} onCommit={() => commit(key)} placeholder={placeholder} type={type} autoComplete="off" inputMode={type} />
    );

  return (
    <>
      <ListSection footer="Sign in with Microsoft, users and groups from Entra ID.">
        <ListRow label="Microsoft 365" value={env.enabled ? <LockedValue name={env.enabled} /> : undefined}>
          {!env.enabled && <Switch aria-label="Microsoft 365" checked={draft.enabled} onCheckedChange={v => commit("enabled", v)} />}
        </ListRow>
      </ListSection>

      <ListSection header="App Registration" footer={`From the app's Overview page in Entra ID.${secretSet ? " The secret is never shown; type a new one to replace it." : ""}${anyLocked ? " A field with a lock is set by that environment variable on the server." : ""}`}>
        {field("clientId", "Client ID", "Required")}
        {field("tenantId", "Tenant ID", "Required")}
        {env.clientSecret
          ? <ListRow label="Client Secret" value={<LockedValue name={env.clientSecret} />} />
          : <ListField label="Client Secret" type="password" autoComplete="off" value={secret} onChange={setSecret} onCommit={commitSecret} placeholder={secretSet ? "Saved" : "Required"} />}
      </ListSection>

      <ListSection header="Client Secret Expiry" footer="A daily email inside the reminder window. Needs Email Settings.">
        {env.expiryDate
          ? <ListRow label="Expires" value={<LockedValue name={env.expiryDate} />} />
          : <ListField label="Expires" value={expiry} onChange={setExpiry} onCommit={commitExpiry} placeholder={prefs.dateFormat} inputMode={prefs.dateFormat.includes("MMM") ? "text" : "numeric"} maxLength={12} />}
        {env.reminderDays
          ? <ListRow label="Remind Me" value={<LockedValue name={env.reminderDays} />} />
          : <ListRow label="Remind Me" value={reminderLabel(saved.reminderDays)} href="/user/configuration/connectivity/m365/reminder" />}
        {field("reminderEmail", "Reminder Email", "Optional", "email")}
      </ListSection>

      <TestConnectionRow url="/api/configuration/m365/test" success="Microsoft 365 connection OK">
        <ListRow label="Setup Guide" tone="action" href="/user/configuration/connectivity/m365/setup-guide" />
      </TestConnectionRow>
    </>
  );
}

// Remind Me: how long before the secret expires the daily reminder starts, as a checkmark list
export function ReminderPicker({ initial }: { initial: M365Settings }) {
  const router = useRouter();
  const [days, setDays] = useState(initial.reminderDays);
  const options = [...new Set([...REMINDER_DAYS, Number(initial.reminderDays)])].sort((a, b) => a - b).map(String);

  async function pick(value: string) {
    if (value === days) return goUp(router, "/user/configuration/connectivity/m365");
    const before = days;
    setDays(value);
    if (await send({ ...valuesOf(initial), reminderDays: value })) goUp(router, "/user/configuration/connectivity/m365");
    else setDays(before);
  }

  return (
    <ListSection footer="The reminder email goes out once a day from then until the secret is replaced.">
      {options.map(o => <ListRow key={o} label={reminderLabel(o)} checked={o === days} onClick={() => pick(o)} />)}
    </ListSection>
  );
}

// Setup Guide: the redirect URI to copy into Entra ID, and a link there
export function RedirectUriRows({ redirectUri }: { redirectUri: string }) {
  return (
    <ListSection footer="Paste it in Entra ID as a Web platform redirect URI.">
      <ListRow label="Redirect URI" sublabel={<span className="block whitespace-normal font-mono break-all select-all">{redirectUri}</span>} />
      <ListRow label="Copy Redirect URI" tone="action" onClick={() => copyRedirectUri(redirectUri)} />
      <ListRow label="Open the Entra admin center" tone="action" onClick={() => window.open("https://entra.microsoft.com", "_blank", "noopener,noreferrer")} />
    </ListSection>
  );
}
