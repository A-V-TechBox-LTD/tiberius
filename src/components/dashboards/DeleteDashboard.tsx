"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// The bin button of a dashboard (its card in the list, its editor), which asks first
export function DeleteDashboard({ id, name, onDeleted, className }: { id: number; name: string; onDeleted: () => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function remove() {
    setBusy(true);
    const res = await fetch(`/api/management/dashboards/${id}`, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (!res?.ok) { toast.error("Couldn't delete the dashboard"); return; }
    setOpen(false);
    toast.success(`Deleted ${name}`);
    onDeleted();
  }

  return (
    <>
      <Button variant="outline" size="icon" className={cn("h-9 w-9 text-destructive", className)} onClick={() => setOpen(true)} aria-label={`Delete ${name}`} title="Delete"><Trash2 className="h-4 w-4" /></Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {name}?</DialogTitle>
            <DialogDescription>Its pages and cards are deleted, and wall screens showing it stop. This can&apos;t be undone.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="destructive" onClick={remove} loading={busy}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
