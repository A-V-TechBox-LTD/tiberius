"use client";

import { useId, useMemo, useRef, useState } from "react";
import { Check, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

// Multi-select for permission groups that scales to hundreds of groups: chosen groups are removable tags, and a
// search field filters a scrollable checklist of all groups. The list opens in place (not floating), so it is never
// clipped inside a dialog or on a phone. Keyboard: ↑/↓ move, Enter toggles, Backspace (empty search) removes the
// last tag, Esc closes the list.
export function GroupPicker({ groups, value, onChange }: {
  groups: { id: number; name: string }[];
  value: number[];
  onChange: (groupIds: number[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const sorted = useMemo(() => [...groups].sort((a, b) => a.name.localeCompare(b.name)), [groups]);
  const chosen = sorted.filter(g => value.includes(g.id));
  const q = query.trim().toLowerCase();
  const matches = q ? sorted.filter(g => g.name.toLowerCase().includes(q)) : sorted;

  if (groups.length === 0) return <p className="text-xs text-muted-foreground">No local groups. Add one under Security → Groups.</p>;

  const toggle = (id: number) => onChange(value.includes(id) ? value.filter(v => v !== id) : [...value, id]);
  const optionId = (i: number) => `${listId}-${i}`;

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive(a => Math.min(a + 1, matches.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); if (open && matches[active]) toggle(matches[active].id); else setOpen(true); }
    else if (e.key === "Escape" && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); }
    else if (e.key === "Backspace" && query === "" && chosen.length) onChange(value.filter(v => v !== chosen[chosen.length - 1].id));
  }

  return (
    <div className="space-y-1.5" data-dismiss-first={open || undefined}>
      <div
        className="ui-input flex min-h-9 w-full cursor-text flex-wrap items-center gap-1 rounded-md border border-input bg-card px-2 py-1 shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/25"
        onClick={() => { inputRef.current?.focus(); setOpen(true); }}
      >
        {chosen.length > 0 && (
          <div className="flex max-h-24 w-full flex-wrap gap-1 overflow-y-auto">
            {chosen.map(g => (
              <span key={g.id} className="inline-flex max-w-full items-center gap-1 rounded-full border border-brand/40 bg-primary/10 py-0.5 pl-2 pr-0.5 text-xs font-medium text-brand">
                <span className="truncate">{g.name}</span>
                <button
                  type="button"
                  aria-label={`Remove ${g.name}`}
                  onClick={e => { e.stopPropagation(); toggle(g.id); }}
                  className="rounded-full p-0.5 hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="flex min-w-32 flex-1 items-center gap-1.5">
          <Search aria-hidden className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-activedescendant={open && matches[active] ? optionId(active) : undefined}
            aria-label="Search groups"
            value={query}
            onChange={e => { setQuery(e.target.value); setActive(0); setOpen(true); }}
            onFocus={() => setOpen(true)}
            onKeyDown={onKeyDown}
            placeholder={chosen.length ? "Add another group…" : "Search groups…"}
            className="h-7 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
      </div>

      {open && (
        <div className="rounded-md border bg-popover shadow-xs">
          <ul id={listId} role="listbox" aria-multiselectable="true" aria-label="Groups" className="max-h-48 overflow-y-auto p-1">
            {matches.length === 0 && <li className="px-2.5 py-2 text-sm text-muted-foreground">No group matches “{query}”</li>}
            {matches.map((g, i) => {
              const on = value.includes(g.id);
              return (
                <li
                  key={g.id}
                  id={optionId(i)}
                  role="option"
                  aria-selected={on}
                  onMouseDown={e => e.preventDefault()} // keep focus in the search field
                  onMouseMove={() => setActive(i)}
                  onClick={() => toggle(g.id)}
                  className={cn("flex cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 text-sm", i === active && "bg-accent")}
                >
                  <span className={cn("flex h-4 w-4 shrink-0 items-center justify-center rounded border", on ? "border-primary bg-primary text-primary-foreground" : "border-input")}>
                    {on && <Check className="h-3 w-3" />}
                  </span>
                  <span className="truncate">{g.name}</span>
                </li>
              );
            })}
          </ul>
          <div className="flex items-center justify-between border-t px-2.5 py-1.5 text-xs text-muted-foreground">
            <span>{value.length} of {groups.length} selected</span>
            <span className="flex gap-3">
              {value.length > 0 && <button type="button" onClick={() => onChange([])} className="text-brand hover:underline">Clear all</button>}
              <button type="button" onClick={() => { setOpen(false); setQuery(""); }} className="font-medium text-foreground hover:underline">Done</button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
