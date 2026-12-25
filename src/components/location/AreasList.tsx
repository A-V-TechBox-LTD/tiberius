"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { House, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ListTile } from "@/components/ui/inset-list";
import { Skeleton } from "@/components/ui/skeleton";
import { AreaForm } from "@/components/location/AreaForm";
import { pageTitle, smallCardGrid } from "@/lib/ui-conventions";
import { attentionText, isOn, powerSwitchesOf } from "@/lib/integrations/state";
import { areaIcon, deviceKey, type Area } from "@/lib/location/area-types";
import { isNetworkClient } from "@/lib/integrations/state";
import { areaDevices, useDeviceGroups } from "@/lib/use-device-groups";

// Location → Areas: one card per room (its devices, what is on, what wants attention), as many per row as fit.
// The devices are read once the page is open, then follow their changes.
export function AreasList({ areas }: { areas: Area[] }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const { groups, unread } = useDeviceGroups();

  const placed = new Set(areas.flatMap(a => a.devices));
  const unplaced = (groups ?? []).flatMap(g => g.devices.filter(d => !isNetworkClient(d)).map(d => deviceKey(g.integration.id, d.id))).filter(k => !placed.has(k)).length;
  return (
    <>
      {/* One line: title, totals, Add Area (phones: icon) */}
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className={pageTitle}>Areas</h1>
        {areas.length > 0 && (
          <>
            <span className="text-sm text-muted-foreground max-sm:order-last max-sm:w-full">
              {areas.length} area{areas.length === 1 ? "" : "s"}{unplaced ? ` · ${unplaced} device${unplaced === 1 ? "" : "s"} not in an area` : ""}
            </span>
            <Button onClick={() => setAdding(true)} aria-label="Add Area" className="ml-auto max-sm:h-9 max-sm:w-9 max-sm:px-0">
              <Plus className="h-4 w-4 sm:mr-1.5" /><span className="max-sm:hidden">Add Area</span>
            </Button>
          </>
        )}
      </div>
      {areas.length ? (
        <div className={smallCardGrid}>
          {areas.map(a => {
            const now = groups && areaDevices(a.devices, groups);
            const list = now?.items.map(x => x.device) ?? [];
            const count = now ? list.length + now.missing.length : a.devices.length;
            const on = list.filter(isOn).length;
            const attention = list.map(attentionText).filter(t => t !== null);
            const offline = list.filter(d => !d.online).length, missing = now?.missing.length ?? 0;
            return (
              <Link key={a.id} href={`/user/location/areas/${a.number}`} className="ui-card flex min-w-0 flex-col rounded-xl border border-edge bg-card p-3 shadow-xs transition-colors hover:bg-accent/40 sm:p-4">
                <ListTile icon={areaIcon(a.icon)} />
                <span className="mt-2.5 wrap-break-word font-semibold">{a.name}</span>
                <span className="wrap-break-word text-xs text-muted-foreground sm:text-sm">{count} device{count === 1 ? "" : "s"}</span>
                {unread ? <span className="mt-1 text-xs text-destructive sm:text-sm">Couldn&apos;t read the devices</span> : !groups ? <Skeleton className="mt-1.5 h-4 w-2/3" /> : (
                  <span className="mt-1 line-clamp-2 text-xs sm:text-sm">
                    {attention.length > 0 && <span className="text-warning">{attention.join(", ")}</span>}
                    {attention.length > 0 && (on > 0 || offline > 0) && <span className="text-muted-foreground"> · </span>}
                    {on > 0 && <span className="text-muted-foreground">{on} on</span>}
                    {on > 0 && offline > 0 && <span className="text-muted-foreground"> · </span>}
                    {offline > 0 && <span className="text-destructive">{offline} offline</span>}
                    {missing > 0 && <span className="text-destructive">{attention.length || on || offline ? " · " : ""}{missing} not answering</span>}
                    {!attention.length && !on && !offline && !missing && <span className="text-muted-foreground">{!count ? "No devices yet" : list.some(d => powerSwitchesOf(d).length) ? "All off" : null}</span>}
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      ) : (
        <EmptyState icon={House} title="No areas yet" description="Add the rooms of the home, then put each device in its room." action={<Button onClick={() => setAdding(true)}><Plus className="h-4 w-4 mr-1.5" />Add Area</Button>} />
      )}
      <AreaForm open={adding} onOpenChange={setAdding} onSaved={({ number }) => router.push(`/user/location/areas/${number}`)} />
    </>
  );
}
