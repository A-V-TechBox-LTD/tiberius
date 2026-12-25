"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, LogIn, RefreshCw, ScanSearch } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import { RowsSkeleton } from "@/components/ui/skeleton";
import { useDateTime } from "@/components/DateTimeProvider";
import { COMPACT, IntegrationActions } from "@/components/integrations/IntegrationActions";
import { AddMatterDevice } from "@/components/integrations/MatterDevice";
import { DeviceGrid } from "@/components/integrations/DeviceGrid";
import { LinkChips, StatusPill } from "@/components/integrations/StatusPill";
import { ClientsTable } from "@/components/integrations/ClientsTable";
import { DevicesUnread, countOf } from "@/components/integrations/device-ui";
import { Segmented } from "@/components/ui/segmented";
import { isNetworkClient } from "@/lib/integrations/state";
import { cn } from "@/lib/utils";
import { pageTitle } from "@/lib/ui-conventions";
import { AddCamera } from "@/components/integrations/CameraDevice";
import { TUYA_REGIONS, addsDevices, providerInfo, spotifyRedirect, type IntegrationDevices, type IntegrationSummary } from "@/lib/integrations/types";
import { mergeDevices, useLive } from "@/lib/live-client";

// search: Check also searches the local network for devices not found there yet (Roborock; Tuya has Search for Devices)
async function fetchDevices(id: number, search = false): Promise<IntegrationDevices | null> {
  const res = await fetch(`/api/management/integrations/${id}/devices${search ? "?search=1" : ""}`, { cache: "no-store" }).catch(() => null);
  return res?.ok ? res.json() : null;
}

