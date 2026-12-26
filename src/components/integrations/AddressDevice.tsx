"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { COMPACT } from "@/components/integrations/IntegrationActions";
import { CameraFields, EsphomeFields, Field, deviceSaved, type AddressForm } from "@/components/integrations/IntegrationForm";
import { failed } from "@/components/integrations/device-ui";
import type { Device, IntegrationSummary } from "@/lib/integrations/types";

// The integrations whose devices are added one by one by their address: cameras (Camera) and ESPHome
type Provider = "rtsp" | "esphome";
const EMPTY: AddressForm = { host: "", username: "", password: "" };
const KINDS = {
  rtsp: {
    noun: "Camera", example: "Entrance", about: "A camera by its stream address.", Fields: CameraFields,
    path: (id: number, device: string) => `/api/management/integrations/${id}/cameras?camera=${encodeURIComponent(device)}`,
    body: (f: AddressForm) => ({ url: f.host, username: f.username.trim(), password: f.password }),
  },
  esphome: {
    noun: "Device", example: "Kitchen speaker", about: "An ESPHome device by its address.", Fields: EsphomeFields,
    path: (id: number, device: string) => `/api/management/integrations/${id}/esphome?device=${encodeURIComponent(device)}`,
    body: (f: AddressForm) => ({ host: f.host, ...(f.password.trim() ? { key: f.password } : {}) }),
  },
} as const;

async function send(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) }).catch(() => null);
  const json = await res?.json().catch(() => null) as { error?: string; name?: string; url?: string; host?: string; username?: string; hasPassword?: boolean } | null;
  return { ok: !!res?.ok, ...json };
}

function Form({ provider, start, login, busy, submit, onSubmit, extra, onCancel }: {
  provider: Provider; start: AddressForm & { name: string }; login?: boolean; busy: boolean; submit: string; onSubmit: (name: string, f: AddressForm) => void; extra?: React.ReactNode; onCancel: () => void;
}) {
  const { Fields, example } = KINDS[provider];
  const [name, setName] = useState(start.name);
  const [form, setForm] = useState<AddressForm>(start);
  const valid = !!name.trim() && !!form.host.trim();
  return (
    <form onSubmit={e => { e.preventDefault(); if (valid && !busy) onSubmit(name, form); }} className="flex min-w-0 flex-col gap-4">
      <Field label="Name"><Input value={name} maxLength={100} placeholder={example} onChange={e => setName(e.target.value)} /></Field>
      <Fields form={form} set={f => setForm(x => ({ ...x, ...f }))} saved={!!login && form.username.trim() === start.username} />
      <DialogFooter>
        {extra}
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>Cancel</Button>
        <Button type="submit" disabled={!valid} loading={busy}>{submit}</Button>
      </DialogFooter>
    </form>
  );
}

// Another one, on the integration's page. first: none yet, so it is what the page is for
export function AddAddressDevice({ provider, first, onAdded }: { provider: Provider; first: boolean; onAdded: () => Promise<void> }) {
  const { noun, about, body } = KINDS[provider], title = `Add ${noun}`;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function add(name: string, f: AddressForm) {
    setBusy(true);
    const r = await send("/api/management/integrations", "POST", { provider, name, ...body(f) });
    setBusy(false);
    if (!r.ok) { failed(r.error ?? `The ${noun.toLowerCase()} wasn't added`); return; }
    deviceSaved(r.error, `Added ${name.trim()}`);
    setOpen(false);
    await onAdded();
  }

  return (
    <>
      <Button variant={first ? "default" : "outline"} onClick={() => setOpen(true)} aria-label={title} title={title} className={COMPACT.button}><Plus className={COMPACT.icon} /><span className={COMPACT.text}>{title}</span></Button>
      <Dialog open={open} onOpenChange={o => { if (!busy) setOpen(o); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription className="sr-only">{about}</DialogDescription>
          </DialogHeader>
          <Form provider={provider} start={{ name: "", ...EMPTY }} busy={busy} submit="Add" onSubmit={add} onCancel={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}

// Its name, address and login or key, and its removal: on its page
export function EditAddressDevice({ provider, integration: i, device, onSaved }: { provider: Provider; integration: IntegrationSummary; device: Device; onSaved: () => void }) {
  const router = useRouter();
  const { noun, path, body } = KINDS[provider], what = noun.toLowerCase(), url = path(i.id, device.id);
  const [start, setStart] = useState<(AddressForm & { name: string; login: boolean }) | null>(null);
  const [busy, setBusy] = useState<"open" | "save" | "remove" | null>(null);
  const [sure, setSure] = useState(false);

  async function open() {
    setBusy("open");
    const r = await send(url, "GET");
    setBusy(null);
    if (!r.ok) { failed(r.error ?? `The ${what}'s settings weren't read`); return; }
    setSure(false);
    setStart({ name: r.name ?? "", host: r.url ?? r.host ?? "", username: r.username ?? "", password: "", login: !!r.hasPassword });
  }
  async function save(name: string, f: AddressForm) {
    setBusy("save");
    const r = await send(url, "PUT", { name, ...body(f) });
    setBusy(null);
    if (!r.ok) { failed(r.error ?? `The ${what} wasn't saved`); return; }
    deviceSaved(r.error, "Saved and connected");
    setStart(null);
    onSaved();
  }
  async function remove() {
    setBusy("remove");
    const r = await send(url, "DELETE");
    setBusy(null);
    if (!r.ok) { failed(r.error ?? `The ${what} wasn't removed`); return; }
    toast.success(`Removed ${device.name}`);
    router.push(`/integrations/${i.number}`);
    router.refresh();
  }

  return (
    <>
      <Button variant="outline" onClick={open} loading={busy === "open"} aria-label="Edit" title="Edit" className={COMPACT.button}><Pencil className={COMPACT.icon} /><span className={COMPACT.text}>Edit</span></Button>
      <Dialog open={!!start} onOpenChange={o => { if (!busy && !o) setStart(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{sure ? `Remove ${device.name}?` : `Edit ${device.name}`}</DialogTitle>
            <DialogDescription className={sure ? undefined : "sr-only"}>{sure ? `It leaves Tiberius with its history. The ${what} itself isn't changed.` : `The ${what}'s name, address and login.`}</DialogDescription>
          </DialogHeader>
          {sure ? (
            <DialogFooter>
              <Button variant="outline" onClick={() => setSure(false)} disabled={!!busy}>Cancel</Button>
              <Button variant="destructive" onClick={remove} loading={busy === "remove"}>Remove {noun}</Button>
            </DialogFooter>
          ) : start && (
            <Form provider={provider} start={start} login={start.login} busy={busy === "save"} submit="Save" onSubmit={save} onCancel={() => setStart(null)}
              extra={<Button type="button" variant="outline" onClick={() => setSure(true)} className="text-destructive hover:text-destructive sm:mr-auto">Remove</Button>} />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
