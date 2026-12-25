"use client";

import { useMemo, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Check, ChevronDown, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import type { CatalogDevice } from "@/lib/automations/flow-types";
import { NETWORK_CLIENTS } from "@/lib/integrations/state";
import { listTitle } from "@/lib/ui-conventions";
import { cn } from "@/lib/utils";

const connected = (d: CatalogDevice) => d.client === "Connected";
const titleOf = (d: CatalogDevice) => d.client === undefined ? d.integration : NETWORK_CLIENTS;
const stateOf = (d: CatalogDevice) => d.client === undefined ? d.online ? "" : "offline" : connected(d) ? "" : d.client.toLowerCase();

// The device of a flow's card: a menu with a search, by integration, the network's clients last (those connected first)
export function DevicePick({ devices, value, onChange, filter }: { devices: CatalogDevice[]; value: unknown; onChange: (ref: string) => void; filter?: (d: CatalogDevice) => boolean }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null), search = useRef<HTMLInputElement>(null);
  const now = devices.find(d => d.ref === value);

  // In the order the menu shows them
  const offered = useMemo(() => {
    const list = devices.filter(d => !filter || filter(d))
      .sort((a, b) => Number(a.client !== undefined) - Number(b.client !== undefined) || (a.client === undefined ? 0 : Number(connected(b)) - Number(connected(a))));
    return [...new Set(list.map(titleOf))].flatMap(title => list.filter(d => titleOf(d) === title));
  }, [devices, filter]);
  const groups = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const found = offered.filter(d => words.every(w => `${d.name} ${titleOf(d)} ${d.integration} ${d.area ?? ""}`.toLowerCase().includes(w)));
    return [...new Set(found.map(titleOf))].map(title => ({ title, items: found.filter(d => titleOf(d) === title) }));
  }, [offered, query]);
  const flat = groups.flatMap(g => g.items);

  function show(o: boolean) {
    setOpen(o);
    if (o) { setQuery(""); setActive(Math.max(0, offered.findIndex(d => d.ref === value))); }
  }
  function choose(d: CatalogDevice) { setOpen(false); if (d.ref !== value) onChange(d.ref); }
  // The chosen row is scrolled into view by the keyboard only: under the mouse the list stays still
  function move(e: React.KeyboardEvent, to: number) {
    e.preventDefault();
    setActive(Math.max(0, Math.min(to, flat.length - 1)));
    requestAnimationFrame(() => list.current?.querySelector("[data-active]")?.scrollIntoView({ block: "nearest" }));
  }
  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") move(e, active + 1);
    else if (e.key === "ArrowUp") move(e, active - 1);
    else if (e.key === "Enter" && flat[active]) { e.preventDefault(); choose(flat[active]); }
  }

  return (
    <Popover.Root open={open} onOpenChange={show} modal>
      <Popover.Trigger asChild>
        <button type="button" role="combobox" aria-label="Device" aria-expanded={open} aria-haspopup="listbox" aria-controls="device-list" className="ui-input flex min-h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-card px-3 py-1 text-left text-sm shadow-xs transition-[color,box-shadow,border-color] focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25">
          <span className={cn("min-w-0 wrap-break-word", !now && "text-muted-foreground")}>{now ? `${now.name}${stateOf(now) && ` (${stateOf(now)})`}` : "Choose a device"}</span>
          <ChevronDown aria-hidden className="h-4 w-4 shrink-0 opacity-50" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start" sideOffset={4} collisionPadding={8} onKeyDown={onKeyDown} aria-label="Choose a device"
          onOpenAutoFocus={e => {
            e.preventDefault();
            // With a mouse, ready to type (on a phone the keyboard would cover the list)
            if (matchMedia("(pointer: fine)").matches) search.current?.focus({ preventScroll: true });
            else list.current?.focus({ preventScroll: true });
            list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "center" });
          }}
          className="ui-menu z-50 flex max-h-[min(26rem,var(--radix-popover-content-available-height))] w-[max(var(--radix-popover-trigger-width),16rem)] flex-col overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-lg outline-none data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out"
        >
          <label className="relative block shrink-0 p-1.5">
            <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input ref={search} type="search" value={query} onChange={e => { setQuery(e.target.value); setActive(0); list.current?.scrollTo({ top: 0 }); }} placeholder="Search devices" aria-label="Search devices" className="pl-8" />
          </label>
          <div ref={list} role="listbox" id="device-list" aria-label="Devices" tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto overscroll-contain outline-none">
            {groups.map(g => (
              <div key={g.title} role="group" aria-label={g.title} className="pb-1">
                <p className={cn(listTitle, "sticky top-0 z-10 mb-1")}>{g.title}</p>
                {g.items.map(d => {
                  const on = d.ref === value, state = stateOf(d), at = flat[active] === d;
                  return (
                    <button key={d.ref} type="button" role="option" aria-selected={on} data-active={at || undefined} tabIndex={-1}
                      onPointerMove={e => { if (e.pointerType === "mouse" && !at) setActive(flat.indexOf(d)); }} onClick={() => choose(d)}
                      className={cn("ui-menu-item flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm", at && "bg-accent text-accent-foreground")}>
                      <span className="min-w-0 flex-1 wrap-break-word">{d.name}</span>
                      {state && <span className={cn("shrink-0 text-xs", d.client === undefined ? "text-destructive" : "text-muted-foreground")}>{state}</span>}
                      {on && <Check aria-hidden className="h-4 w-4 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            ))}
            {!groups.length && <p className="px-3 py-6 text-center text-sm text-muted-foreground">{query ? "Nothing matches" : "No devices"}</p>}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
