"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { cn } from "@/lib/utils";

export interface HomeChoice { current: { id: number; number: number; name: string } | null; dashboards: { id: number; name: string }[] }

const AUTOMATIC = "automatic", NEW = "new";

// What Home shows, for the signed-in user: the page made from the areas, a dashboard, or a new one made from the areas
export function HomePicker({ current, dashboards, className }: HomeChoice & { className?: string }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [loading, reload] = useTransition();

  async function choose(value: string) {
    setSaving(true);
    const body = value === NEW ? {} : { dashboardId: value === AUTOMATIC ? null : Number(value) };
    const res = await fetch("/api/home", { method: value === NEW ? "POST" : "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    setSaving(false);
    if (!res?.ok) { toast.error((await res?.json().catch(() => null))?.error ?? "Home wasn't changed"); return; }
    reload(() => router.refresh());
  }

  const item = (value: string, name: string, about: string) => (
    <SelectItem key={value} value={value} textValue={name}><span className="block">{name}</span><span className="block text-xs text-muted-foreground">{about}</span></SelectItem>
  );
  return (
    <Select value={current ? String(current.id) : AUTOMATIC} onValueChange={choose} disabled={saving || loading}>
      <SelectTrigger aria-label="What Home shows" title="What Home shows" className={cn("w-auto min-w-0 max-w-60 gap-2", className)}><span>{current?.name ?? "Automatic"}</span></SelectTrigger>
      <SelectContent align="end">
        {item(AUTOMATIC, "Automatic", "Your areas, by themselves")}
        {dashboards.map(d => item(String(d.id), d.name, "Dashboard"))}
        {item(NEW, "New from my areas", "Makes a dashboard you can change")}
      </SelectContent>
    </Select>
  );
}
