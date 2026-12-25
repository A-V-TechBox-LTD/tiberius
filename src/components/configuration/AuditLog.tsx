"use client";

import { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ClipboardList, Search, SearchX, SlidersHorizontal, X } from "lucide-react";
import { Pagination } from "@/components/ui/pagination";
import { DEFAULT_PAGE_SIZE, pageSizeFrom } from "@/lib/pagination";
import { pageWrapper, pageInner } from "@/lib/ui-conventions";
import { useDateTime } from "@/components/DateTimeProvider";
import { PageHeader } from "@/components/ui/page-header";
import { AUDIT_CATEGORIES, AUDIT_PERIODS, formatAuditEvent } from "@/lib/audit-format";
import { RowsSkeleton } from "@/components/ui/skeleton";
import { LoadFailed } from "@/components/ui/load";
import { PULL_REFRESH } from "@/components/MobileShell";
import { EmptyState } from "@/components/ui/empty-state";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { ListSection, ListRow, ListMenu } from "@/components/ui/inset-list";

interface Entry {
  id: number;
  userEmail: string | null;
  action: string;
  resource: string;
  detail: string | null;
  ip: string | null;
  createdAt: string;
}

interface Filters { q: string; category: string; user: string; period: string }
const NO_FILTERS: Filters = { q: "", category: "all", user: "all", period: "all" };
const SEARCH_DELAY_MS = 300;

