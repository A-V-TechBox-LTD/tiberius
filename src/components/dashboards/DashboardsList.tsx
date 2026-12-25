"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { MonitorSmartphone, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty-state";
import { ListTile } from "@/components/ui/inset-list";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DeleteDashboard } from "@/components/dashboards/DeleteDashboard";
import { pageTitle, pageWrapper, cardGrid } from "@/lib/ui-conventions";
import type { Addresses } from "@/lib/dashboards/access";
import { DashboardLinks } from "./DashboardLinks";

type Item = { id: number; name: string; number: number; pages: number; cards: number };

// Dashboards for wall screens: one card each (it opens the editor), with its links, Open and Delete. The AI chat is in the
// dashboard itself (its AI button), not here
export function DashboardsList({ dashboards, addresses }: { dashboards: Item[]; addresses: Addresses }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [bar, setBar] = useState(true);
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    const res = await fetch("/api/management/dashboards", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, bar }) }).catch(() => null);
    const j = await res?.json().catch(() => null);
    setBusy(false);
    if (!res?.ok) { toast.error(j?.error ?? "Couldn't create the dashboard"); return; }
    router.push(`/user/management/dashboards/${j.number}`);
  }

  return (
    <div className={pageWrapper}>
      {/* One line: title, total, New Dashboard (phones: icon) */}
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className={pageTitle}>Dashboards</h1>
        {dashboards.length > 0 && <span className="text-sm text-muted-foreground max-sm:order-last max-sm:w-full">{dashboards.length} dashboard{dashboards.length === 1 ? "" : "s"}</span>}
        <div className="ml-auto flex gap-2">
          <Button className="max-sm:h-9 max-sm:w-9 max-sm:px-0" onClick={() => setAdding(true)} aria-label="New Dashboard">
            <Plus className="h-4 w-4 sm:mr-1.5" /><span className="max-sm:hidden">New Dashboard</span>
          </Button>
        </div>
      </div>
      {dashboards.length ? (
        <div className={cardGrid}>
          {dashboards.map(d => (
            <div key={d.id} className="ui-card relative flex min-w-0 flex-col gap-3 rounded-xl border border-edge bg-card p-3 shadow-xs transition-colors hover:bg-accent/40">
              {/* The whole card opens the editor; its buttons sit above that link, on a line of their own so the text has the full width */}
              <div className="flex flex-1 items-center gap-3">
                <ListTile icon={MonitorSmartphone} />
                <span className="min-w-0 flex-1">
                  <Link href={`/user/management/dashboards/${d.number}`} className="block wrap-break-word font-semibold after:absolute after:inset-0 after:rounded-xl">{d.name}</Link>
                  <span className="block wrap-break-word text-xs text-muted-foreground">{d.pages} page{d.pages === 1 ? "" : "s"} · {d.cards} card{d.cards === 1 ? "" : "s"}</span>
                </span>
              </div>
              <div className="relative z-10 flex gap-1.5">
                <DashboardLinks name={d.name} number={d.number} addresses={addresses} className="h-9 min-w-0 flex-1 px-2" />
                <DeleteDashboard id={d.id} name={d.name} onDeleted={() => router.refresh()} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState icon={MonitorSmartphone} title="No dashboards yet" description="Build pages of cards from your devices, then open them on a wall screen."
          action={<Button onClick={() => setAdding(true)}><Plus className="mr-1.5 h-4 w-4" />New Dashboard</Button>} />
      )}
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent>
          <DialogHeader><DialogTitle>New Dashboard</DialogTitle><DialogDescription>Its pages and cards are set up next.</DialogDescription></DialogHeader>
          <form onSubmit={e => { e.preventDefault(); if (name.trim()) create(); }} className="flex flex-col gap-4">
            <Input autoFocus value={name} maxLength={100} placeholder="Hallway Panel" onChange={e => setName(e.target.value)} aria-label="Name" />
            <label className="flex items-center justify-between gap-3 text-sm font-medium">
              <span>Page buttons at the bottom<span className="block text-xs font-normal text-muted-foreground">{bar ? "Shown on screens when there is more than one page" : "Hidden: swipe sideways to change page"}</span></span>
              <Switch checked={bar} onCheckedChange={setBar} aria-label="Page buttons at the bottom" />
            </label>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAdding(false)}>Cancel</Button>
              <Button type="submit" disabled={!name.trim()} loading={busy}>Create</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
