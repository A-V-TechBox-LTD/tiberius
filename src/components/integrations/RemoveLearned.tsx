"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// The bin next to a button learned on a Broadlink remote: asks first, as getting it back means learning it again
export function RemoveLearned({ name, remove }: { name: string; remove: () => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label={`Remove ${name}`} onClick={() => setOpen(true)}><Trash2 className="h-4 w-4" /></Button>
      <Dialog open={open} onOpenChange={o => { if (!busy) setOpen(o); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {name}?</DialogTitle>
            <DialogDescription>Scenes, flows and dashboards can&apos;t send it any more. To have it back, it has to be learned again.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
            <Button variant="destructive" loading={busy} onClick={async () => { setBusy(true); const ok = await remove(); setBusy(false); if (ok) setOpen(false); }}>Remove</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
