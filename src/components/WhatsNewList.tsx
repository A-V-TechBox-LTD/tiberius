"use client";

import { useRef, useState } from "react";
import { Search, SearchX } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Pagination } from "@/components/ui/pagination";
import { WHATS_NEW_SIZE_COOKIE, type WhatsNewEntry } from "@/lib/whats-new";

// What's New list: search (title, description and the date as shown), then one page of entries and Pagination.
// Entries arrive newest first with their date already formatted by the server (Settings → Timezone).
// The page size is remembered on this device in a cookie, so the server renders the right page size straight away.
export function WhatsNewList({ entries, initialPageSize }: {
  entries: (WhatsNewEntry & { shownDate: string })[];
  initialPageSize: number;
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const top = useRef<HTMLDivElement>(null);

  const q = search.trim().toLowerCase();
  const matches = q ? entries.filter(e => `${e.title} ${e.description} ${e.shownDate}`.toLowerCase().includes(q)) : entries;
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  const current = Math.min(page, pages);
  const shown = matches.slice((current - 1) * pageSize, current * pageSize);

  const goTo = (p: number) => { setPage(p); top.current?.scrollIntoView({ block: "start" }); };
  const changePageSize = (n: number) => {
    setPageSize(n); setPage(1);
    document.cookie = `${WHATS_NEW_SIZE_COOKIE}=${n}; path=/; max-age=31536000; samesite=lax`;
  };

  return (
    <div ref={top} className="scroll-mt-4">
      <PageHeader
        oneLine
        title="What's New"
        description="New features, newest first."
        actions={<span className="text-sm text-muted-foreground">{q ? `${matches.length} of ${entries.length} updates` : `${entries.length} updates`}</span>}
      />
      <div className="relative mb-6">
        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={search}
          onChange={e => { setSearch(e.target.value); setPage(1); }}
          placeholder="Search features, words, dates…"
          aria-label="Search What's New"
          className="pl-9"
        />
      </div>
      {shown.length === 0 ? (
        <EmptyState icon={SearchX} title="No matching updates" description="Try other words." action={<Button size="sm" variant="outline" onClick={() => setSearch("")}>Clear search</Button>} />
      ) : (
        <>
          <ol className="grid gap-x-6 gap-y-10 grid-cols-[repeat(auto-fill,minmax(min(24rem,100%),1fr))]">
            {shown.map(entry => (
              <li key={entry.image} className="min-w-0">
                <article className="flex h-full flex-col">
                  <div className="mb-1 flex items-center gap-2">
                    <time dateTime={entry.date} className="text-sm text-muted-foreground">{entry.shownDate}</time>
                    {entry.image === entries[0].image && <Badge>New</Badge>}
                  </div>
                  <h2 className="font-semibold">{entry.title}</h2>
                  <p className="mt-1 mb-4 text-sm text-muted-foreground">{entry.description}</p>
                  {/* At the bottom, so the pictures of a row line up */}
                  <div className="ui-card mt-auto overflow-hidden rounded-xl border border-edge bg-card shadow-xs">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/whats-new/${entry.image}-light.webp`} alt={entry.title} loading="lazy" className="aspect-[8/5] w-full dark:hidden" />
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/whats-new/${entry.image}-dark.webp`} alt={entry.title} loading="lazy" className="hidden aspect-[8/5] w-full dark:block" />
                  </div>
                </article>
              </li>
            ))}
          </ol>
          <Pagination page={current} pages={pages} pageSize={pageSize} onPage={goTo} onPageSize={changePageSize} />
        </>
      )}
    </div>
  );
}
