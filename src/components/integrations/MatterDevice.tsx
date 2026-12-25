"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { COMPACT } from "@/components/integrations/IntegrationActions";
import { failed } from "@/components/integrations/device-ui";
import type { Device, IntegrationSummary } from "@/lib/integrations/types";

const send = async (id: number, method: string, body: unknown) => {
  const res = await fetch(`/api/management/integrations/${id}/matter`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const json = await res?.json().catch(() => null) as { error?: string; name?: string; told?: boolean } | null;
  return res?.ok ? { ...json, ok: true as const } : { ok: false as const, error: json?.error };
};

const label = "flex flex-col gap-1.5 text-sm font-medium";

// Pairs one Matter device by its code. first: none yet, so it is what the page is for
export function AddMatterDevice({ integration: i, first, onAdded }: { integration: IntegrationSummary; first: boolean; onAdded: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const digits = code.replace(/[\s-]/g, ""), valid = /^(\d{11}|\d{21})$/.test(digits) || /^MT:.{19,}$/i.test(code.trim());

  async function add() {
    setBusy(true);
    const r = await send(i.id, "POST", { code, name });
    setBusy(false);
    if (!r.ok) { failed(r.error ?? "The device wasn't added"); return; }
    toast.success(`Added ${r.name}`);
    setOpen(false);
    setCode("");
    setName("");
    await onAdded();
  }

  return (
    <>
      <Button variant={first ? "default" : "outline"} onClick={() => setOpen(true)} aria-label="Add Device" title="Add Device" className={COMPACT.button}><Plus className={COMPACT.icon} /><span className={COMPACT.text}>Add Device</span></Button>
      <Dialog open={open} onOpenChange={o => { if (!busy) setOpen(o); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add a Matter device</DialogTitle>
            <DialogDescription>It stays in Apple Home (or wherever it is now) and works here too.</DialogDescription>
          </DialogHeader>
          <form onSubmit={e => { e.preventDefault(); if (valid && !busy) add(); }} className="flex min-w-0 flex-col gap-4">
            <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-muted-foreground marker:text-foreground">
              <li>In the Home app, open the device&apos;s settings and tap <span className="font-medium text-foreground">Turn On Pairing Mode</span>.</li>
              <li>Type the code it shows here. It works for a few minutes; the one printed on the device doesn&apos;t.</li>
            </ol>
            <label className={label}>Pairing code<Input autoComplete="off" autoCapitalize="characters" spellCheck={false} inputMode="text" value={code} maxLength={200} placeholder="1234-567-8901" onChange={e => setCode(e.target.value)} className="font-mono" /></label>
            <label className={label}>Name (optional)<Input autoComplete="off" value={name} maxLength={60} placeholder="Kitchen window" onChange={e => setName(e.target.value)} /></label>
            {busy && <p role="status" className="text-sm text-muted-foreground">Pairing. A battery sensor can take a minute.</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={!valid} loading={busy}>Add</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

// A Matter device's name here, and its removal: on its page. One behind a bridge goes with the bridge
export function EditMatterDevice({ integration: i, device, onSaved }: { integration: IntegrationSummary; device: Device; onSaved: () => void }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(device.name);
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);
  const [sure, setSure] = useState(false);
  const bridged = device.id.includes("-");

  async function save() {
    setBusy("save");
    const r = await send(i.id, "PATCH", { deviceId: device.id, name });
    setBusy(null);
    if (!r.ok) { failed(r.error ?? "The name wasn't saved"); return; }
    setOpen(false);
    onSaved();
  }
  async function remove() {
    setBusy("remove");
    const r = await send(i.id, "DELETE", { deviceId: device.id });
    setBusy(null);
    if (!r.ok) { failed(r.error ?? "The device wasn't removed"); return; }
    toast.success(r.told ? `Removed ${device.name}` : `Removed ${device.name}. It didn't answer, so it may still list Tiberius among its homes.`);
    router.push(`/user/management/integrations/${i.number}`);
    router.refresh();
  }

  return (
    <>
      <Button variant="outline" onClick={() => { setName(device.name); setSure(false); setOpen(true); }} aria-label="Edit" title="Edit" className={COMPACT.button}><Pencil className={COMPACT.icon} /><span className={COMPACT.text}>Edit</span></Button>
      <Dialog open={open} onOpenChange={o => { if (!busy) setOpen(o); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{sure ? `Remove ${device.name}?` : `Edit ${device.name}`}</DialogTitle>
            <DialogDescription>{sure ? "It leaves Tiberius and stays in its other homes, such as Apple Home." : "Its name in Tiberius."}</DialogDescription>
          </DialogHeader>
          {sure ? (
            <DialogFooter>
              <Button variant="outline" onClick={() => setSure(false)} disabled={!!busy}>Cancel</Button>
              <Button variant="destructive" onClick={remove} loading={busy === "remove"}>Remove Device</Button>
            </DialogFooter>
          ) : (
            <form onSubmit={e => { e.preventDefault(); save(); }} className="flex min-w-0 flex-col gap-4">
              <label className={label}>Name<Input value={name} maxLength={60} onChange={e => setName(e.target.value)} /></label>
              <DialogFooter>
                {!bridged && <Button type="button" variant="outline" onClick={() => setSure(true)} className="text-destructive hover:text-destructive sm:mr-auto">Remove</Button>}
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
                <Button type="submit" loading={busy === "save"}>Save</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
