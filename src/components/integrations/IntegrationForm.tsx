"use client";

import { copyText } from "@/lib/copy";
import { useState } from "react";
import { Copy, ExternalLink } from "lucide-react";
import { useRouter } from "next/navigation";
import { useDateTime } from "@/components/DateTimeProvider";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SecretInput } from "@/components/ui/SecretInput";
import { MethodChoice } from "@/components/integrations/MethodChoice";
import { ProviderTiles } from "@/components/integrations/ProviderTiles";
import { TUYA_REGIONS, providerInfo, splitStream, spotifyRedirect, type IntegrationDevices, type IntegrationSummary, type ProviderKey } from "@/lib/integrations/types";

interface Form {
  name: string; method: string; host: string; authKey: string;
  region: string; accessId: string; accessSecret: string;
  https: boolean; username: string; password: string;
  email: string; code: string; baseUrl: string;              // Roborock: the account, its emailed code and the server that sent it
  soloistKey: string;                                         // Spotify: for HomePods; empty keeps the saved one
  reminderEmail: string; reminderDays: string;                // Spotify: the email before the sign-in ends
  clientId: string;                                           // Spotify: the Client ID of the owner's Spotify app
  tls: boolean; prefix: string;                               // MQTT
  site: string;                                               // UniFi
  apiKey: string;                                             // ElevenLabs
  discover: boolean;                                          // HomePod: find speakers on the network
}

const addsByAddress = (p: ProviderKey) => p === "rtsp" || p === "esphome";   // the first of them makes the integration

const EMPTY: Form = { name: "", method: "", host: "", authKey: "", region: "eu", accessId: "", accessSecret: "", https: true, username: "admin", password: "", email: "", code: "", baseUrl: "", clientId: "", soloistKey: "", reminderEmail: "", reminderDays: "14", discover: true, tls: false, prefix: "homeassistant", site: "default", apiKey: "" };

export function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

const off = { autoComplete: "off", autoCapitalize: "off", spellCheck: false } as const;

export type AddressForm = Pick<Form, "host" | "username" | "password">;

// A camera's address and login: when it is added and when it is edited. saved: its password is kept when left empty
export function CameraFields({ form, set, saved = false }: { form: AddressForm; set: (f: Partial<AddressForm>) => void; saved?: boolean }) {
  return (
    <>
      <Field label="Stream address" hint="From the camera's app or manual. A camera often has two streams: the small one (sub) is enough for dashboards and needs the least.">
        {/* A login in a pasted address goes to its own fields */}
        <Input {...off} inputMode="url" value={form.host} maxLength={1000} placeholder="rtsp://192.0.2.20:554/live" onChange={e => set({ host: e.target.value })}
          onBlur={() => { if (form.host.includes("@")) { const s = splitStream(form.host); set({ host: s.url, username: s.username || form.username, password: s.password || form.password }); } }} />
      </Field>
      <Field label="Username"><Input {...off} value={form.username} placeholder="Optional" onChange={e => set({ username: e.target.value })} /></Field>
      <Field label="Password">
        <SecretInput value={form.password} onChange={v => set({ password: v })} isSet={saved} placeholder={saved ? KEEP : "Optional"} />
      </Field>
    </>
  );
}

// An ESPHome device's address and key (kept in the password's place)
export function EsphomeFields({ form, set, saved = false }: { form: AddressForm; set: (f: Partial<AddressForm>) => void; saved?: boolean }) {
  return (
    <>
      <Field label="Address" hint="Its IP address or host name. Give it a fixed address in your router."><Input {...off} inputMode="url" value={form.host} maxLength={255} placeholder="192.0.2.70" onChange={e => set({ host: e.target.value })} /></Field>
      <Field label="Encryption key" hint="Shown when its software was installed, or api → encryption → key in its ESPHome settings.">
        <SecretInput value={form.password} onChange={v => set({ password: v })} isSet={saved} placeholder={saved ? KEEP : "Empty if it has none"} />
      </Field>
    </>
  );
}

// Saved either way; problem: why it can't be reached
export function deviceSaved(problem: string | undefined, done: string) {
  if (problem) toast.error(`Saved, but the connection failed: ${problem}`, { duration: 15000, closeButton: true });
  else toast.success(done);
}

const KEEP = "Leave empty to keep the saved one";

