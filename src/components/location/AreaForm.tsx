"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AREA_ICONS, type Area } from "@/lib/location/area-types";
import { cn } from "@/lib/utils";

// Add or rename a room and pick its icon; answers the area's id
export function AreaForm({ open, onOpenChange, editing, onSaved }: {
  open: boolean; onOpenChange: (o: boolean) => void; editing?: Area; onSaved: (area: { number: number; name: string; icon: string }) => void;
}) {
  const [name, setName] = useState(editing?.name ?? "");
  const [icon, setIcon] = useState(editing?.icon ?? "living");
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    const res = await fetch(editing ? `/api/location/areas/${editing.id}` : "/api/location/areas", {
      method: editing ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, icon }),
    }).catch(() => null);
    const json = await res?.json().catch(() => null) as { id?: number; number?: number; error?: string } | null;
    setBusy(false);
    if (!res?.ok) { toast.error(json?.error ?? "Couldn't save the area", { duration: 15000, closeButton: true }); return; }
    onOpenChange(false);
    if (!editing) { setName(""); setIcon("living"); }
    onSaved({ number: editing?.number ?? json!.number!, name: name.trim(), icon });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing ? `Edit ${editing.name}` : "Add Area"}</DialogTitle>
          <DialogDescription>A room or part of the home. Its devices are chosen on the area&apos;s page or on each device&apos;s page.</DialogDescription>
        </DialogHeader>
        <form onSubmit={e => { e.preventDefault(); if (name.trim()) save(); }} className="flex min-w-0 flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Name</span>
            <Input value={name} maxLength={100} placeholder="Living Room" onChange={e => setName(e.target.value)} autoFocus />
          </label>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Icon</span>
            <div role="radiogroup" aria-label="Icon" className="grid grid-cols-8 gap-1.5">
              {Object.entries(AREA_ICONS).map(([key, Icon]) => (
                <button key={key} type="button" role="radio" aria-checked={icon === key} aria-label={key} onClick={() => setIcon(key)}
                  className={cn("flex aspect-square items-center justify-center rounded-md border transition-colors", icon === key ? "border-primary bg-primary/10 text-brand" : "border-edge text-muted-foreground hover:bg-accent")}>
                  <Icon className="h-4 w-4" />
                </button>
              ))}
            </div>
          </div>
          <DialogFooter className="mt-1">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={!name.trim()} loading={busy}>{editing ? "Save" : "Add"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
