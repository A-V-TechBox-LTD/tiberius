"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { IntegrationForm } from "@/components/integrations/IntegrationForm";
import { failed } from "@/components/integrations/device-ui";
import { cn } from "@/lib/utils";
import { isDeviceless, providerInfo, type IntegrationDevices, type IntegrationSummary } from "@/lib/integrations/types";

// The buttons of a header line: icons until the words fit too
export const COMPACT = { button: "max-[112rem]:h-9 max-[112rem]:w-9 max-[112rem]:px-0 max-md:h-9 max-md:w-9 max-md:px-0", icon: "h-4 w-4 min-[112rem]:mr-1.5", text: "max-[112rem]:hidden" };

const ACCOUNTS = ["shelly", "tuya", "roborock", "spotify"];   // reached through an account at their maker

// Edit and Remove for an integration: on its own page, and on its device's page when it has just one (the Integrations
// list opens that page directly)
export function IntegrationActions({ integration: i, onSaved }: { integration: IntegrationSummary; onSaved: (g: IntegrationDevices) => void }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [forms, setForms] = useState(0);   // each opening starts from what is saved, never from an earlier try
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);

  async function remove() {
    setBusy(true);
    const res = await fetch(`/api/management/integrations/${i.id}`, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (!res?.ok) { failed("Couldn't remove the integration"); return; }
    toast.success(`Removed ${i.name}`);
    router.push("/integrations");
    router.refresh();
  }

  return (
    <>
      <Button variant="outline" onClick={() => { setForms(n => n + 1); setEditing(true); }} aria-label="Edit" title="Edit" className={COMPACT.button}><Pencil className={COMPACT.icon} /><span className={COMPACT.text}>Edit</span></Button>
      <Button variant="outline" onClick={() => setRemoving(true)} aria-label="Remove" title="Remove" className={cn("text-destructive hover:text-destructive", COMPACT.button)}><Trash2 className={COMPACT.icon} /><span className={COMPACT.text}>Remove</span></Button>

      <IntegrationForm key={forms} open={editing} onOpenChange={setEditing} editing={i} onSaved={onSaved} />

      <Dialog open={removing} onOpenChange={setRemoving}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {i.name}?</DialogTitle>
            <DialogDescription>Tiberius forgets this connection and its saved credentials{i.provider === "broadlink" ? " and learned buttons" : ""}. {isDeviceless(i.provider) ? <>Your {providerInfo(i.provider)?.label} account isn&apos;t changed.</> : ACCOUNTS.includes(i.provider) ? <>The devices and the {providerInfo(i.provider)?.label} account aren&apos;t changed.</> : i.provider === "rtsp" ? <>All its cameras leave Tiberius. The cameras themselves aren&apos;t changed.</> : i.provider === "esphome" ? <>All its devices leave Tiberius. The devices themselves aren&apos;t changed.</> : i.provider === "matter" ? <>Its devices leave Tiberius and stay in their other homes, such as Apple Home.</> : <>The devices aren&apos;t changed.</>}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoving(false)}>Cancel</Button>
            <Button variant="destructive" onClick={remove} loading={busy}>Remove Integration</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
