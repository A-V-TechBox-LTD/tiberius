"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Map as MapIcon, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { cardGrid, pageTitle, pageWrapper } from "@/lib/ui-conventions";
import { DeleteFloorplan } from "./DeleteFloorplan";

type Item = { id: number; number: number; name: string; imageId: number | null; placed: number };

// Management → Floorplans: one card each with its picture (the whole card opens it). A new one is made empty and opens, as a
// scene does: its picture is chosen there
export function FloorplansList({ plans }: { plans: Item[] }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);

  async function add() {
    setAdding(true);
    const res = await fetch("/api/management/floorplans", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: plans.length ? `Floorplan ${plans.length + 1}` : "Floorplan" }),
    }).catch(() => null);
    const json = await res?.json().catch(() => null) as { number?: number; error?: string } | null;
    if (res?.ok && json?.number) { router.push(`/management/floorplans/${json.number}`); return; }
    toast.error(json?.error ?? "Couldn't add the floorplan");
    setAdding(false);
  }

  return (
    <div className={pageWrapper}>
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className={pageTitle}>Floorplans</h1>
        {plans.length > 0 && <span className="text-sm text-muted-foreground max-sm:order-last max-sm:w-full">{plans.length} floorplan{plans.length === 1 ? "" : "s"}</span>}
        <Button onClick={add} loading={adding} aria-label="New Floorplan" className="ml-auto max-sm:h-9 max-sm:w-9 max-sm:px-0">
          <Plus className="h-4 w-4 sm:mr-1.5" /><span className="max-sm:hidden">New Floorplan</span>
        </Button>
      </div>
      {plans.length ? (
        <div className={cardGrid}>
          {plans.map(p => (
            <div key={p.id} className="ui-card relative flex min-w-0 flex-col gap-3 rounded-xl border border-edge bg-card p-3 shadow-xs transition-colors hover:bg-accent/40">
              <div className="flex aspect-video items-center justify-center overflow-hidden rounded-lg bg-muted/50">
                {/* An uploaded picture; not a logo or icon, so no BrandMark */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {p.imageId ? <img src={`/api/management/floorplans/${p.id}/images/${p.imageId}`} alt="" loading="lazy" className="h-full w-full object-contain" />
                  : <MapIcon aria-hidden className="h-8 w-8 text-muted-foreground" />}
              </div>
              <div className="flex items-center gap-3">
                <span className="min-w-0 flex-1">
                  <Link href={`/management/floorplans/${p.number}`} className="block wrap-break-word font-semibold after:absolute after:inset-0 after:rounded-xl">{p.name}</Link>
                  <span className="block wrap-break-word text-xs text-muted-foreground">{!p.imageId ? "No picture yet" : p.placed ? `${p.placed} item${p.placed === 1 ? "" : "s"}` : "Nothing on it yet"}</span>
                </span>
                <span className="relative z-10"><DeleteFloorplan id={p.id} name={p.name} onDeleted={() => router.refresh()} /></span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState icon={MapIcon} title="No floorplans yet" description="Put your devices on a picture of your home. Make one for each floor if you like."
          action={<Button onClick={add} loading={adding}><Plus className="mr-1.5 h-4 w-4" />New Floorplan</Button>} />
      )}
    </div>
  );
}
