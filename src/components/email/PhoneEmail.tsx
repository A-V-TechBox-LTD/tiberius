"use client";

// Email Settings on a phone (/user/configuration/connectivity/email), grouped like an iOS Mail account: each change saved as you leave the field,
// no Save button. A field set by an environment variable shows the variable instead of a control.
import { useState } from "react";
import { toast } from "sonner";
import { ListSection, ListRow, ListField, LockedValue } from "@/components/ui/inset-list";
import { Switch } from "@/components/ui/switch";
import { TestConnectionRow } from "@/components/ui/test-connection-row";
import { save, useInstantFields } from "@/lib/instant-save";
import type { EmailSettings } from "@/lib/email-settings";

type Values = { enabled: boolean; host: string; port: string; ssl: boolean; user: string; fromName: string; fromEmail: string };
type Text = "host" | "port" | "user" | "fromName" | "fromEmail";

// The API takes the whole form; an empty password keeps the saved one
const send = async (v: Values, password = "") => !!await save("/api/configuration/email", { ...v, password });

export function PhoneEmail({ initial }: { initial: EmailSettings }) {
  const { env, passwordSet: initialPasswordSet, ...values } = initial;
  const [passwordSet, setPasswordSet] = useState(initialPasswordSet);
  const { saved, draft, set, commit } = useInstantFields<Values>(values, async v => {
    const ok = await send(v);
    if (ok && !v.user && !env.password) setPasswordSet(false);   // the server keeps no password without a username
    return ok;
  });
  const [password, setPassword] = useState("");

  async function commitPort() {
    if (!/^\d+$/.test(draft.port.trim()) || +draft.port < 1 || +draft.port > 65535) {
      toast.error("Enter a port from 1 to 65535");
      set("port", saved.port);
      return;
    }
    await commit("port");
  }

  async function commitPassword() {
    const value = password.trim();
    if (!value) return;
    if (await send(saved, value)) { setPassword(""); setPasswordSet(true); }
  }

  const locked = (key: keyof EmailSettings["env"], label: string) => env[key] ? <ListRow label={label} value={<LockedValue name={env[key]} />} /> : null;
  const field = (key: Text, label: string, placeholder: string, opts: { type?: "email"; inputMode?: "numeric" | "email" | "url"; onCommit?: () => void } = {}) =>
    locked(key, label) ?? (
      <ListField label={label} value={draft[key]} onChange={v => set(key, v)} onCommit={opts.onCommit ?? (() => commit(key))} placeholder={placeholder} type={opts.type} inputMode={opts.inputMode} autoComplete="off" />
    );
  const toggle = (key: "enabled" | "ssl", label: string) =>
    locked(key, label) ?? <ListRow label={label}><Switch aria-label={label} checked={draft[key]} onCheckedChange={v => commit(key, v)} /></ListRow>;

  return (
    <>
      <ListSection footer="Send email through your SMTP server.">
        {toggle("enabled", "SMTP")}
      </ListSection>

      <ListSection header="Outgoing Server" footer={`SSL/TLS is usually on for port 465.${Object.keys(env).length ? " A field with a lock is set by that environment variable on the server." : ""}`}>
        {field("host", "Host", "smtp.example.com", { inputMode: "url" })}
        {field("port", "Port", "587", { inputMode: "numeric", onCommit: commitPort })}
        {toggle("ssl", "SSL/TLS")}
      </ListSection>

      <ListSection header="Sign-in" footer={passwordSet && !env.password ? "The password is never shown. Type a new one to replace it." : undefined}>
        {field("user", "Username", "Optional")}
        {locked("password", "Password") ?? <ListField label="Password" type="password" autoComplete="off" value={password} onChange={setPassword} onCommit={commitPassword} placeholder={passwordSet ? "Saved" : "Optional"} />}
      </ListSection>

      <ListSection header="Sender">
        {field("fromName", "From Name", "Optional")}
        {field("fromEmail", "From Email", "Required", { type: "email", inputMode: "email" })}
      </ListSection>

      <TestConnectionRow url="/api/configuration/email/test" success="SMTP connection OK" />
    </>
  );
}
