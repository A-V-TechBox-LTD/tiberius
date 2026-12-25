"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { mayLeave } from "@/lib/use-unsaved";
import { useRouter } from "next/navigation";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Search, Sun, Moon, Monitor, LogOut, CornerDownLeft } from "lucide-react";
import { listTitle } from "@/lib/ui-conventions";
import { cn } from "@/lib/utils";
import { saveTheme } from "@/lib/theme-client";
import { logout } from "@/lib/logout";

export interface PaletteItem { group: string; label: string; icon: React.ElementType; href?: string; run?: () => void }

// Match every typed character in order (so "ems" finds "Email Settings"); prefix matches rank first
function score(label: string, query: string): number {
  const l = label.toLowerCase(), q = query.toLowerCase().trim();
  if (!q) return 1;
  if (l.startsWith(q)) return 3;
  if (l.includes(q)) return 2;
  let i = 0;
  for (const ch of l) if (ch === q[i]) i++;
  return i === q.length ? 1 : 0;
}

export function CommandPalette({ open, onOpenChange, pages }: { open: boolean; onOpenChange: (open: boolean) => void; pages: PaletteItem[] }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  // Every opening starts empty, however it was closed
  const [was, setWas] = useState(open);
  if (was !== open) { setWas(open); if (open) { setQuery(""); setActive(0); } }

  const items = useMemo<PaletteItem[]>(() => [
    ...pages,
    { group: "Theme", label: "Light theme", icon: Sun, run: () => saveTheme("light") },
    { group: "Theme", label: "Dark theme", icon: Moon, run: () => saveTheme("dark") },
    { group: "Theme", label: "System theme", icon: Monitor, run: () => saveTheme("system") },
    { group: "Account", label: "Log out", icon: LogOut, run: logout },
  ], [pages]);

  const results = useMemo(
    () => items.map(item => ({ item, s: score(item.label, query) })).filter(r => r.s > 0).sort((a, b) => b.s - a.s).map(r => r.item),
    [items, query],
  );

  // ⌘K / Ctrl+K anywhere toggles the palette
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); onOpenChange(!open); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  function choose(item: PaletteItem) {
    onOpenChange(false);
    if (item.href && mayLeave()) router.push(item.href);
    else item.run?.();
  }

  // The chosen row is scrolled into view, here only: under the mouse the list stays still
  function move(e: React.KeyboardEvent, to: number) {
    e.preventDefault();
    setActive(Math.max(0, Math.min(to, results.length - 1)));
    requestAnimationFrame(() => list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }));
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") move(e, active + 1);
    else if (e.key === "ArrowUp") move(e, active - 1);
    else if (e.key === "Enter" && results[active]) { e.preventDefault(); choose(results[active]); }
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onKeyDown={onKeyDown}
          className="ui-float fixed left-1/2 top-[12vh] z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 overflow-hidden rounded-xl border border-edge bg-popover text-popover-foreground shadow-2xl data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out"
        >
          <DialogPrimitive.Title className="sr-only">Command palette</DialogPrimitive.Title>
          <div className="flex items-center gap-2 border-b px-3">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <input
              autoFocus
              value={query}
              onChange={e => { setQuery(e.target.value); setActive(0); }}
              placeholder="Search pages and actions…"
              className="h-11 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              aria-label="Search pages and actions"
            />
          </div>
          <div ref={list} className="max-h-[50vh] overflow-y-auto p-1.5" role="listbox">
            {results.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted-foreground">No results for “{query}”</p>}
            {results.map((item, i) => {
              const header = i === 0 || results[i - 1].group !== item.group ? item.group : null;
              return (
                <div key={item.group + item.label}>
                  {header && <p className={cn(listTitle, "-mx-1.5 my-1 first:-mt-1.5")}>{header}</p>}
                  <button
                    type="button"
                    role="option"
                    aria-selected={i === active}
                    onMouseMove={() => setActive(i)}
                    onClick={() => choose(item)}
                    className={cn("flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm", i === active ? "bg-accent text-foreground" : "text-muted-foreground")}
                  >
                    <item.icon className="h-4 w-4 shrink-0" />
                    <span className="flex-1 min-w-0 wrap-break-word">{item.label}</span>
                    {i === active && <CornerDownLeft className="h-3.5 w-3.5 shrink-0 opacity-60" />}
                  </button>
                </div>
              );
            })}
          </div>
          <div className="flex items-center gap-3 border-t px-3 py-2 text-[0.6875rem] text-muted-foreground">
            <span><kbd className="font-sans">↑↓</kbd> navigate</span>
            <span><kbd className="font-sans">↵</kbd> open</span>
            <span><kbd className="font-sans">esc</kbd> close</span>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
