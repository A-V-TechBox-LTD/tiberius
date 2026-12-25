"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, PlugZap, RefreshCw, Search, SearchX, X } from "lucide-react";
import { buttonVariants } from "@/components/ui/button-variants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { EmptyState } from "@/components/ui/empty-state";
import { RowsSkeleton } from "@/components/ui/skeleton";
import { Pagination } from "@/components/ui/pagination";
import { ListSection } from "@/components/ui/inset-list";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { deviceKey, type Area } from "@/lib/location/area-types";
import { DeviceRow, deviceHref, isOn, onlySwitch, runControl, stateOf, stateText, powerSwitchesOf, toggle, DevicesUnread, failed, type DeviceItem, type DeviceUpdate } from "@/components/integrations/device-ui";
import { ViaChip } from "@/components/integrations/StatusPill";
import { PROVIDER_ICONS } from "@/lib/integrations/icons";
import { DEVICE_KINDS, formatPower, type Device, type DeviceKind } from "@/lib/integrations/types";
import { COMPACT } from "@/components/integrations/IntegrationActions";
import { cn } from "@/lib/utils";
import { useDeviceGroups } from "@/lib/use-device-groups";
import { pageTitle } from "@/lib/ui-conventions";
import { clientConnected, clientState, isNetworkClient, whereOf } from "@/lib/integrations/state";
import { LIST_SIZE, LIST_SIZES } from "@/lib/pagination";
import { addressSort } from "@/lib/addresses";

// Management → Devices: every integration's devices in one list built for hundreds of them. Read when the page opens
// and on Refresh; changes then arrive as they happen (the device hub, over the live stream).

type Status = "all" | "online" | "offline" | "on" | "off";
type SortKey = "name" | "type" | "integration" | "area" | "address" | "status";

const STATUSES: { value: Status; label: string }[] = [
  { value: "all", label: "Any status" }, { value: "online", label: "Online" }, { value: "offline", label: "Offline" },
  { value: "on", label: "On" }, { value: "off", label: "Off" },
];
type Kind = DeviceKind | "client";
// What a device is in this list: a network client isn't the network's own hardware
const kindOf = (d: Device): Kind => isNetworkClient(d) ? "client" : d.kind;
const kindName = (k: Kind) => k === "client" ? "Network client" : DEVICE_KINDS[k];
const plural = (word: string) => /(s|sh|ch|x)$/i.test(word) ? `${word}es` : `${word}s`;

function matchesStatus(d: Device, s: Status) {
  const online = isNetworkClient(d) ? clientConnected(d) : d.online;
  if (s === "online") return online;
  if (s === "offline") return !online;
  if (s === "on") return isOn(d);
  if (s === "off") return d.online && powerSwitchesOf(d).length > 0 && !isOn(d);
  return true;
}

// Where a device is reached: its own address, else its integration's (a camera behind its NVR or Frigate), else the cloud
const addressOf = ({ integration: i, device: d }: DeviceItem) => d.ip ?? i.address?.replace(/:\d+$/, "") ?? (i.hosts?.length === 1 ? i.hosts[0] : null) ?? "Cloud";
function compare(a: DeviceItem, b: DeviceItem, key: SortKey, areaOf: (x: DeviceItem) => string | undefined): number {
  const x = a.device, y = b.device;
  switch (key) {
    case "name": return x.name.localeCompare(y.name);
    case "type": return kindName(kindOf(x)).localeCompare(kindName(kindOf(y)));
    case "integration": return a.integration.name.localeCompare(b.integration.name);
    case "status": return Number(matchesStatus(y, "online")) - Number(matchesStatus(x, "online"));
    case "area": return (areaOf(a) ?? "~").localeCompare(areaOf(b) ?? "~");
    case "address": return addressSort(addressOf(a)).localeCompare(addressSort(addressOf(b)));
  }
}

