"use client";

import { useId, useMemo, useState } from "react";
import { Check, Search } from "lucide-react";
import { cn } from "@/lib/utils";

// Always-open group checklist with a search field, for a step or panel that is only about groups (Add users from Entra ID,
// step 2). Scales to hundreds of groups: the list scrolls and the search narrows it. Keyboard: ↑/↓ move, Enter toggles.
// For a group field inside a larger form use GroupPicker instead.
export function GroupChecklist({ groups, value, onChange }: {
  groups: { id: number; name: string }[];
  value: number[];
  onChange: (groupIds: number[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();

  const sorted = useMemo(() => [...groups].sort((a, b) => a.name.localeCompare(b.name)), [groups]);
  const q = query.trim().toLowerCase();
  const matches = q ? sorted.filter(g => g.name.toLowerCase().includes(q)) : sorted;

  if (groups.length === 0) return <p className="text-xs text-muted-foreground">No local groups. Add one under Security → Groups.</p>;

  const toggle = (id: number) => onChange(value.includes(id) ? value.filter(v => v !== id) : [...value, id]);
  const optionId = (i: number) => `${listId}-${i}`;

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive(a => Math.min(a + 1, matches.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); if (matches[active]) toggle(matches[active].id); }
  }

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={matches[active] ? optionId(active) : undefined}
          aria-label="Search groups"
          value={query}
          onChange={e => { setQuery(e.target.value); setActive(0); }}
          onKeyDown={onKeyDown}
          placeholder="Search groups…"
          className="ui-input h-9 w-full rounded-md border border-input bg-card pl-8 pr-3 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus:border-ring focus:ring-[3px] focus:ring-ring/25"
        />
      </div>
      <div className="rounded-lg border">
        <ul id={listId} role="listbox" aria-multiselectable="true" aria-label="Groups" className="max-h-72 overflow-y-auto p-1">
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
                className={cn("flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-sm", i === active && "bg-accent")}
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
          {value.length > 0 && <button type="button" onClick={() => onChange([])} className="text-brand hover:underline">Clear all</button>}
        </div>
      </div>
    </div>
  );
}
