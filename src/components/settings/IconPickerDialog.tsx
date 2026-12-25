"use client";

import { useState, useEffect } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";

const ICON_SETS = [
  { label: "HugeIcons", value: "hugeicons" },
  { label: "Solar", value: "solar" },
  { label: "Material", value: "mdi" },
  { label: "Phosphor", value: "ph" },
  { label: "Lucide", value: "lucide" },
  { label: "Tabler", value: "tabler" },
];
const CURATED_PREFIXES = ICON_SETS.map(s => s.value).join(",");

const FEATURED_ICONS = [
  "solar:layers-bold", "solar:box-bold", "solar:planet-bold", "solar:rocket-bold",
  "solar:star-bold", "solar:diamond-bold", "solar:crown-bold", "solar:home-bold",
  "solar:settings-bold", "solar:shield-bold", "solar:chart-bold", "solar:cloud-bold",
  "mdi:application", "mdi:rocket-launch", "mdi:star-circle", "mdi:cube-outline",
  "mdi:shield-check", "mdi:cloud-outline", "mdi:home-variant", "mdi:cog",
  "ph:app-window-bold", "ph:rocket-bold", "ph:planet-bold", "ph:cube-bold",
  "ph:star-bold", "ph:house-bold", "ph:shield-check-bold", "ph:cloud-bold",
  "tabler:apps", "tabler:rocket", "tabler:star", "tabler:home",
  "lucide:layers", "lucide:box", "lucide:star", "lucide:home",
];

// What one search shows: the icon ids found and their SVG markup (from /api/icon/batch), or why nothing could be shown
interface Result { key: string; ids: string[]; svgs: Record<string, string>; error: boolean }

async function getJson(url: string, signal: AbortSignal) {
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

// Featured icons first; a query searches the curated sets (or the picked one); a set with no query lists that set.
// Only the newest search can show its result: a slower earlier one is aborted, so typing is never overwritten.
async function findIcons(q: string, set: string, signal: AbortSignal): Promise<string[]> {
  if (!q && set === "All") return FEATURED_ICONS;
  if (!q) return (await getJson(`/api/icon/collection?prefix=${encodeURIComponent(set)}`, signal)).icons ?? [];
  const params = new URLSearchParams({ query: q, limit: "80", prefixes: set !== "All" ? set : CURATED_PREFIXES });
  return (await getJson(`/api/icon/search?${params}`, signal)).icons ?? [];
}

export function IconPickerDialog({ value, onSelect, onClose }: {
  value: string;
  onSelect: (icon: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [setFilter, setSetFilter] = useState("All");
  const [retries, setRetries] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const q = query.trim();
  const key = `${q}|${setFilter}|${retries}`;

  useEffect(() => {
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const ids = await findIcons(q, setFilter, abort.signal);
        const svgs: Record<string, string> = ids.length ? (await getJson(`/api/icon/batch?icons=${ids.join(",")}`, abort.signal)).icons ?? {} : {};
        setResult({ key, ids: ids.filter(id => svgs[id]), svgs, error: false });
      } catch {
        if (!abort.signal.aborted) setResult({ key, ids: [], svgs: {}, error: true });
      }
    }, q ? 300 : 0);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [key, q, setFilter]);

  const loading = result?.key !== key;

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-2xl">
        <DialogHeader><DialogTitle>Choose an Icon</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
            <Input
              className="pl-8"
              placeholder="Search 200,000+ icons…"
              aria-label="Search icons"
              value={query}
              onChange={e => setQuery(e.target.value)}
              autoFocus
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[{ label: "All", value: "All" }, ...ICON_SETS].map(s => (
              <button
                key={s.value}
                type="button"
                aria-pressed={setFilter === s.value}
                onClick={() => setSetFilter(s.value)}
                className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${setFilter === s.value ? "bg-primary text-primary-foreground border-primary" : "border-border hover:border-primary/50 text-muted-foreground hover:text-foreground"}`}
              >
                {s.label}
              </button>
            ))}
          </div>
          <div className="min-h-72">
            {loading ? (
              <div className="flex justify-center items-center h-40"><Spinner className="h-5 w-5 text-muted-foreground" /></div>
            ) : result.error ? (
              <div className="flex flex-col items-center gap-3 py-12 text-center">
                <p className="text-sm text-muted-foreground">Couldn&apos;t reach the icon library.</p>
                <Button variant="outline" size="sm" onClick={() => setRetries(n => n + 1)}>Try Again</Button>
              </div>
            ) : result.ids.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-12">No icons found. Try a different search.</p>
            ) : (
              <div className="grid grid-cols-8 sm:grid-cols-10 gap-1 max-h-72 overflow-y-auto pr-1">
                {result.ids.map(id => (
                  <button
                    key={id}
                    type="button"
                    title={id}
                    aria-label={id}
                    onClick={() => { onSelect(id); onClose(); }}
                    className={`flex flex-col items-center justify-center p-2 rounded-lg border transition-all hover:border-brand/50 hover:bg-primary/5 ${id === value ? "border-brand bg-primary/10" : "border-transparent"}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`data:image/svg+xml;utf8,${encodeURIComponent(result.svgs[id])}`} alt="" className="h-6 w-6 dark:brightness-0 dark:invert" />
                  </button>
                ))}
              </div>
            )}
          </div>
          {!q && setFilter === "All" && <p className="text-xs text-muted-foreground text-center">Showing suggestions — type to search or pick a set to browse</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
