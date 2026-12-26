"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cn } from "@/lib/utils";

// The bin button of a dashboard or a floorplan (its card in the list, its own page), which asks first. kind: "Dashboard"
export function DeleteButton({ url, kind, name, description, onDeleted, className }: { url: string; kind: string; name: string; description: string; onDeleted: () => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function remove() {
    setBusy(true);
    const res = await fetch(url, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (!res?.ok) { toast.error(`Couldn't delete the ${kind.toLowerCase()}`); return; }
    setOpen(false);
    toast.success(`Deleted ${name}`);
    onDeleted();
  }

  return (
    <>
      <Button variant="outline" size="icon" className={cn("h-9 w-9 text-destructive", className)} onClick={() => setOpen(true)} aria-label={`Delete ${name}`} title="Delete"><Trash2 className="h-4 w-4" /></Button>
      <ConfirmDialog open={open} onOpenChange={setOpen} title={`Delete ${name}?`} description={description} action={`Delete ${kind}`} busy={busy} onConfirm={remove} />
    </>
  );
}
