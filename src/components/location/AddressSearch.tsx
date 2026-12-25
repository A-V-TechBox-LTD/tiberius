"use client";

import { useEffect, useId, useRef, useState } from "react";
import { MapPin, Search } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import type { Place } from "@/lib/location/zone-types";
import { cn } from "@/lib/utils";

const PAUSE = 300;   // ms without a key before suggestions are asked for

// An address box that suggests while typing; Enter with nothing highlighted looks up the full address. The picked address
// stays in the box and goes to onPick. `near` puts places around it first.
export function AddressSearch({ near, onPick }: { near: { latitude: number; longitude: number }; onPick: (p: Place) => void }) {
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<Place[] | null>(null);   // null = list closed
  const [active, setActive] = useState(-1);
  const [busy, setBusy] = useState(false);
  const asked = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const list = useId();

  function stop() {
    if (timer.current) clearTimeout(timer.current);
    asked.current?.abort();
  }
  useEffect(() => stop, []);

  async function ask(q: string, full: boolean) {
    stop();
    const mine = asked.current = new AbortController();
    setBusy(true);
    const params = new URLSearchParams(full ? { q } : { q, suggest: "1", lat: String(Math.round(near.latitude)), lon: String(Math.round(near.longitude)) });
    const res = await fetch(`/api/location/zones/search?${params}`, { signal: mine.signal }).catch(() => null);
    const json = await res?.json().catch(() => null) as { results?: Place[]; error?: string } | null;
    if (mine.signal.aborted) return;
    setBusy(false);
    // While typing, a failed or empty answer only closes the list; Enter says what went wrong
    if (!json?.results?.length) {
      setPlaces(null);
      if (full) toast.error(json?.error ?? (json?.results ? "No address found" : "Address search didn't answer"), { duration: 15000, closeButton: true });
      return;
    }
    if (full && json.results.length === 1) { pick(json.results[0]); return; }
    setPlaces(json.results);
    setActive(-1);
  }

  function type(text: string) {
    setQuery(text);
    stop();
    setBusy(false);
    const q = text.trim();
    if (q.length < 3) { setPlaces(null); return; }
    timer.current = setTimeout(() => ask(q, false), PAUSE);
  }

  function pick(p: Place) {
    stop();
    setBusy(false);
    setQuery(p.name);
    setPlaces(null);
    onPick(p);
  }

  function key(e: React.KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();   // never saves the zone
      if (places?.[active]) pick(places[active]);
      else if (query.trim().length >= 3) ask(query.trim(), true);
    } else if (e.key === "Escape" && places) {
      e.preventDefault();
      setPlaces(null);
    } else if (places && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      setActive(a => (a + (e.key === "ArrowDown" ? 1 : -1) + places.length + (a < 0 && e.key === "ArrowUp" ? 1 : 0)) % places.length);
    }
  }

  return (
    <div className="relative" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) { stop(); setBusy(false); setPlaces(null); } }}>
      <div className="relative">
        {busy ? <Spinner className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          : <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />}
        <Input
          value={query} onChange={e => type(e.target.value)} onKeyDown={key} onFocus={e => e.target.select()}
          type="search" enterKeyHint="search" autoComplete="off" placeholder="Search an address" aria-label="Search an address" title={query || undefined}
          role="combobox" aria-expanded={!!places} aria-controls={list} aria-autocomplete="list" aria-activedescendant={places && active >= 0 ? `${list}-${active}` : undefined}
          className="pl-9"
        />
      </div>
      {/* Phones: in the card, which would cut it off */}
      {places && (
        <ul id={list} role="listbox" aria-label="Addresses" className="ui-float absolute inset-x-0 top-full z-20 mt-1 max-md:static overflow-hidden rounded-lg border border-edge bg-popover p-1 text-popover-foreground shadow-lg">
          {places.map((p, i) => (
            // Chosen on pointer down's click; the press must not take the focus (that would close the list first)
            <li
              key={`${p.latitude},${p.longitude}`} id={`${list}-${i}`} role="option" aria-selected={i === active}
              onMouseDown={e => e.preventDefault()} onClick={() => pick(p)} onMouseEnter={() => setActive(i)}
              className={cn("flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-sm", i === active && "bg-accent")}
            >
              <MapPin aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 wrap-break-word">{p.name}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