// One integration: one header line (Back to the Integrations page, except on phones, whose title bar has it; name, state, what it found, when it was checked, its actions; phones: icon buttons)
// over its devices as cards. The devices are read when the page opens and on Check (which also checks the connection);
// changes then arrive as they happen.
export function IntegrationDetail({ initial, signin }: { initial: IntegrationSummary; signin?: "ok" | "failed" | "address" }) {
  const router = useRouter();
  const path = usePathname(), query = useSearchParams();
  const { formatRecent } = useDateTime();
  const [group, setGroup] = useState<IntegrationDevices | null>(null);
  const [unread, setUnread] = useState(false);   // the first read failed: there is nothing to show
  const [checking, setChecking] = useState(false);
  const [finding, setFinding] = useState(false);

  const i = group?.integration ?? initial;
  const info = providerInfo(i.provider);
  // Signed in on the platform's own page: a Shelly account, Spotify
  const signInHref = i.provider === "shelly" && i.method === "oauth" ? `/api/management/shelly/start?id=${i.id}`
    : i.provider === "spotify" ? `/api/management/spotify/start?id=${i.id}` : null;

  useEffect(() => {
    let live = true;
    fetchDevices(initial.id).then(g => { if (!live) return; if (g) setGroup(g); setUnread(!g); });
    return () => { live = false; };
  }, [initial.id]);

  // Changes as they happen (the device hub, over the live stream); everything again after the stream reconnects
  useLive("devices", m => {
    if (m.integration.id !== initial.id) return;
    setGroup(g => g && { ...g, integration: m.integration, devices: mergeDevices(g.devices, m.devices), error: m.error, searching: m.searching });
  });
  useLive("connected", () => { fetchDevices(initial.id).then(g => { if (g) setGroup(g); }); });
  const searching = !!group?.searching;

  // Back from the platform's sign-in page: say how it went once, then drop the query
  const label = info?.label;
  useEffect(() => {
    if (!signin) return;
    if (signin === "ok") toast.success(`Signed in to ${label}`);
    else if (signin === "address") toast.error(spotifyRedirect(window.location.origin).problem ?? "Spotify doesn't accept this address.", { duration: 20000, closeButton: true });
    else toast.error(`${label} sign-in didn't complete. Try Sign In Again.`, { duration: 15000, closeButton: true });
    router.replace(path);
  }, [signin, router, path, label]);

  async function check() {
    setChecking(true);
    const g = await fetchDevices(i.id, true);
    setChecking(false);
    if (g) setGroup(g);
    else toast.error("Couldn't check the connection", { duration: 15000, closeButton: true });
  }

  // Tuya: new devices in the account, then the local network for the devices not reached there yet
  async function findDevices() {
    setFinding(true);
    const res = await fetch(`/api/management/integrations/${i.id}/search`, { method: "POST" }).catch(() => null);
    const d = await res?.json().catch(() => null);
    setFinding(false);
    if (res?.ok && d?.message) toast.success(d.message, { duration: 15000, closeButton: true });
    else toast.error(d?.error ?? "Couldn't search for devices", { duration: 15000, closeButton: true });
    const g = await fetchDevices(i.id);
    if (g) setGroup(g);
  }

  const devices = group?.devices ?? [];
  const clients = devices.filter(isNetworkClient), hardware = devices.length - clients.length;
  // Its tab is in the address: coming back from a client's page finds the clients again
  const tab = clients.length && query.get("tab") === "clients" ? "clients" : "devices";
  const offline = devices.filter(d => !d.online).length;
  const meta = [
    !addsDevices(i.provider) && info?.methods.find(m => m.key === i.method)?.label,
    i.address,
    i.region && `${TUYA_REGIONS.find(r => r.key === i.region)?.label ?? i.region} data center`,
    i.account,
    group && !group.error && !clients.length && countOf(devices),
    i.checkedAt && `checked ${formatRecent(i.checkedAt)}`,
    searching && "searching the local network…",
  ].filter(Boolean).join(" · ");

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
        <Link href="/management/integrations" className={cn(buttonVariants({ variant: "outline" }), "max-md:hidden")}><ArrowLeft className="h-4 w-4 mr-1.5" />Back</Link>
        <h1 className={cn(pageTitle, "min-w-0 wrap-break-word")}>{i.name}</h1>
        {/* The state and the Local / Cloud chips are part of the details line, which stands under the name until all of it fits in one line */}
        <span className={"text-sm text-muted-foreground max-xl:order-last max-xl:w-full"}>
          <span className="mr-1.5"><StatusPill status={i.status} /></span>
          {i.status === "connected" && i.link?.total ? <span className={"mr-1.5"}><LinkChips link={i.link} /></span> : null}
          {meta}{offline ? <> · <span className="whitespace-nowrap text-destructive">{offline} offline</span></> : null}
        </span>
        {clients.length > 0 && (
          <div className="max-md:order-last max-md:w-full">
            <Segmented value={tab} onChange={v => window.history.replaceState(null, "", v === "clients" ? `${path}?tab=clients` : path)}
              options={([["devices", "UniFi devices", hardware], ["clients", "Clients", clients.length]] as const).map(([value, label, n]) => ({ value, label: <>{label} <span className="tabular-nums opacity-65">{n}</span></> }))} />
          </div>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Button variant="outline" onClick={check} loading={checking} aria-label="Check" title="Check" className={COMPACT.button}><RefreshCw className={COMPACT.icon} /><span className={COMPACT.text}>Check</span></Button>
          {i.provider === "tuya" && (
            <Button variant="outline" onClick={findDevices} loading={finding || searching} aria-label="Search for Devices" title="Search for Devices" className={COMPACT.button}><ScanSearch className={COMPACT.icon} /><span className={COMPACT.text}>Search for Devices</span></Button>
          )}
          {i.provider === "rtsp" && <AddCamera first={!!group && !group.error && !devices.length} onAdded={async () => { const g = await fetchDevices(i.id); if (g) setGroup(g); }} />}
          {i.provider === "matter" && <AddMatterDevice integration={i} first={!!group && !group.error && !devices.length} onAdded={async () => { const g = await fetchDevices(i.id); if (g) setGroup(g); }} />}
          {signInHref && (
            <a href={signInHref} aria-label={i.status === "pending" ? "Sign In" : "Sign In Again"} title={i.status === "pending" ? "Sign In" : "Sign In Again"} className={cn(buttonVariants({ variant: i.status === "connected" ? "outline" : "default" }), COMPACT.button)}>
              <LogIn className={COMPACT.icon} /><span className={COMPACT.text}>{i.status === "pending" ? "Sign In" : "Sign In Again"}</span>
            </a>
          )}
          <IntegrationActions integration={i} onSaved={setGroup} />
        </div>
      </div>
      {i.status === "error" && i.statusMessage && !group?.error && <p className="mb-3 text-sm text-destructive">{i.statusMessage}</p>}

      {group && tab === "clients" ? <ClientsTable integration={i} clients={clients} /> : group ? <DeviceGrid titled={clients.length > 0} group={{ ...group, devices: devices.filter(d => !isNetworkClient(d)) }} onChange={f => setGroup(g => g && f(g))} /> : unread ? <DevicesUnread onRetry={async () => { const g = await fetchDevices(i.id); if (g) setGroup(g); }} /> : <RowsSkeleton rows={6} boxed />}
    </>
  );
}
