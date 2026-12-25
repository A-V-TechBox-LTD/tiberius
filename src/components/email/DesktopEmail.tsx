"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { TabBody } from "@/components/ui/tab-card";
import { SettingRow } from "@/components/ui/setting-row";
import { SecretInput } from "@/components/admin/SecretInput";
import { rowList, rowControl, formFooter } from "@/lib/ui-conventions";
import { EnvBadge } from "@/components/admin/EnvBadge";
import { LoadFailed, useLoad } from "@/components/ui/load";
import { RowsSkeleton } from "@/components/ui/skeleton";
import { save } from "@/lib/instant-save";
import type { EmailSettings } from "@/lib/email-settings";
import { testConnection } from "@/lib/test-connection";

type FormState = { enabled: boolean; host: string; port: string; ssl: boolean; user: string; password: string; fromName: string; fromEmail: string };
const URL = "/api/admin/settings/email";

// Email Settings from md: one form with Save and Test Connection (a phone gets PhoneEmail: instant saves)
export function DesktopEmail() {
  const { data, failed, retry } = useLoad<{ data: Omit<EmailSettings, "env">; env: EmailSettings["env"] }>(URL);
  return (
    <TabBody>
      {data ? <EmailForm initial={data.data} env={data.env} /> : failed ? <LoadFailed what="the email settings" retry={retry} /> : <RowsSkeleton rows={8} />}
    </TabBody>
  );
}

function EmailForm({ initial: { passwordSet: initialPasswordSet, ...initial }, env }: { initial: Omit<EmailSettings, "env">; env: Record<string, string> }) {
  const [saved, setSaved] = useState<FormState>({ ...initial, password: "" });
  const [form, setForm] = useState(saved);
  const [passwordSet, setPasswordSet] = useState(initialPasswordSet);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const passEnvLocked = !!env.password;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const ok = await save(URL, form);
    setSaving(false);
    if (!ok) return;
    toast.success("SMTP settings saved");
    // Without a username the server keeps no password either
    if (!passEnvLocked) setPasswordSet(set => !!form.user && (set || !!form.password));
    const now = { ...form, password: "" };
    setSaved(now);
    setForm(now);
  }

  async function handleTest() {
    setTesting(true);
    await testConnection(`${URL}/test`, "SMTP connection successful");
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
        <SettingRow inline label="SMTP" description="Send email through your SMTP server." badge={badge("enabled")}>
          <Switch aria-label="SMTP" checked={form.enabled} disabled={!!env.enabled} onCheckedChange={v => setForm(f => ({ ...f, enabled: v }))} />
        </SettingRow>
        <SettingRow label="Host" badge={badge("host")}>
          {lockedInput("host", { value: form.host, onChange: e => setForm(f => ({ ...f, host: e.target.value })), placeholder: "smtp.example.com" })}
        </SettingRow>
        <SettingRow label="Port" badge={badge("port")}>
          {lockedInput("port", { type: "number", value: form.port, onChange: e => setForm(f => ({ ...f, port: e.target.value })) })}
        </SettingRow>
        <SettingRow inline label="SSL/TLS" description="Usually on for port 465." badge={badge("ssl")}>
          <Switch aria-label="SSL/TLS" checked={form.ssl} onCheckedChange={v => setForm(f => ({ ...f, ssl: v }))} disabled={!!env.ssl} />
        </SettingRow>
        <SettingRow label="Username" badge={badge("user")}>
          {lockedInput("user", { value: form.user, onChange: e => setForm(f => ({ ...f, user: e.target.value })) })}
        </SettingRow>
        <SettingRow label="Password" badge={badge("password")}>
          <SecretInput value={form.password} onChange={v => setForm(f => ({ ...f, password: v }))} isSet={passwordSet} locked={passEnvLocked} className={rowControl} />
        </SettingRow>
        <SettingRow label="From name" badge={badge("fromName")}>
          {lockedInput("fromName", { value: form.fromName, onChange: e => setForm(f => ({ ...f, fromName: e.target.value })) })}
        </SettingRow>
        <SettingRow label="From email" badge={badge("fromEmail")}>
          {lockedInput("fromEmail", { type: "email", value: form.fromEmail, onChange: e => setForm(f => ({ ...f, fromEmail: e.target.value })) })}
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