// Configuration → Audit: every sign-in and change
export function AuditLog() {
  const { formatDateTime, formatDate } = useDateTime();
  const [filtering, setFiltering] = useState(false); // the phone's Filter sheet
  const [logs, setLogs] = useState<Entry[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  // Remembered on this device (a convenience; storage may be unavailable)
  const [pageSize, setPageSize] = useState(() => {
    try { return pageSizeFrom(localStorage.getItem("audit-page-size")); } catch { return DEFAULT_PAGE_SIZE; }
  });
  const [total, setTotal] = useState(0);
  const [all, setAll] = useState(0);
  const [users, setUsers] = useState<string[]>([]);
  const [capped, setCapped] = useState(false);
  const [shownKey, setShownKey] = useState<string | null>(null); // the filters and page the list on screen belongs to
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [search, setSearch] = useState(""); // what is typed; copied into filters.q after a short pause
  const [failed, setFailed] = useState(false);
  const [reads, setReads] = useState(0); // read again: Try Again, or a pull on a phone
  const request = useRef(0);

  const key = JSON.stringify([filters, page, pageSize]);
  const loaded = shownKey !== null;
  const loading = shownKey !== key && !failed;
  const filtered = filters.q !== "" || filters.category !== "all" || filters.user !== "all" || filters.period !== "all";
  const filterCount = (["category", "user", "period"] as const).filter(k => filters[k] !== "all").length;
  // A phone lists entries under a header per day (in the configured timezone and date format), as in iOS Mail
  const days: { day: string; logs: Entry[] }[] = [];
  for (const log of logs) {
    const day = formatDate(log.createdAt);
    if (days.at(-1)?.day === day) days.at(-1)!.logs.push(log);
    else days.push({ day, logs: [log] });
  }
  const timeOf = (log: Entry) => formatDateTime(log.createdAt).replace(formatDate(log.createdAt), "").trim();
  const set = (patch: Partial<Filters>) => { setFilters(f => ({ ...f, ...patch })); setPage(1); };
  const again = () => { setFailed(false); setShownKey(null); setReads(n => n + 1); };
  const changePageSize = (n: number) => {
    setPageSize(n); setPage(1);
    try { localStorage.setItem("audit-page-size", String(n)); } catch {}
  };
  const clear = () => { setSearch(""); setFilters(NO_FILTERS); setPage(1); };

  useEffect(() => {
    const t = setTimeout(() => { if (search.trim() !== filters.q) set({ q: search.trim() }); }, SEARCH_DELAY_MS);
    return () => clearTimeout(t);
  }, [search, filters.q]);

  useEffect(() => {
    const id = ++request.current;
    const shown = JSON.stringify([filters, page, pageSize]);
    const params = new URLSearchParams({ page: String(page), size: String(pageSize) });
    if (filters.q) params.set("q", filters.q);
    for (const k of ["category", "user", "period"] as const) if (filters[k] !== "all") params.set(k, filters[k]);
    fetch(`/api/configuration/audit?${params}`).then(r => r.ok ? r.json() : Promise.reject(new Error(String(r.status)))).then(d => {
      if (id !== request.current) return; // a newer search or filter has replaced this one
      setFailed(false);
      setLogs(d.logs ?? []); setPages(d.pages ?? 1); setTotal(d.total ?? 0); setAll(d.all ?? 0);
      setUsers(d.users ?? []); setCapped(!!d.capped); setShownKey(shown);
    }).catch(() => { if (id === request.current) setFailed(true); });
  }, [filters, page, pageSize, reads]);

  useEffect(() => {
    const read = () => setReads(n => n + 1);
    addEventListener(PULL_REFRESH, read);
    return () => removeEventListener(PULL_REFRESH, read);
  }, []);

  return (
    <div className={pageWrapper}>
      <div className={pageInner}>
        <PageHeader
          title="Audit Log"
          description="Every sign-in and change, newest first."
          actions={loaded && <span className="text-sm text-muted-foreground">{filtered ? `${total} of ` : ""}{all} {all === 1 ? "entry" : "entries"}</span>}
        />
        {loaded && all > 0 && (
          <div className="mb-4 flex flex-col gap-2 lg:flex-row lg:items-center">
            <div className="flex items-center gap-2 lg:flex-1">
            <div className="relative min-w-0 flex-1">
              <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search events, users, IPs, dates…"
                aria-label="Search the audit log"
                className="pl-9"
              />
            </div>
            {/* A phone: one Filter button for the three filters (they don't fit side by side) */}
            <Button variant={filterCount ? "default" : "outline"} size="icon" className="relative shrink-0 md:hidden" aria-label={filterCount ? `Filters, ${filterCount} on` : "Filters"} onClick={() => setFiltering(true)}>
              <SlidersHorizontal className="h-4 w-4" />
            </Button>
            </div>
            <div className="grid grid-cols-3 gap-2 max-md:hidden lg:flex">
              <Select value={filters.category} onValueChange={v => set({ category: v })}>
                <SelectTrigger aria-label="Event type" className="min-w-0 lg:w-40"><span className="truncate"><SelectValue /></span></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All events</SelectItem>
                  {AUDIT_CATEGORIES.map(c => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={filters.user} onValueChange={v => set({ user: v })}>
                <SelectTrigger aria-label="User" className="min-w-0 lg:w-44"><span className="truncate"><SelectValue /></span></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All users</SelectItem>
                  {users.map(u => <SelectItem key={u} value={u}>{u}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={filters.period} onValueChange={v => set({ period: v })}>
                <SelectTrigger aria-label="Time" className="min-w-0 lg:w-40"><span className="truncate"><SelectValue /></span></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Any time</SelectItem>
                  {AUDIT_PERIODS.map(p => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {(filtered || search) && (
              <Button variant="ghost" size="sm" onClick={clear} className="self-start max-md:hidden lg:self-auto">
                <X className="h-4 w-4 mr-1" />Clear filters
              </Button>
            )}
          </div>
        )}
        {capped && <p className="mb-3 text-xs text-muted-foreground">Search covers the latest 50,000 entries. Add a filter to look further back.</p>}
        {failed ? (
          <LoadFailed what="the audit log" retry={again} />
        ) : !loaded ? (
          <RowsSkeleton rows={6} boxed />
        ) : all === 0 ? (
          <EmptyState icon={ClipboardList} title="No activity yet" description="Sign-ins and changes will appear here as they happen." />
        ) : logs.length === 0 ? (
          <EmptyState icon={SearchX} title="No matching entries" description="Try other words, or clear the filters." action={<Button size="sm" variant="outline" onClick={clear}>Clear filters</Button>} />
        ) : (
          <div className={`transition-opacity ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
            {/* Phone: a grouped list per day; the event wraps, then who, when and from where */}
            <div className="md:hidden">
              {days.map(({ day, logs: entries }) => (
                <ListSection key={day} header={day}>
                  {entries.map(log => (
                    <ListRow
                      key={log.id}
                      label={<span className="whitespace-normal">{formatAuditEvent(log.action, log.resource, log.detail)}</span>}
                      sublabel={[log.userEmail ?? "System", timeOf(log), log.ip].filter(Boolean).join(" · ")}
                    />
                  ))}
                </ListSection>
              ))}
            </div>
            {/* Desktop: table */}
            <div className="hidden md:block overflow-x-auto ui-card rounded-lg border border-edge bg-card">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/30">
                    <th className="px-3 py-2 text-left font-medium text-muted-foreground whitespace-nowrap">Time</th>
                    <th className="px-3 py-2 text-left font-medium text-muted-foreground whitespace-nowrap">User</th>
                    <th className="px-3 py-2 text-left font-medium text-muted-foreground">Event</th>
                    <th className="px-3 py-2 text-left font-medium text-muted-foreground whitespace-nowrap">IP</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map(log => (
                    <tr key={log.id} className="border-b border-border last:border-0 hover:bg-muted/20 transition-colors">
                      <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">{formatDateTime(log.createdAt)}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{log.userEmail ?? "—"}</td>
                      <td className="px-3 py-2">{formatAuditEvent(log.action, log.resource, log.detail)}</td>
                      <td className="px-3 py-2 whitespace-nowrap text-muted-foreground text-xs font-mono">{log.ip ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        <Dialog open={filtering} onOpenChange={setFiltering}>
          <DialogContent>
            <DialogHeader><DialogTitle>Filter</DialogTitle></DialogHeader>
            <ListSection>
              <ListMenu label="Event" value={filters.category} options={[{ value: "all", label: "All events" }, ...AUDIT_CATEGORIES]} onChange={v => set({ category: v })} />
              <ListMenu label="User" value={filters.user} options={[{ value: "all", label: "All users" }, ...users.map(u => ({ value: u, label: u }))]} onChange={v => set({ user: v })} />
              <ListMenu label="Time" value={filters.period} options={[{ value: "all", label: "Any time" }, ...AUDIT_PERIODS]} onChange={v => set({ period: v })} />
            </ListSection>
            {filterCount > 0 && (
              <ListSection>
                <ListRow label="Clear Filters" tone="destructive" onClick={() => set({ category: "all", user: "all", period: "all" })} />
              </ListSection>
            )}
            <DialogFooter><Button onClick={() => setFiltering(false)}>Done</Button></DialogFooter>
          </DialogContent>
        </Dialog>
        {loaded && !failed && logs.length > 0 && (
          <Pagination page={page} pages={pages} pageSize={pageSize} onPage={setPage} onPageSize={changePageSize} disabled={loading} />
        )}
      </div>
    </div>
  );
}
