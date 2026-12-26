"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TabActions } from "@/components/ui/tab-card";
import { useDateTime } from "@/components/DateTimeProvider";
import { DeviceIcon } from "@/components/integrations/DeviceCard";
import { DeviceRow, deviceHref } from "@/components/integrations/device-ui";
import { clientConnected, clientState, whereOf } from "@/lib/integrations/state";
import type { Device, IntegrationSummary } from "@/lib/integrations/types";
import { LIST_SIZE, LIST_SIZES } from "@/lib/pagination";
import { addressSort } from "@/lib/addresses";
import { cn } from "@/lib/utils";

const ORDERS = { connected: "Connected first", name: "By name", address: "By address" };
type Order = keyof typeof ORDERS;
const modelOf = (d: Device) => d.model === "Network client" ? undefined : d.model;

// The network's clients (phones, computers, things) on its integration's page: one list, those connected first
export function ClientsTable({ integration, clients }: { integration: IntegrationSummary; clients: Device[] }) {
  const router = useRouter();
  const { formatRecent } = useDateTime();
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<Order>("connected");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(LIST_SIZE);

  const shown = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return clients.filter(d => words.every(w => `${d.name} ${d.model ?? ""} ${d.ip ?? ""} ${d.id.slice(7)} ${whereOf(d) ?? ""} ${clientState(d)}`.toLowerCase().includes(w)))
      .sort((a, b) => (order === "connected" ? Number(clientConnected(b)) - Number(clientConnected(a)) : order === "address" ? addressSort(a.ip ?? "~").localeCompare(addressSort(b.ip ?? "~")) : 0) || a.name.localeCompare(b.name));
  }, [clients, query, order]);
  const pages = Math.max(1, Math.ceil(shown.length / pageSize)), current = Math.min(page, pages);
  const rows = shown.slice((current - 1) * pageSize, current * pageSize);
  const on = clients.filter(clientConnected).length;

  return (
    <>
      <TabActions>
        <label className="relative block min-w-0 flex-1 md:max-w-64">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" value={query} onChange={e => { setQuery(e.target.value); setPage(1); }} placeholder="Search" title="Name, maker, address or where it is connected" aria-label="Search clients" className="pl-9" />
        </label>
        <Select value={order} onValueChange={v => { setOrder(v as Order); setPage(1); }}>
          <SelectTrigger aria-label="Order" className="w-auto shrink-0 gap-2"><SelectValue /></SelectTrigger>
          <SelectContent>{Object.entries(ORDERS).map(([k, label]) => <SelectItem key={k} value={k}>{label}</SelectItem>)}</SelectContent>
        </Select>
        <p className="text-sm text-muted-foreground max-md:w-full md:order-first">{on} connected · {clients.length - on} not connected</p>
      </TabActions>

      {!rows.length ? <p className="py-10 text-center text-sm text-muted-foreground">Nothing matches</p> : (
        <>
          <div className="md:hidden">
            <div className="inset-list">{rows.map(device => <DeviceRow key={device.id} item={{ integration, device }} onChange={() => {}} />)}</div>
          </div>
          <div className="@container hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/30 text-left text-muted-foreground *:px-3 @max-xl:*:px-2 *:py-2 *:first:pl-5 *:last:pr-5 *:font-medium *:whitespace-nowrap">
                  <th>Name</th><th>Status</th><th>Connected to</th><th>Address</th><th className="text-right @max-xl:hidden">Last seen</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(d => {
                  const href = deviceHref(integration.number, d.id), connected = clientConnected(d), state = clientState(d);
                  return (
                    <tr key={d.id} onClick={e => { if (!(e.target as Element).closest("a")) router.push(href); }} className="cursor-pointer border-b border-border transition-colors last:border-0 hover:bg-muted/20 *:px-3 @max-xl:*:px-2 *:py-2 *:first:pl-5 *:last:pr-5">
                      <td className="max-w-96">
                        <Link href={href} className="flex min-w-0 items-center gap-2.5">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-brand"><DeviceIcon device={d} /></span>
                          <span className="min-w-0 wrap-break-word"><span className="font-medium">{d.name}</span> {modelOf(d) && <span className="ml-1 text-xs text-muted-foreground">{modelOf(d)}</span>}</span>
                        </Link>
                      </td>
                      <td className="whitespace-nowrap">
                        <span className={cn("inline-flex items-center gap-1.5", !connected && (state === "Blocked" ? "text-destructive" : "text-muted-foreground"))}>
                          <span aria-hidden className={cn("h-2 w-2 rounded-full", connected ? "bg-success" : state === "Blocked" ? "bg-destructive" : "bg-muted-foreground/60")} />{state}
                        </span>
                      </td>
                      <td className={cn(!whereOf(d) && "text-muted-foreground")}>{whereOf(d) ?? "—"}</td>
                      <td className="whitespace-nowrap text-muted-foreground tabular-nums">{d.ip ?? "—"}</td>
                      <td className="text-right whitespace-nowrap text-muted-foreground tabular-nums @max-xl:hidden">{d.seen ? formatRecent(d.seen) : connected ? "Now" : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {shown.length > LIST_SIZES[0] && <div className="border-t px-5 pb-3"><Pagination sizes={LIST_SIZES} page={current} pages={pages} pageSize={pageSize} onPage={setPage} onPageSize={n => { setPageSize(n); setPage(1); }} /></div>}
        </>
      )}
    </>
  );
}
