"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus, PlugZap, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ListTile } from "@/components/ui/inset-list";
import { useDateTime } from "@/components/DateTimeProvider";
import { pageTitle, smallCardGrid } from "@/lib/ui-conventions";
import { useServerState } from "@/lib/use-server-state";
import { cn } from "@/lib/utils";
import { IntegrationForm } from "@/components/integrations/IntegrationForm";
import { countOf, deviceHref } from "@/components/integrations/device-ui";
import { LinkChips, StatusPill } from "@/components/integrations/StatusPill";
import { PROVIDER_ICONS } from "@/lib/integrations/icons";
import { addsDevices, isDeviceless, providerInfo, type IntegrationDevices, type IntegrationSummary } from "@/lib/integrations/types";

const failed = (msg: string) => toast.error(msg, { duration: 15000, closeButton: true });

// Reading an integration's devices is its connection check (the server records the outcome as its status)
async function checkOne(id: number): Promise<IntegrationDevices | null> {
  const res = await fetch(`/api/management/integrations/${id}/devices?search=1`, { cache: "no-store" }).catch(() => null);
  return res?.ok ? res.json() : null;
}

// Management → Integrations: one compact card per platform (state, what it found, last check, its own Check button),
// as many per row as fit. Check All and Add Integration sit on the header line.
export function IntegrationsList({ integrations: initial }: { integrations: IntegrationSummary[] }) {
  const [integrations, setIntegrations] = useServerState(initial);
  const [adding, setAdding] = useState(false);
  const [checking, setChecking] = useState<Set<number>>(new Set());
  const [checkingAll, setCheckingAll] = useState(false);
  const { formatRecent } = useDateTime();

  async function checkAll() {
    setCheckingAll(true);
    await check(integrations.map(i => i.id));
    setCheckingAll(false);
  }

  async function check(ids: number[]) {
    setChecking(s => new Set([...s, ...ids]));
    const results = await Promise.all(ids.map(async id => {
      const r = await checkOne(id);
      if (r) setIntegrations(list => list.map(i => i.id === id ? { ...r.integration, ...(r.devices.length === 1 && !addsDevices(r.integration.provider) ? { onlyDevice: r.devices[0].id } : {}) } : i));
      setChecking(s => { const n = new Set(s); n.delete(id); return n; });
      return { id, r };
    }));
    const name = (id: number) => integrations.find(i => i.id === id)?.name ?? "Integration";
    if (ids.length === 1) {
      const { id, r } = results[0];
      if (!r) failed(`${name(id)}: couldn't check the connection`);
      else if (r.error) failed(`${name(id)}: ${r.error}`);
      else toast.success(`${name(id)}: ${r.integration.status === "pending" ? "not signed in yet" : isDeviceless(r.integration.provider) ? "connected" : `connected · ${countOf(r.devices)}`}`);
      return;
    }
    const bad = results.filter(x => !x.r || x.r.error || x.r.integration.status !== "connected");
    if (bad.length) failed(`${results.length - bad.length} of ${results.length} connected. Not connected: ${bad.map(x => name(x.id)).join(", ")}`);
    else toast.success(`All ${results.length} integrations connected`);
  }

  const connected = integrations.filter(i => i.status === "connected").length;
  const errors = integrations.filter(i => i.status === "error").length;
  return (
    <>
      {/* One line: title, totals, Check All and Add Integration (phones: icons) */}
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className={pageTitle}>Integrations</h1>
        {integrations.length > 0 && (
          <>
            <span className="text-sm text-muted-foreground max-sm:order-last max-sm:w-full">
              {integrations.length} integration{integrations.length === 1 ? "" : "s"} · {connected} connected{errors ? <> · <span className="text-destructive">{errors} error{errors === 1 ? "" : "s"}</span></> : null}
            </span>
            <div className="ml-auto flex shrink-0 items-center gap-2">
              <Button variant="outline" onClick={checkAll} loading={checkingAll} aria-label="Check All" className="max-sm:h-9 max-sm:w-9 max-sm:px-0">
                <RefreshCw className="h-4 w-4 sm:mr-1.5" /><span className="max-sm:hidden">Check All</span>
              </Button>
              <Button onClick={() => setAdding(true)} aria-label="Add Integration" className="max-sm:h-9 max-sm:w-9 max-sm:px-0">
                <Plus className="h-4 w-4 sm:mr-1.5" /><span className="max-sm:hidden">Add Integration</span>
              </Button>
            </div>
          </>
        )}
      </div>
      {integrations.length ? (
        <div className={smallCardGrid}>
          {integrations.map(i => {
            const info = providerInfo(i.provider);
            const Icon = PROVIDER_ICONS[i.provider];
            const busy = checking.has(i.id);
            const found = i.status === "pending" ? "Sign in to connect" : i.statusMessage;
            return (
              <div key={i.id} className="ui-card relative flex min-w-0 flex-col rounded-xl border border-edge bg-card p-3 shadow-xs transition-colors hover:bg-accent/40 sm:p-4">
                <div className="flex items-center justify-between gap-2">
                  <ListTile icon={Icon} />
                  <StatusPill status={i.status} />
                </div>
                {/* The whole card opens the integration, or its device when it has just one (that page links back to the
                    integration); the Check button sits above that link */}
                <Link href={i.status === "connected" && i.onlyDevice ? deviceHref(i.number, i.onlyDevice) : `/integrations/${i.number}`} className="mt-2.5 min-w-0 font-semibold after:absolute after:inset-0 after:rounded-xl">
                  <span className="block wrap-break-word">{i.name}</span>
                </Link>
                <p className="wrap-break-word text-xs text-muted-foreground sm:text-sm">
                  {info?.label}<span className="max-sm:hidden">{(i.address ?? info?.methods.find(m => m.key === i.method)?.label) ? ` · ${i.address ?? info?.methods.find(m => m.key === i.method)?.label}` : ""}</span>
                </p>
                {found && (
                  <p className={cn("mt-1 wrap-break-word text-xs sm:text-sm", i.status === "error" ? "text-destructive" : "text-muted-foreground")}>
                    {found}{i.status === "connected" && i.link?.total ? <> <LinkChips link={i.link} /></> : null}
                  </p>
                )}
                <div className="mt-auto flex items-center justify-between gap-2 pt-3">
                  <span className="wrap-break-word text-xs text-muted-foreground">{i.checkedAt ? `Checked ${formatRecent(i.checkedAt)}` : "Never checked"}</span>
                  <Button size="sm" variant="outline" className="relative z-10 shrink-0 max-sm:h-8 max-sm:w-8 max-sm:px-0" onClick={() => check([i.id])} loading={busy} aria-label={`Check connection of ${i.name}`}>
                    <RefreshCw className="h-4 w-4 sm:mr-1.5" /><span className="max-sm:hidden">Check</span>
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyState icon={PlugZap} title="No integrations yet" description="Connect Shelly, Tuya, Reolink, Frigate, any camera with an address, Roborock, Broadlink, Apple HomePod or Spotify to manage their devices here, Weather for the forecast, Anthropic or OpenAI to build flows, scenes and dashboards by asking, and ElevenLabs to talk to Tiberius." action={<Button onClick={() => setAdding(true)}><Plus className="h-4 w-4 mr-1.5" />Add Integration</Button>} />
      )}
      <IntegrationForm open={adding} onOpenChange={setAdding} added={new Set(integrations.map(i => i.provider))} />
    </>
  );
}
