"use client";

import { useState } from "react";
import { Check, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { PROVIDER_ICONS } from "@/lib/integrations/icons";
import { PROVIDERS, PROVIDER_GROUPS, type ProviderKey } from "@/lib/integrations/types";
import { cn } from "@/lib/utils";

const SORTED = [...PROVIDERS].sort((a, b) => a.label.localeCompare(b.label, "en"));

// What can be added, as tiles in alphabetical order: a search and a filter by kind on one line, everything in view on a
// computer. The window keeps its height while the tiles are filtered, so nothing moves under the pointer. Enter takes the first one found.
export function ProviderTiles({ added, onPick }: { added: Set<ProviderKey>; onPick: (p: ProviderKey) => void }) {
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<"All" | typeof PROVIDER_GROUPS[number]>("All");
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = SORTED.filter(p => (group === "All" || p.group === group)
    && words.every(w => `${p.label} ${p.short} ${p.description} ${p.group}`.toLowerCase().includes(w)));

  return (
    <div className="flex min-w-0 flex-col gap-3.5">
      <div className="flex min-w-0 gap-2.5 max-sm:flex-col sm:items-center">
        <label className="relative block min-w-0 sm:w-56 sm:shrink-0">
          <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && words.length && shown[0]) onPick(shown[0].key); }}
            placeholder="Search…" aria-label="Search integrations" className="pl-8" />
        </label>
        <div role="group" aria-label="Kind" className="flex min-w-0 gap-1.5 overflow-x-auto [scrollbar-width:none]">
          {(["All", ...PROVIDER_GROUPS] as const).map(g => (
            <button key={g} type="button" aria-pressed={group === g} onClick={() => setGroup(g)}
              className={cn("h-8 shrink-0 rounded-full px-3 text-[0.8125rem] font-medium transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 focus-visible:ring-inset",
                group === g ? "bg-primary text-primary-foreground" : "bg-muted hover:bg-accent")}>{g}</button>
          ))}
        </div>
      </div>
      <div className="min-h-[50dvh] sm:min-h-[22.5rem]">
        {shown.length ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {shown.map(p => {
              const Icon = PROVIDER_ICONS[p.key];
              return (
                <button key={p.key} type="button" onClick={() => onPick(p.key)} aria-label={`${p.label}${added.has(p.key) ? ", added" : ""}`}
                  className="flex min-w-0 flex-col rounded-[0.875rem] border border-border bg-card p-2.5 text-left transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 sm:p-3">
                  <span className="flex items-start justify-between gap-1">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[0.625rem] bg-primary text-primary-foreground sm:h-9 sm:w-9"><Icon className="h-4 w-4 sm:h-5 sm:w-5" /></span>
                    {added.has(p.key) && <span className="flex items-center gap-1 text-xs text-muted-foreground"><Check aria-hidden className="h-3 w-3" />Added</span>}
                  </span>
                  <span className="mt-1.5 block wrap-break-word text-[0.9375rem] font-semibold sm:mt-2.5">{p.label}</span>
                  <span className="block wrap-break-word text-xs leading-snug text-muted-foreground sm:text-[0.8125rem]">{p.short}</span>
                </button>
              );
            })}
          </div>
        ) : <p className="py-6 text-center text-sm text-muted-foreground">Nothing found.</p>}
      </div>
    </div>
  );
}
