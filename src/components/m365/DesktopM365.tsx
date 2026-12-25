"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TabBody, TabActions } from "@/components/ui/tab-card";
import { SettingRow } from "@/components/ui/setting-row";
import { SecretInput } from "@/components/admin/SecretInput";
import { Switch } from "@/components/ui/switch";
import { useDateTime } from "@/components/DateTimeProvider";
import { parseStoredDate, toStoredDate } from "@/lib/datetime";
import { rowList, rowControl, formFooter } from "@/lib/ui-conventions";
import { M365SetupGuide } from "@/components/m365/M365SetupGuide";
import { EnvBadge } from "@/components/admin/EnvBadge";
import { LoadFailed, useLoad } from "@/components/ui/load";
import { RowsSkeleton } from "@/components/ui/skeleton";
import { save } from "@/lib/instant-save";
import type { M365Settings } from "@/lib/m365-settings";
import { testConnection } from "@/lib/test-connection";

type FormState = { enabled: boolean; clientId: string; clientSecret: string; tenantId: string; expiryDate: string; reminderDays: string; reminderEmail: string };
const URL = "/api/admin/settings/m365";

// Microsoft 365 from md: one form with Save and Test Connection (a phone gets PhoneM365: instant saves, a page for the guide)
export function DesktopM365() {
  const { data, failed, retry } = useLoad<{ data: Omit<M365Settings, "env">; env: M365Settings["env"] }>(URL);
  return (
    <TabBody>
      <TabActions><M365SetupGuide /></TabActions>
      {data ? <M365Form initial={data.data} env={data.env} /> : failed ? <LoadFailed what="the Microsoft 365 settings" retry={retry} /> : <RowsSkeleton rows={7} />}
    </TabBody>
  );
}

function M365Form({ initial: { clientSecretSet: initialSecretSet, ...initial }, env }: { initial: Omit<M365Settings, "env">; env: Record<string, string> }) {
  // The expiry date is typed and shown in the configured date format; the API uses the storage format
  const { prefs, formatCalendarDate, parseCalendarDate } = useDateTime();
  const [saved, setSaved] = useState<FormState>(() => {
    const stored = parseStoredDate(initial.expiryDate);
    return { ...initial, clientSecret: "", expiryDate: stored ? formatCalendarDate(stored) : "" };
  });
  const [form, setForm] = useState(saved);
  const [clientSecretSet, setClientSecretSet] = useState(initialSecretSet);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const secretEnvLocked = !!env.clientSecret;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const expiry = form.expiryDate.trim() ? parseCalendarDate(form.expiryDate) : null;
    if (form.expiryDate.trim() && !expiry) { toast.error(`Enter the secret expiry date as ${prefs.dateFormat}`); return; }
    setSaving(true);
    const ok = await save(URL, { ...form, expiryDate: expiry ? toStoredDate(expiry) : "" });
    setSaving(false);
    if (!ok) return;
    toast.success("M365 settings saved");
    if (form.clientSecret) setClientSecretSet(true);
    const now = { ...form, clientSecret: "", expiryDate: expiry ? formatCalendarDate(expiry) : "" };
    setSaved(now);
    setForm(now);
  }

  async function handleTest() {
    setTesting(true);
    await testConnection(`${URL}/test`, "M365 connection successful");
    setTesting(false);
  }

  function lockedInput(field: keyof FormState, props: React.ComponentProps<typeof Input>) {
    const locked = !!env[field];
    return <Input {...props} readOnly={locked} disabled={locked} className={locked ? `${rowControl} bg-muted/50 text-muted-foreground cursor-not-allowed` : rowControl} />;
  }

  const badge = (field: string) => env[field] ? <EnvBadge name={env[field]} /> : null;

  return (
    <form onSubmit={handleSave}>
      <div className={rowList}>
        <SettingRow inline label="Microsoft 365" description="Sign in with Microsoft, users and groups from Entra ID." badge={badge("enabled")}>
          <Switch aria-label="Microsoft 365" checked={form.enabled} disabled={!!env.enabled} onCheckedChange={v => setForm(f => ({ ...f, enabled: v }))} />
        </SettingRow>
        <SettingRow label="Client ID" badge={badge("clientId")}>
          {lockedInput("clientId", { value: form.clientId, onChange: e => setForm(f => ({ ...f, clientId: e.target.value })), placeholder: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" })}
        </SettingRow>
        <SettingRow label="Client secret" badge={badge("clientSecret")}>
          <SecretInput value={form.clientSecret} onChange={v => setForm(f => ({ ...f, clientSecret: v }))} isSet={clientSecretSet} locked={secretEnvLocked} className={rowControl} />
        </SettingRow>
        <SettingRow label="Tenant ID" badge={badge("tenantId")}>
          {lockedInput("tenantId", { value: form.tenantId, onChange: e => setForm(f => ({ ...f, tenantId: e.target.value })), placeholder: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" })}
        </SettingRow>
        <SettingRow label="Secret expiry date" description={prefs.dateFormat} badge={badge("expiryDate")}>
          {lockedInput("expiryDate", { value: form.expiryDate, onChange: e => setForm(f => ({ ...f, expiryDate: e.target.value })), placeholder: prefs.dateFormat, inputMode: prefs.dateFormat.includes("MMM") ? "text" : "numeric", maxLength: 12 })}
        </SettingRow>
        <SettingRow label="Reminder days before" badge={badge("reminderDays")}>
          {lockedInput("reminderDays", { type: "number", value: form.reminderDays, onChange: e => setForm(f => ({ ...f, reminderDays: e.target.value })), min: "1", max: "365" })}
        </SettingRow>
        <SettingRow label="Reminder email" description="Gets a daily email inside the reminder window. Needs SMTP." badge={badge("reminderEmail")}>
          {lockedInput("reminderEmail", { type: "email", value: form.reminderEmail, onChange: e => setForm(f => ({ ...f, reminderEmail: e.target.value })), placeholder: "admin@example.com" })}
        </SettingRow>
      </div>
      <div className={`${formFooter} sm:items-center`}>
        {/* The test uses what is saved */}
        {dirty && <p className="text-xs text-muted-foreground sm:mr-auto">Save before you test the connection.</p>}
        <Button type="button" variant="outline" loading={testing} disabled={dirty} onClick={handleTest}>
          Test Connection
        </Button>
        <Button type="submit" disabled={!dirty} loading={saving}>
          Save
        </Button>
      </div>
    </form>
  );
}
