"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Music, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import type { Song } from "@/lib/integrations/types";
import { cn } from "@/lib/utils";

const PAUSE = 400;   // ms without a key before Spotify is asked
const KINDS: Record<Song["kind"], string> = { song: "Songs", artist: "Artists", album: "Albums", playlist: "Playlists" };

// Spotify's search on its player: results while typing, and the one pressed plays at once. Enter plays the first
// url: where to ask, up to its query; open: in a window of its own, where the results fill it
export function SongSearch({ url, open, onPick }: { url: string; open?: boolean; onPick: (s: Song) => void }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ songs: Song[]; error?: string } | null>(null);   // null: list closed
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const asked = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const list = useId();

  function stop() {
    clearTimeout(timer.current);
    asked.current?.abort();
  }
  useEffect(() => stop, []);

  // play: Enter was pressed before the results were there
  async function ask(q: string, play = false) {
    stop();
    const mine = asked.current = new AbortController();
    setBusy(true);
    const res = await fetch(`${url}${new URLSearchParams({ q })}`, { signal: mine.signal }).catch(() => null);
    const json = await res?.json().catch(() => null) as { results?: Song[]; error?: string } | null;
    if (mine.signal.aborted) return;
    setBusy(false);
    const songs = json?.results ?? [];
    if (play && songs.length) { pick(songs[0]); return; }
    setActive(0);
    setFound({ songs, error: json?.results ? undefined : json?.error ?? "Spotify didn't answer" });
  }

  function type(text: string) {
    setQuery(text);
    stop();
    setBusy(false);
    const q = text.trim();
    if (q.length < 2) { setFound(null); return; }
    timer.current = setTimeout(() => ask(q), PAUSE);
  }

  function close() {
    stop();
    setBusy(false);
    setFound(null);
  }

  function pick(s: Song) {
    close();
    setQuery("");
    onPick(s);
  }

  function move(to: number) {
    setActive(to);
    document.getElementById(`${list}-${to}`)?.scrollIntoView({ block: "nearest" });
  }

  function key(e: React.KeyboardEvent) {
    const n = found?.songs.length ?? 0;
    if (e.key === "Enter") {
      e.preventDefault();
      // The list is for what was typed before, while a new search waits
      if (n && !busy && asked.current && !asked.current.signal.aborted) pick(found!.songs[active]);
      else if (query.trim().length >= 2) ask(query.trim(), true);
    } else if (e.key === "Escape" && found && !open) {
      e.preventDefault();
      close();
    } else if (n && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      move((active + (e.key === "ArrowDown" ? 1 : -1) + n) % n);
    }
  }

  return (
    <div className={cn("relative", open && "flex min-h-0 flex-1 flex-col gap-2")} onBlur={e => { if (!open && !e.currentTarget.contains(e.relatedTarget)) close(); }}>
      <div className="relative">
        {busy ? <Spinner className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          : <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />}
        <Input
          value={query} onChange={e => type(e.target.value)} onKeyDown={key} onFocus={() => { if (!found && query.trim().length >= 2) ask(query.trim()); }}
          type="search" enterKeyHint="go" autoComplete="off" placeholder="Search a song to play" aria-label="Search a song to play" maxLength={200}
          role="combobox" aria-expanded={!!found} aria-controls={list} aria-autocomplete="list" aria-activedescendant={found?.songs.length ? `${list}-${active}` : undefined}
          className="pl-9"
        />
      </div>
      {/* Phones: in the card, which would cut it off */}
      {found && (
        <div id={list} role="listbox" aria-label="Found on Spotify" className={cn("overflow-y-auto overscroll-contain", open ? "min-h-0 flex-1" : "ui-float absolute inset-x-0 top-full z-20 mt-1 max-md:static max-h-[60dvh] rounded-lg border border-edge bg-popover p-1 text-popover-foreground shadow-lg")}>
          {!found.songs.length && <p className={cn("px-2 py-1.5 text-sm", found.error ? "text-destructive" : "text-muted-foreground")}>{found.error ?? "Nothing found"}</p>}
          {found.songs.map((s, n) => (
            <div key={`${n} ${s.play}`} role="presentation">
              {s.kind !== found.songs[n - 1]?.kind && <p role="presentation" className="px-2 pb-1 pt-2 text-xs text-muted-foreground">{KINDS[s.kind]}</p>}
              {/* The press must not take the focus: that would close the list first */}
              <div
                id={`${list}-${n}`} role="option" aria-selected={n === active}
                onMouseDown={e => e.preventDefault()} onClick={() => pick(s)} onMouseMove={() => { if (n !== active) setActive(n); }}
                className={cn("flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-sm", n === active && "bg-accent")}
              >
                <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden bg-muted text-muted-foreground", s.kind === "artist" ? "rounded-full" : "rounded-md")}>
                  {/* Artwork from Spotify's own picture server; not a logo or icon, so no BrandMark */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {s.artwork ? <img src={s.artwork} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <Music className="h-1/2 w-1/2" aria-hidden />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{s.title}</span>
                  {s.by && <span className="block truncate text-xs text-muted-foreground">{s.by}</span>}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
