"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { COMPACT } from "@/components/integrations/IntegrationActions";
import { CameraFields, Field, cameraSaved, type CameraForm } from "@/components/integrations/IntegrationForm";
import { failed } from "@/components/integrations/device-ui";
import type { Device, IntegrationSummary } from "@/lib/integrations/types";

const EMPTY: CameraForm = { host: "", username: "", password: "" };

async function send(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) }).catch(() => null);
  const json = await res?.json().catch(() => null) as { error?: string; name?: string; url?: string; username?: string; hasPassword?: boolean } | null;
  return { ok: !!res?.ok, ...json };
}

function Form({ start, saved, login, busy, submit, onSubmit, extra, onCancel }: {
  start: CameraForm & { name: string }; saved?: string; login?: boolean; busy: boolean; submit: string; onSubmit: (name: string, f: CameraForm) => void; extra?: React.ReactNode; onCancel: () => void;
}) {
  const [name, setName] = useState(start.name);
  const [form, setForm] = useState<CameraForm>(start);
  const valid = !!name.trim() && !!form.host.trim();
  return (
    <form onSubmit={e => { e.preventDefault(); if (valid && !busy) onSubmit(name, form); }} className="flex min-w-0 flex-col gap-4">
      <Field label="Name"><Input value={name} maxLength={100} placeholder="Entrance" onChange={e => setName(e.target.value)} /></Field>
      <CameraFields form={form} set={f => setForm(x => ({ ...x, ...f }))} saved={!!login && form.username.trim() === saved} />
      <DialogFooter>
        {extra}
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>Cancel</Button>
        <Button type="submit" disabled={!valid} loading={busy}>{submit}</Button>
      </DialogFooter>
    </form>
  );
}

// Another camera, on the integration's page. first: none yet, so it is what the page is for
export function AddCamera({ first, onAdded }: { first: boolean; onAdded: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function add(name: string, f: CameraForm) {
    setBusy(true);
    const r = await send("/api/management/integrations", "POST", { provider: "rtsp", name, url: f.host, username: f.username.trim(), password: f.password });
    setBusy(false);
    if (!r.ok) { failed(r.error ?? "The camera wasn't added"); return; }
    cameraSaved(r.error, `Added ${name.trim()}`);
    setOpen(false);
    await onAdded();
  }

  return (
    <>
      <Button variant={first ? "default" : "outline"} onClick={() => setOpen(true)} aria-label="Add Camera" title="Add Camera" className={COMPACT.button}><Plus className={COMPACT.icon} /><span className={COMPACT.text}>Add Camera</span></Button>
      <Dialog open={open} onOpenChange={o => { if (!busy) setOpen(o); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Camera</DialogTitle>
            <DialogDescription className="sr-only">A camera by its stream address.</DialogDescription>
          </DialogHeader>
          <Form start={{ name: "", ...EMPTY }} busy={busy} submit="Add" onSubmit={add} onCancel={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}

// A camera's name, address and login, and its removal: on its page
export function EditCamera({ integration: i, device, onSaved }: { integration: IntegrationSummary; device: Device; onSaved: () => void }) {
  const router = useRouter();
  const url = `/api/management/integrations/${i.id}/cameras?camera=${encodeURIComponent(device.id)}`;
  const [start, setStart] = useState<(CameraForm & { name: string; login: boolean }) | null>(null);
  const [busy, setBusy] = useState<"open" | "save" | "remove" | null>(null);
  const [sure, setSure] = useState(false);

  async function open() {
    setBusy("open");
    const r = await send(url, "GET");
    setBusy(null);
    if (!r.ok) { failed(r.error ?? "The camera's settings weren't read"); return; }
    setSure(false);
    setStart({ name: r.name ?? "", host: r.url ?? "", username: r.username ?? "", password: "", login: !!r.hasPassword });
  }
  async function save(name: string, f: CameraForm) {
    setBusy("save");
    const r = await send(url, "PUT", { name, url: f.host, username: f.username.trim(), password: f.password });
    setBusy(null);
    if (!r.ok) { failed(r.error ?? "The camera wasn't saved"); return; }
    cameraSaved(r.error, "Saved and connected");
    setStart(null);
    onSaved();
  }
  async function remove() {
    setBusy("remove");
    const r = await send(url, "DELETE");
    setBusy(null);
    if (!r.ok) { failed(r.error ?? "The camera wasn't removed"); return; }
    toast.success(`Removed ${device.name}`);
    router.push(`/user/management/integrations/${i.number}`);
    router.refresh();
  }

  return (
    <>
      <Button variant="outline" onClick={open} loading={busy === "open"} aria-label="Edit" title="Edit" className={COMPACT.button}><Pencil className={COMPACT.icon} /><span className={COMPACT.text}>Edit</span></Button>
      <Dialog open={!!start} onOpenChange={o => { if (!busy && !o) setStart(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{sure ? `Remove ${device.name}?` : `Edit ${device.name}`}</DialogTitle>
            <DialogDescription className={sure ? undefined : "sr-only"}>{sure ? "It leaves Tiberius with its history. The camera itself isn't changed." : "The camera's name, address and login."}</DialogDescription>
          </DialogHeader>
          {sure ? (
            <DialogFooter>
              <Button variant="outline" onClick={() => setSure(false)} disabled={!!busy}>Cancel</Button>
              <Button variant="destructive" onClick={remove} loading={busy === "remove"}>Remove Camera</Button>
            </DialogFooter>
          ) : start && (
            <Form start={start} saved={start.username} login={start.login} busy={busy === "save"} submit="Save" onSubmit={save} onCancel={() => setStart(null)}
              extra={<Button type="button" variant="outline" onClick={() => setSure(true)} className="text-destructive hover:text-destructive sm:mr-auto">Remove</Button>} />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