// Copied into the platform's app; says why this address can't be used
function RedirectUri({ redirect, hideProblem }: { redirect: ReturnType<typeof spotifyRedirect> | null; hideProblem: boolean }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">Redirect URI</span>
      <span className="flex min-w-0 items-center gap-1.5">
        <code className="min-w-0 flex-1 break-all rounded bg-muted px-2 py-1.5 text-xs">{redirect?.uri ?? "…"}</code>
        <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label="Copy the Redirect URI" disabled={!redirect}
          onClick={async () => { if (await copyText(redirect!.uri)) toast.success("Copied"); else toast.error("Couldn't copy. Select the address and copy it."); }}><Copy className="h-4 w-4" /></Button>
      </span>
      {redirect?.problem && !hideProblem && <span className="text-xs text-destructive">{redirect.problem}</span>}
    </div>
  );
}


// Add (pick a platform, then its fields) or edit an integration. Saving checks the connection at once; Shelly sign-in
// leaves for Shelly's page and comes back to the integration.
export function IntegrationForm({ open, onOpenChange, added, editing, onSaved }: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  added?: Set<ProviderKey>;                         // add: what is there already
  editing?: IntegrationSummary;
  onSaved?: (result: IntegrationDevices) => void;   // edit: the checked integration and its devices
}) {
  const router = useRouter();
  const [provider, setProvider] = useState<ProviderKey | null>(editing?.provider ?? null);
  const [form, setForm] = useState<Form>(() => editing
    ? {
      ...EMPTY, name: editing.name, method: editing.method, host: editing.hosts?.join("\n") ?? editing.address ?? "",
      accessId: editing.provider === "tuya" ? editing.account ?? "" : "", region: editing.region ?? EMPTY.region,
      username: editing.provider === "reolink" || editing.provider === "frigate" || editing.provider === "mqtt" || editing.provider === "unifi" ? editing.account ?? "" : EMPTY.username, https: editing.https ?? EMPTY.https,
      email: editing.provider === "roborock" ? editing.account ?? "" : "",
      clientId: editing.clientId ?? "", reminderEmail: editing.reminderEmail ?? "", reminderDays: String(editing.reminderDays ?? 14), discover: editing.discover ?? true,
      tls: editing.tls ?? false, prefix: editing.prefix ?? EMPTY.prefix, site: editing.site ?? EMPTY.site,
    }
    : EMPTY);
  const { formatDate } = useDateTime();
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm(f => ({ ...f, [k]: v }));
  // Spotify: the Redirect URI for this address (the form only shows in the browser, once the dialog opens)
  const redirect = provider === "spotify" && typeof window !== "undefined" ? spotifyRedirect(window.location.origin) : null;
  const info = provider ? providerInfo(provider) : undefined;
  const method = form.method || info?.methods[0].key || "";
  const editingSame = !!editing && editing.method === method;

  function pick(p: ProviderKey) {
    const pi = providerInfo(p)!;
    setProvider(p);
    // Frigate: port 8971 with its admin login is the usual setup
    setForm({ ...EMPTY, name: addsByAddress(p) ? "" : pi.label, method: pi.methods[0].key, ...(p === "frigate" ? { https: true, username: "admin" } : p === "mqtt" || p === "unifi" || addsByAddress(p) ? { username: "" } : {}) });
  }

  function close(o: boolean) {
    onOpenChange(o);
    if (!o && !editing) { setProvider(null); setForm(EMPTY); }
  }

  const signedIn = !!editing && editing.status !== "pending";
  const keepsSignIn = editingSame && signedIn && !!editing.account && form.clientId.trim() === editing.clientId;   // Spotify: no trip to Spotify
  const needs = (secret: string) => secret !== "" || editingSame;
  const valid = !!form.name.trim() && (
    provider === "shelly" ? method === "oauth" || (!!form.host.trim() && needs(form.authKey))
    : provider === "tuya" ? !!form.accessId.trim() && needs(form.accessSecret)
    : provider === "reolink" ? !!form.host.trim() && !!form.username.trim() && needs(form.password)
    : provider === "frigate" ? !!form.host.trim() && (!form.username.trim() || needs(form.password))
    : provider === "rtsp" || provider === "esphome" ? !!editing || !!form.host.trim()
    : provider === "roborock" ? !!form.email.trim() && (!!form.code.trim() && !!form.baseUrl || (editingSame && form.email.trim() === editing?.account))
    : provider === "broadlink" ? !!form.host.trim()
    : provider === "spotify" ? /^[0-9a-f]{32}$/i.test(form.clientId.trim()) && Number(form.reminderDays) >= 1 && Number(form.reminderDays) <= 90 && (keepsSignIn || (!!redirect && !redirect.problem))
    : provider === "homepod" ? form.discover || !!form.host.trim()
    : provider === "mqtt" ? !!form.host.trim() && !!form.prefix.trim()
    : provider === "unifi" ? !!form.host.trim() && (form.username.trim() ? form.password !== "" || (editingSame && !!editing?.account) : editingSame && !editing?.account)
    : provider === "elevenlabs" ? needs(form.apiKey.trim())
    : provider === "openai" || provider === "anthropic" || provider === "weather" || provider === "matter" ? true
    : false);

  // Roborock: emails the sign-in code; the server that sent it checks it
  async function sendCode() {
    setSending(true);
    const res = await fetch("/api/management/roborock/code", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: form.email }) }).catch(() => null);
    const json = await res?.json().catch(() => null) as { baseUrl?: string; error?: string } | null;
    setSending(false);
    if (!res?.ok || !json?.baseUrl) { toast.error(json?.error ?? "The code wasn't sent", { duration: 15000, closeButton: true }); return; }
    set("baseUrl", json.baseUrl);
    toast.success(`Code sent to ${form.email.trim()}`);
  }

  async function submit() {
    if (!provider) return;
    setBusy(true);
    const body = {
      provider, name: form.name,
      ...(provider === "shelly" ? { method, host: form.host, authKey: form.authKey } : {}),
      ...(provider === "tuya" ? { region: form.region, accessId: form.accessId, accessSecret: form.accessSecret } : {}),
      ...(provider === "reolink" ? { host: form.host, https: form.https, username: form.username, password: form.password } : {}),
      ...(provider === "frigate" ? { host: form.host, https: form.https, username: form.username.trim(), password: form.password } : {}),
      ...(provider === "rtsp" ? { url: form.host, username: form.username.trim(), password: form.password } : {}),
      ...(provider === "esphome" ? { host: form.host, key: form.password } : {}),
      ...(provider === "roborock" ? { email: form.email, code: form.code, baseUrl: form.baseUrl } : {}),
      ...(provider === "broadlink" ? { hosts: form.host } : {}),
      ...(provider === "spotify" ? { clientId: form.clientId.trim(), soloistKey: form.soloistKey.trim(), ...(editing ? { reminderEmail: form.reminderEmail.trim(), reminderDays: Number(form.reminderDays) } : {}) } : {}),
      ...(provider === "mqtt" ? { host: form.host, tls: form.tls, username: form.username.trim(), password: form.password, prefix: form.prefix } : {}),
      ...(provider === "unifi" ? { host: form.host, username: form.username.trim(), password: form.password, site: form.site } : {}),
      ...(provider === "elevenlabs" ? { apiKey: form.apiKey.trim() } : {}),
      ...(provider === "homepod" ? { discover: form.discover, hosts: form.host } : {}),
    };
    const res = await fetch(editing ? `/api/management/integrations/${editing.id}` : "/api/management/integrations", {
      method: editing ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    const json = await res?.json().catch(() => null) as { id?: number; number?: number; signIn?: string; error?: string; integration?: IntegrationSummary; devices?: IntegrationDevices["devices"] } | null;
    if (!res?.ok || !json) {
      setBusy(false);
      toast.error(json?.error ?? "Couldn't save the integration", { duration: 15000, closeButton: true });
      return;
    }
    if (json.signIn) { window.location.href = json.signIn; return; }
    setBusy(false);
    if (provider === "anthropic" || provider === "openai") toast.success(editing ? "Saved" : "Added. Now sign in.");
    else if (addsByAddress(provider) && !editing) deviceSaved(json.error, `Added ${form.name.trim()}`);
    else if (json.error) toast.error(`Saved, but the connection failed: ${json.error}`, { duration: 15000, closeButton: true });
    else if (provider === "matter") toast.success(editing ? "Saved" : "Added. Now add its devices.");
    else toast.success(editing ? "Saved and connected" : "Integration added and connected");
    close(false);
    if (provider === "elevenlabs") router.refresh();   // the microphone button
    if (editing && json.integration) onSaved?.({ ...json, integration: json.integration, devices: json.devices ?? [] });
    else router.push(`/integrations/${json.number}`);
  }

  const secretPlaceholder = editingSame ? KEEP : undefined;
  const savedLogin = editingSame && !!editing?.account;   // where the login is optional

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className={info ? undefined : "max-w-[54rem] lg:max-w-[62rem]"}>
        <DialogHeader>
          <DialogTitle>{editing ? `Edit ${editing.name}` : info ? `Add ${info.label}` : "Add Integration"}</DialogTitle>
          <DialogDescription className={info ? undefined : "sr-only"}>{info ? info.description : "Choose what to connect."}</DialogDescription>
        </DialogHeader>

        {!provider ? (
          <ProviderTiles added={added ?? new Set()} onPick={pick} />
        ) : (
          <form onSubmit={e => { e.preventDefault(); if (valid) submit(); }} className="flex min-w-0 flex-col gap-4">
            <Field label="Name"><Input value={form.name} maxLength={100} placeholder={provider === "rtsp" ? "Entrance" : provider === "esphome" ? "Kitchen speaker" : undefined} onChange={e => set("name", e.target.value)} /></Field>

            {provider === "shelly" && (
              <>
                <MethodChoice
                  question="Sign in with"
                  value={method}
                  onChange={v => set("method", v)}
                  options={[
                    { value: "oauth", title: "Shelly account", description: "Sign in on Shelly." },
                    { value: "key", title: "Cloud key", description: "Key from the Shelly app." },
                  ]}
                />
                {method === "oauth" && editing?.method === "oauth" && signedIn && (
                  <p className="text-sm text-muted-foreground">Already signed in. To switch accounts, use Sign In Again.</p>
                )}
                {method === "key" && (
                  <>
                    <Field label="Server">
                      <Input {...off} value={form.host} placeholder="shelly-12-eu.shelly.cloud" onChange={e => set("host", e.target.value)} />
                    </Field>
                    <Field label="Cloud key" hint="Shelly app → User settings → Authorization cloud key.">
                      <SecretInput value={form.authKey} onChange={v => set("authKey", v)} isSet={editingSame} placeholder={secretPlaceholder} />
                    </Field>
                  </>
                )}
              </>
            )}

            {provider === "tuya" && (
              <>
                <Field label="Data center">
                  <Select value={form.region} onValueChange={v => set("region", v)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{TUYA_REGIONS.map(r => <SelectItem key={r.key} value={r.key}>{r.label}</SelectItem>)}</SelectContent>
                  </Select>
                </Field>
                <Field label="Access ID"><Input {...off} value={form.accessId} onChange={e => set("accessId", e.target.value)} /></Field>
                <Field label="Access Secret" hint="platform.tuya.com → Cloud → Project Management → your project → Open Project">
                  <SecretInput value={form.accessSecret} onChange={v => set("accessSecret", v)} isSet={editingSame} placeholder={secretPlaceholder} />
                </Field>
              </>
            )}

            {provider === "reolink" && (
              <>
                <Field label="Address" hint="IP address or host name, with :port if it isn't the default.">
                  <Input {...off} inputMode="url" value={form.host} placeholder="192.0.2.20" onChange={e => set("host", e.target.value)} />
                </Field>
                <label className="flex items-center justify-between gap-4">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">Use HTTPS</span>
                    <span className="block text-xs text-muted-foreground">The camera&apos;s own certificate is accepted.</span>
                  </span>
                  <Switch checked={form.https} onCheckedChange={v => set("https", v)} />
                </label>
                <Field label="Username"><Input {...off} value={form.username} onChange={e => set("username", e.target.value)} /></Field>
                <Field label="Password">
                  <SecretInput value={form.password} onChange={v => set("password", v)} isSet={editingSame} placeholder={secretPlaceholder} />
                </Field>
              </>
            )}

            {provider === "frigate" && (
              <>
                <Field label="Address" hint="IP address or host name with the port: 8971 (with login) or 5000 (no login).">
                  <Input {...off} inputMode="url" value={form.host} placeholder="192.0.2.40:8971" onChange={e => set("host", e.target.value)} />
                </Field>
                <label className="flex items-center justify-between gap-4">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">Use HTTPS</span>
                    <span className="block text-xs text-muted-foreground">On for port 8971; Frigate&apos;s own certificate is accepted.</span>
                  </span>
                  <Switch checked={form.https} onCheckedChange={v => set("https", v)} />
                </label>
                <Field label="Username" hint="Empty for port 5000. Changing settings needs an admin user.">
                  <Input {...off} value={form.username} placeholder="Optional" onChange={e => set("username", e.target.value)} />
                </Field>
                <Field label="Password">
                  <SecretInput value={form.password} onChange={v => set("password", v)} isSet={savedLogin} placeholder={savedLogin ? secretPlaceholder : "Optional"} />
                </Field>
              </>
            )}

            {provider === "rtsp" && !editing && <CameraFields form={form} set={f => setForm(x => ({ ...x, ...f }))} />}

            {provider === "esphome" && !editing && <EsphomeFields form={form} set={f => setForm(x => ({ ...x, ...f }))} />}

            {provider === "roborock" && (
              <>
                <Field label="Email" hint="The Roborock app's account. Vacuums are then reached on the local network where they answer.">
                  <span className="flex gap-2">
                    <Input {...off} type="email" inputMode="email" value={form.email} placeholder="name@example.com" onChange={e => setForm(f => ({ ...f, email: e.target.value, baseUrl: "", code: "" }))} />
                    <Button type="button" variant="outline" className="shrink-0" disabled={!/^\S+@\S+\.\S+$/.test(form.email.trim())} loading={sending} onClick={sendCode}>
                      {form.baseUrl ? "Send again" : "Send code"}
                    </Button>
                  </span>
                </Field>
                {form.baseUrl && (
                  <Field label="Code" hint="From the email Roborock sent.">
                    <Input {...off} inputMode="numeric" autoComplete="one-time-code" value={form.code} maxLength={20} onChange={e => set("code", e.target.value)} />
                  </Field>
                )}
                {editingSame && !form.baseUrl && <p className="text-xs text-muted-foreground">{editing.status === "error" ? "Send a code to sign in again." : "Signed in. Send a code only to sign in again."}</p>}
              </>
            )}

            {provider === "spotify" && (
              <>
                <p className="text-sm text-muted-foreground">
                  Create an app on the Spotify developer dashboard (Web API), add this Redirect URI to it, then paste its Client ID.
                  {" "}<a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-brand hover:underline">Open the dashboard <ExternalLink className="h-3 w-3" /></a>
                </p>
                <RedirectUri redirect={redirect} hideProblem={keepsSignIn} />
                <Field label="Client ID" hint="The app's Settings → Basic Information → Client ID.">
                  <Input {...off} value={form.clientId} maxLength={32} onChange={e => set("clientId", e.target.value)} className="font-mono" />
                </Field>
                <p className="text-xs text-muted-foreground">
                  Spotify apps in development mode need the app owner to have Premium, and up to five Spotify accounts can use one (add them under the app&apos;s User Management). Controlling playback needs Premium.
                </p>
                {editing?.signInEnds && (
                  <>
                    <p className="text-sm text-muted-foreground">
                      Signed in until <span className="font-medium text-foreground">{formatDate(editing.signInEnds)}</span>: Spotify ends every sign-in after 180 days.
                      {" "}<a href={`/api/management/spotify/start?id=${editing.id}`} className="font-medium text-brand hover:underline">Sign in again</a>
                    </p>
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
                      <Field label="Email a reminder to">
                        <Input {...off} type="email" value={form.reminderEmail} maxLength={200} placeholder="No reminder" onChange={e => set("reminderEmail", e.target.value)} />
                      </Field>
                      <Field label="Days before">
                        <Input {...off} type="number" min={1} max={90} value={form.reminderDays} onChange={e => set("reminderDays", e.target.value)} />
                      </Field>
                    </div>
                  </>
                )}
                <Field label="Soloist key (optional)" hint="To play on HomePods. Free with Premium; one key for all of them.">
                  <SecretInput value={form.soloistKey} onChange={v => set("soloistKey", v)} isSet={!!editing?.soloist} placeholder={editing?.soloist ? secretPlaceholder : undefined} />
                </Field>
                <a href="https://developer.spotify.com/dashboard/soloist" target="_blank" rel="noopener noreferrer" className="-mt-2 inline-flex items-center gap-1 self-start text-sm font-medium text-brand hover:underline">Get the key <ExternalLink className="h-3 w-3" /></a>
              </>
            )}

            {provider === "broadlink" && (
              <Field label="Addresses" hint="Paste one or more IP addresses, one per line or separated by commas. Give each device a fixed address in your router.">
                <Textarea {...off} rows={4} value={form.host} placeholder={"192.0.2.30\n192.0.2.31"} onChange={e => set("host", e.target.value)} className="font-mono text-sm" />
              </Field>
            )}

            {provider === "homepod" && (
              <>
                <label className="flex items-center justify-between gap-4">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">Find HomePods on the network</span>
                    <span className="block text-xs text-muted-foreground">In the Home app, Home Settings → Speakers &amp; TV must allow Anyone on the Same Network, without a password.</span>
                  </span>
                  <Switch checked={form.discover} onCheckedChange={v => set("discover", v)} />
                </label>
                <Field label={form.discover ? "More addresses (optional)" : "Addresses"} hint="HomePods that aren't found: their IP addresses, one per line.">
                  <Textarea {...off} rows={2} value={form.host} placeholder="192.0.2.60" onChange={e => set("host", e.target.value)} className="font-mono text-sm" />
                </Field>
              </>
            )}

            {provider === "mqtt" && (
              <>
                <Field label="Address" hint="The broker's IP address or host name, with :port if it isn't the usual one (1883, encrypted 8883).">
                  <Input {...off} inputMode="url" value={form.host} placeholder="192.0.2.50" onChange={e => set("host", e.target.value)} />
                </Field>
                <label className="flex items-center justify-between gap-4">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">Encrypted (TLS)</span>
                    <span className="block text-xs text-muted-foreground">The broker&apos;s own certificate is accepted.</span>
                  </span>
                  <Switch checked={form.tls} onCheckedChange={v => set("tls", v)} />
                </label>
                <Field label="Username" hint="Empty for a broker without a login."><Input {...off} value={form.username} placeholder="Optional" onChange={e => set("username", e.target.value)} /></Field>
                <Field label="Password">
                  <SecretInput value={form.password} onChange={v => set("password", v)} isSet={savedLogin} placeholder={savedLogin ? secretPlaceholder : "Optional"} />
                </Field>
                <Field label="Discovery topic" hint="Where devices announce themselves. Keep it, unless you changed it on your devices.">
                  <Input {...off} value={form.prefix} onChange={e => set("prefix", e.target.value)} />
                </Field>
              </>
            )}

            {provider === "unifi" && (
              <>
                <Field label="Address" hint="The console's IP address (Cloud Gateway, Dream Machine or Cloud Key).">
                  <Input {...off} inputMode="url" value={form.host} placeholder="192.0.2.1" onChange={e => set("host", e.target.value)} />
                </Field>
                <Field label="Username" hint="An admin account of the console. One with two-step sign-in can't be used here.">
                  <Input {...off} value={form.username} onChange={e => set("username", e.target.value)} />
                </Field>
                <Field label="Password">
                  <SecretInput value={form.password} onChange={v => set("password", v)} isSet={editingSame && !!editing?.account} placeholder={secretPlaceholder} />
                </Field>
              </>
            )}

            {provider === "elevenlabs" && (
              <>
                <p className="text-sm text-muted-foreground">
                  A free account is enough. Create a key and allow it Speech to Text, Text to Speech, and Voices (Read); a new key may do nothing until you do. User (Read) also shows how much of the month is used.
                  {" "}<a href="https://elevenlabs.io/app/developers/api-keys" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-brand hover:underline">Open API keys <ExternalLink className="h-3 w-3" /></a>
                </p>
                <Field label="API key">
                  <SecretInput value={form.apiKey} onChange={v => set("apiKey", v)} isSet={editingSame} placeholder={secretPlaceholder} />
                </Field>
              </>
            )}

            {provider === "matter" && !editing && (
              <p className="text-sm text-muted-foreground">Nothing to fill in. Next, you add each device with its pairing code.</p>
            )}

            {(provider === "openai" || provider === "anthropic") && !editing && (
              <p className="text-sm text-muted-foreground">You sign in with your {provider === "openai" ? "ChatGPT" : "Claude"} account in the next step. Nothing to create, no key.</p>
            )}

            <DialogFooter className="mt-1">
              {!editing && <Button type="button" variant="outline" onClick={() => setProvider(null)}>Back</Button>}
              {editing && <Button type="button" variant="outline" onClick={() => close(false)}>Cancel</Button>}
              <Button type="submit" disabled={!valid} loading={busy}>
                {provider === "shelly" && method === "oauth" && !(editing?.method === "oauth" && signedIn) ? "Continue to Shelly"
                  : provider === "spotify" && !keepsSignIn ? "Continue to Spotify" : editing ? "Save" : "Add"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