export function DevicesPage() {
  const router = useRouter();
  const { groups, unread, read, change } = useDeviceGroups();
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  const [integration, setIntegration] = useState("all");
  const [kind, setKind] = useState<"all" | Kind>("all");
  const [area, setArea] = useState("all");
  const [areas, setAreas] = useState<Area[]>([]);
  const [status, setStatus] = useState<Status>("all");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "name", desc: false });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(LIST_SIZE);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/location/areas", { cache: "no-store" }).then(r => r.ok ? r.json() : null).then((j: { areas: Area[] } | null) => { if (live && j) setAreas(j.areas); }).catch(() => {});
    return () => { live = false; };
  }, []);

  async function refresh() {
    setRefreshing(true);
    if (!await read()) failed("Couldn't read the devices");
    setRefreshing(false);
  }

  // Network clients only when that kind is chosen: there can be hundreds
  const everything = useMemo<DeviceItem[]>(() => (groups ?? []).flatMap(g => g.devices.map(device => ({ integration: g.integration, device }))), [groups]);
  const all = useMemo(() => everything.filter(x => isNetworkClient(x.device) === (kind === "client")), [everything, kind]);
  const kinds = useMemo(() => ([...Object.keys(DEVICE_KINDS), "client"] as Kind[]).filter(k => everything.some(i => kindOf(i.device) === k)), [everything]);

  const areaOf = useMemo(() => {
    const names = new Map(areas.flatMap(a => a.devices.map(k => [k, a.name] as const)));
    return (x: DeviceItem) => names.get(deviceKey(x.integration.id, x.device.id));
  }, [areas]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = all.filter(({ integration: i, device: d }) =>
      (integration === "all" || String(i.id) === integration) && (kind === "all" || kindOf(d) === kind) && matchesStatus(d, status) &&
      (area === "all" || (area === "none" ? !areas.some(a => a.devices.includes(deviceKey(i.id, d.id))) : !!areas.find(a => String(a.id) === area)?.devices.includes(deviceKey(i.id, d.id)))) &&
      (!q || [d.name, d.model, d.ip, d.id].some(v => v?.toLowerCase().includes(q))));
    return list.sort((a, b) => (sort.desc ? -1 : 1) * compare(a, b, sort.key, areaOf) || a.device.name.localeCompare(b.device.name));
  }, [all, search, integration, kind, area, areas, areaOf, status, sort]);

  const pages = Math.max(1, Math.ceil(shown.length / pageSize));
  const current = Math.min(page, pages);
  const rows = shown.slice((current - 1) * pageSize, current * pageSize);
  const filtered = !!search.trim() || integration !== "all" || kind !== "all" || area !== "all" || status !== "all";

  const update = (x: DeviceItem): DeviceUpdate => f => change(x.integration.id, x.device.id, f);

  async function press(item: DeviceItem, key: string, label: string) {
    setBusy(`${item.device.id}:${key}`);
    await runControl(item.integration, item.device, key, label);
    setBusy(null);
  }

  function filter<T>(set: (v: T) => void) { return (v: T) => { set(v); setPage(1); }; }
  function clear() { setSearch(""); setIntegration("all"); setKind("all"); setArea("all"); setStatus("all"); setPage(1); }
  // A network client is never "on" or "off"
  function chooseKind(k: "all" | Kind) { setKind(k); if (k === "client" && (status === "on" || status === "off")) setStatus("all"); setPage(1); }
  function sortBy(key: SortKey) { setSort(s => ({ key, desc: s.key === key ? !s.desc : false })); }

  const online = all.filter(i => matchesStatus(i.device, "online")).length;
  // The words for what is listed: devices are online or offline, network clients connected or not
  const clients = kind === "client";
  const words = clients ? { one: "client", on: "connected", off: "not connected" } : { one: "device", on: "online", off: "offline" };
  const labelOf = (s: { value: Status; label: string }) => clients && s.value === "online" ? "Connected" : clients && s.value === "offline" ? "Not connected" : s.label;
  const on = all.filter(i => isOn(i.device)).length;
  const metered = all.filter(i => i.device.online && i.device.power !== undefined);
  const power = metered.reduce((n, i) => n + (i.device.power ?? 0), 0);
  const failures = (groups ?? []).filter(g => g.error);

  const header = (key: SortKey, label: string, className?: string) => (
    <th className={cn("px-3 py-2 text-left font-medium text-muted-foreground whitespace-nowrap", className)} aria-sort={sort.key === key ? (sort.desc ? "descending" : "ascending") : undefined}>
      <button type="button" onClick={() => sortBy(key)} className="inline-flex items-center gap-1 hover:text-foreground">
        {label}
        {sort.key === key && (sort.desc ? <ArrowDown className="h-3.5 w-3.5" /> : <ArrowUp className="h-3.5 w-3.5" />)}
      </button>
    </th>
  );

  // Phone chips: one tap for the usual filters
  const chips: { label: string; active: boolean; pick: () => void }[] = [
    { label: "All", active: kind === "all" && status === "all", pick: () => { setKind("all"); setStatus("all"); setPage(1); } },
    ...(clients ? [] : [{ label: "On", active: status === "on", pick: () => { setStatus(status === "on" ? "all" : "on"); setPage(1); } }]),
    { label: `${clients ? "Not connected" : "Offline"} ${all.length - online}`, active: status === "offline", pick: () => { setStatus(status === "offline" ? "all" : "offline"); setPage(1); } },
    ...kinds.map(k => ({ label: plural(kindName(k)), active: kind === k, pick: () => chooseKind(kind === k ? "all" : k) })),
  ];

  return (
    <>
      {/* One toolbar: title, search, filters and Refresh (phones: title and Refresh, then search and chips) */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className={cn(pageTitle, "mr-2")}>Devices</h1>
        {groups && groups.length > 0 && (
          <>
            <div className="relative order-last w-full min-w-0 md:order-none md:w-48 2xl:w-72">
              <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" value={search} onChange={e => filter(setSearch)(e.target.value)} placeholder={`Search ${all.length} ${words.one}${all.length === 1 ? "" : "s"}`} title="Name, model or IP" aria-label="Search devices" className="pl-9" />
            </div>
            <div className="hidden flex-wrap items-center gap-2 md:flex">
              {groups.length > 1 && (
                <Select value={integration} onValueChange={filter(setIntegration)}>
                  <SelectTrigger aria-label="Integration" className="w-auto min-w-40"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All integrations</SelectItem>
                    {groups.map(g => <SelectItem key={g.integration.id} value={String(g.integration.id)}>{g.integration.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
              <Select value={kind} onValueChange={v => chooseKind(v as "all" | Kind)}>
                <SelectTrigger aria-label="Type" className="w-auto min-w-32"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All types</SelectItem>
                  {kinds.map(k => <SelectItem key={k} value={k}>{kindName(k)}</SelectItem>)}
                </SelectContent>
              </Select>
              {areas.length > 0 && (
                <Select value={area} onValueChange={filter(setArea)}>
                  <SelectTrigger aria-label="Area" className="w-auto min-w-32"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All areas</SelectItem>
                    {areas.map(a => <SelectItem key={a.id} value={String(a.id)}>{a.name}</SelectItem>)}
                    <SelectItem value="none">No area</SelectItem>
                  </SelectContent>
                </Select>
              )}
              <Select value={status} onValueChange={v => filter(setStatus)(v as Status)}>
                <SelectTrigger aria-label="Status" className="w-auto min-w-32"><SelectValue /></SelectTrigger>
                <SelectContent>{STATUSES.filter(s => !clients || !["on", "off"].includes(s.value)).map(s => <SelectItem key={s.value} value={s.value}>{labelOf(s)}</SelectItem>)}</SelectContent>
              </Select>
              {filtered && <Button variant="ghost" size="sm" onClick={clear}><X className="h-4 w-4 mr-1" />Clear filters</Button>}
            </div>
            <Button variant="outline" onClick={refresh} loading={refreshing} aria-label="Refresh" title="Refresh" className={cn("ml-auto", COMPACT.button)}>
              <RefreshCw className={COMPACT.icon} /><span className={COMPACT.text}>Refresh</span>
            </Button>
          </>
        )}
      </div>
      {unread ? <DevicesUnread onRetry={read} />
        : !groups ? <RowsSkeleton rows={8} boxed />
        : !groups.length ? <EmptyState icon={PlugZap} title="No devices yet" description="Add an integration to see its devices here." action={<Link href="/management/integrations" className={buttonVariants()}>Go to Integrations</Link>} />
        : (
          <>
            <div className="mb-4 flex gap-2 overflow-x-auto pb-1 md:hidden">
              {chips.map(c => (
                <button key={c.label} type="button" onClick={c.pick} aria-pressed={c.active}
                  className={cn("shrink-0 rounded-full border px-3 py-1 text-sm transition-colors", c.active ? "border-brand bg-brand/10 font-medium text-brand" : "border-edge bg-card text-foreground")}>
                  {c.label}
                </button>
              ))}
            </div>

            {failures.map(g => (
              <p key={g.integration.id} className="mb-3 text-sm text-destructive">
                <Link href={`/management/integrations/${g.integration.number}`} className="font-medium underline-offset-2 hover:underline">{g.integration.name}</Link>: {g.error}
              </p>
            ))}

            {!everything.length ? (
              <EmptyState icon={PlugZap} title="No devices" description="The integrations gave no devices. Open one to sign in or check it." action={<Link href="/management/integrations" className={buttonVariants({ size: "sm", variant: "outline" })}>Go to Integrations</Link>} />
            ) : !shown.length ? (
              <EmptyState icon={SearchX} title="No matching devices" description="Try other words, or clear the filters." action={<Button size="sm" variant="outline" onClick={clear}>Clear filters</Button>} />
            ) : (
              <>
                {/* Phone: grouped by integration, a single switch works in place */}
                <div className="md:hidden">
                  {Object.entries(rows.reduce<Record<string, DeviceItem[]>>((acc, r) => { (acc[r.integration.name] ??= []).push(r); return acc; }, {})).map(([name, items]) => (
                    <ListSection key={name} header={name}>
                      {items.map(item => <DeviceRow key={item.device.id} item={item} onChange={update(item)} />)}
                    </ListSection>
                  ))}
                </div>

                {/* Desktop: the full-width table */}
                <div className="ui-card @container hidden overflow-x-auto rounded-xl border border-edge bg-card shadow-xs md:block">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border bg-muted/30">
                        {header("name", "Name")}
                        {header("type", "Type")}
                        {header("integration", "Integration", "@max-4xl:hidden")}
                        {header("status", "Status")}
                        {header("area", "Area")}
                        {header("address", "Address", "@max-7xl:hidden")}
                        <th className="px-3 py-2 text-right font-medium text-muted-foreground whitespace-nowrap">State</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(item => {
                        const { integration: i, device: d } = item;
                        const sw = onlySwitch(d);
                        const switches = powerSwitchesOf(d);
                        const covers = d.kind === "cover" ? d.controls.filter(c => c.type === "button" && /:(open|close)$/.test(c.key)) : [];
                        const href = deviceHref(i.number, d.id);
                        const Icon = PROVIDER_ICONS[i.provider];
                        return (
                          <tr key={`${i.id}:${d.id}`} onClick={e => { if (!(e.target as Element).closest("button,a,[role=switch]")) router.push(href); }}
                            className="cursor-pointer border-b border-border transition-colors last:border-0 hover:bg-muted/20">
                            <td className="max-w-80 px-3 py-2">
                              <Link href={href} className="flex min-w-0 items-center gap-2.5">
                                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-brand"><Icon className="h-4 w-4" /></span>
                                <span className="wrap-break-word font-medium">{d.name}</span>
                                {d.model && <span className="wrap-break-word text-xs text-muted-foreground @max-6xl:hidden">{d.model}</span>}
                              </Link>
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">{kindName(kindOf(d))}</td>
                            <td className="px-3 py-2 @max-4xl:hidden">{i.name}</td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <span className="inline-flex items-center gap-1.5">
                                <span aria-hidden className={cn("h-2 w-2 rounded-full", !d.online ? "bg-destructive" : isNetworkClient(d) && !clientConnected(d) ? "bg-muted-foreground/60" : "bg-success")} />
                                {isNetworkClient(d) ? clientState(d) : d.online ? "Online" : "Offline"}
                                <ViaChip device={d} />
                              </span>
                            </td>
                            <td className={cn("px-3 py-2", !areaOf(item) && "text-muted-foreground")}>{areaOf(item) ?? "No area"}</td>
                            <td className="px-3 py-2 whitespace-nowrap tabular-nums text-muted-foreground @max-7xl:hidden">{addressOf(item)}</td>
                            <td className="px-3 py-2 text-right whitespace-nowrap">
                              {!d.online || isNetworkClient(d) ? <span className="text-muted-foreground">{whereOf(d) ?? "—"}</span>
                                : sw ? <Switch checked={sw.on} onCheckedChange={v => toggle(item, sw.key, v, update(item))} aria-label={`${d.name}: ${sw.label}`} />
                                : switches.length ? <span className="text-muted-foreground">{switches.filter(c => c.on).length} of {switches.length} on</span>
                                : covers.length ? (
                                  <span className="inline-flex items-center gap-1.5">
                                    {stateOf(d) && <span className="mr-1 text-muted-foreground">{stateOf(d)!.value}</span>}
                                    {covers.map(c => (
                                      <Button key={c.key} size="sm" variant="outline" className="h-7" loading={busy === `${d.id}:${c.key}`} disabled={!!busy} onClick={() => press(item, c.key, c.label)}>{c.label}</Button>
                                    ))}
                                  </span>
                                ) : <span className="text-muted-foreground">{stateOf(d) ? stateText(stateOf(d)!) : d.readings.find(r => r.group !== "diagnostic" && !/battery/i.test(r.label))?.value ?? "—"}</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {/* One line (a phone leaves out how many are online: the rest says it); where both don't fit, the pages go above the totals */}
                <div className="flex flex-wrap-reverse items-center gap-x-4 max-md:justify-center">
                  <p className="mt-4 text-sm text-muted-foreground md:shrink-0 md:whitespace-nowrap">
                    {filtered ? `${shown.length} of ` : ""}{all.length} {words.one}{all.length === 1 ? "" : "s"} · <span className="max-md:hidden">{online} {words.on} · </span><span className={cn("whitespace-nowrap", !clients && all.length > online && "text-destructive")}>{all.length - online} {words.off}</span>{!clients && ` · ${on} on`}{metered.length ? <> · <span className="whitespace-nowrap">{formatPower(power)} now</span></> : ""}
                  </p>
                  {shown.length > LIST_SIZES[0] && <div className="min-w-0 grow basis-[21rem]"><Pagination sizes={LIST_SIZES} page={current} pages={pages} pageSize={pageSize} onPage={setPage} onPageSize={n => { setPageSize(n); setPage(1); }} /></div>}
                </div>
              </>
            )}
          </>
        )}
    </>
  );
}
