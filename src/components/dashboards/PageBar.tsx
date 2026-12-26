"use client";

import { useEffect, useRef, useState } from "react";
import { Blinds, DoorOpen, GripVertical, Lightbulb, Pencil, Plus, Radar, Trash2, TriangleAlert } from "lucide-react";
import { SocketUk } from "@/components/icons";
import type { Notice } from "@/lib/dashboards/notices";
import { BUTTON, buttonSize, COLORS, commonSize, type ButtonSize, type Page } from "@/lib/dashboards/types";
import { Input } from "@/components/ui/input";
import { Range } from "@/components/ui/range";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { useHeld } from "./grid";

export interface PageEditing { full: boolean; hidden: boolean; onHide: (hide: boolean) => void; onAdd: (name: string) => void; onRename: (id: string, name: string) => void; onMove: (id: string, to: number) => void; onDelete: (id: string) => void; onSize: (id: string | null, size: Partial<ButtonSize>) => void }   // null: all of them

// Nothing is behind the buttons: each floats by itself, see-through, with what passes under it blurred so that its name stays readable
const floating = "border-edge bg-card/60 shadow-md backdrop-blur-lg hover:bg-accent";
// The current one is as see-through as the others: a brand outline with a soft glow inside it (outside, the bar would cut it off) says which it is
const chosen = "border-brand bg-card/60 ring-1 ring-brand shadow-[inset_0_0_0.9em_-0.25em_var(--color-brand)] backdrop-blur-lg";
// Its letters, height and width each in their own size; never too small for its name
const shaped = (size: Partial<ButtonSize>) => {
  const { button, wide, tall } = buttonSize(size), of = (n: number) => `calc(clamp(0.9375rem, 1.6vw, 1.25rem) * ${Math.round(n) / 100})`;
  return { fontSize: of(button), minHeight: of(tall * 2.9), paddingInline: of(wide * 1.2) };
};

const NOTICE_ICONS = { alert: TriangleAlert, door: DoorOpen, motion: Radar, light: Lightbulb, outlet: SocketUk, cover: Blinds };
const NOTICE_COLORS = { alert: COLORS.red, light: COLORS.amber, outlet: COLORS.blue, cover: COLORS.teal };

// On the button's upper edge, over its corner: red what is wrong or wants attention, amber lights on, blue outlets on, teal blinds open.
// They float, so the button is as large as without them
function Notices({ list }: { list: Notice[] }) {
  return (
    <span className="pointer-events-none absolute -top-[0.5rem] -right-[0.4rem] flex text-[clamp(0.6875rem,0.65em,1rem)]">
      {list.map(({ kind, icon, count, label }) => {
        const Icon = NOTICE_ICONS[icon];
        return (
          <span key={kind} role="img" aria-label={label} style={{ backgroundColor: NOTICE_COLORS[kind] }}
            className={cn("ml-[0.15em] flex h-[1.6em] items-center gap-[0.2em] rounded-full px-[0.45em] leading-none font-bold tabular-nums ring-2 ring-background", kind === "light" ? "text-black" : "text-white")}>
            <Icon aria-hidden className="h-[1.1em] w-[1.1em]" strokeWidth={2.5} />{count}
          </span>
        );
      })}
    </span>
  );
}

// Dragging along a line of boxes: past the middle of the one before or after, the two change places. Past the middle where
// that one will then be, so that a small box never jumps back and forth with a large one
function useSorting(pages: Page[], boxes: () => Element[], axis: "x" | "y", onMove: ((id: string, to: number) => void) | undefined, onPress?: (id: string) => void) {
  const [held, setHeld] = useState<{ id: string; at: number; moved: boolean } | null>(null);
  const along = (e: { clientX: number; clientY: number }) => axis === "x" ? e.clientX : e.clientY;
  useHeld(!!held, e => {
    if (!held || !onMove) return;
    const at = along(e);
    if (!held.moved) { if (Math.abs(at - held.at) > 6) setHeld({ ...held, moved: true }); return; }
    const from = pages.findIndex(p => p.id === held.id), spans = boxes().map(b => b.getBoundingClientRect()).map(r => axis === "x" ? [r.left, r.right] : [r.top, r.bottom]);
    const before = spans[from - 1], own = spans[from], after = spans[from + 1];
    if (before && at < Math.min((before[0] + before[1]) / 2, before[0] + own[1] - own[0])) onMove(held.id, from - 1);
    else if (after && at > Math.max((after[0] + after[1]) / 2, after[1] - own[1] + own[0])) onMove(held.id, from + 1);
  }, () => {
    if (held && !held.moved) onPress?.(held.id);
    setHeld(null);
  }, () => setHeld(null));
  return { moving: held?.moved ? held.id : null, hold: (id: string, e: React.PointerEvent) => { if (e.button === 0) setHeld({ id, at: along(e), moved: false }); } };
}

// The page buttons along the bottom, each in its own size: the current page outlined, and on a corner of each what is on
// or wrong on its page (Notices). In the editor they are dragged into another order, the current one is
// pressed again to open all their settings (PageButtons), and + Page asks for a name (the page is made once it has one).
// Hidden on screens they stay here, pale.
export function PageBar({ pages, current, onSelect, notices, edit }: {
  pages: Page[]; current: string; onSelect: (id: string) => void; notices?: Record<string, Notice[]>; edit?: PageEditing;
}) {
  const [open, setOpen] = useState(false), [adding, setAdding] = useState(false);
  const bar = useRef<HTMLElement>(null), root = useRef<HTMLDivElement>(null);
  const press = (id: string) => { if (id === current) setOpen(!open); else onSelect(id); };
  const { moving, hold } = useSorting(pages, () => [...bar.current!.querySelectorAll("[data-page]")], "x", edit?.onMove, press);

  // The open page's button is always in sight, also when they don't all fit
  const { button, wide } = buttonSize(pages.find(p => p.id === current) ?? {});
  useEffect(() => {
    const box = bar.current, on = box?.querySelector<HTMLElement>("[aria-current=page]");
    if (box && on) box.scrollTo({ left: on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2 });
  }, [current, pages.length, button, wide]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  const nav = (
    <nav ref={bar} aria-label="Dashboard pages" className={cn("relative flex max-w-full items-center gap-2 overflow-x-auto px-2 py-2 [scrollbar-width:none]", edit && "[&>*]:pointer-events-auto")}>
      {pages.map((p, n) => {
        const list = notices?.[p.id] ?? [];
        const active = p.id === current;
        return (
          <button key={p.id} data-page type="button" aria-current={active ? "page" : undefined} aria-expanded={edit && active ? open : undefined} title={edit ? active ? "Click for name, size and order" : "Drag to move" : undefined}
            // With a mouse any page can be dragged; with a finger the open one, so that the others still scroll the bar
            onPointerDown={edit && (e => hold(p.id, e))}
            onClick={e => { if (!edit) onSelect(p.id); else if (e.detail === 0) press(p.id); }}
            onKeyDown={edit && (e => { const d = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0; if (d && pages[n + d]) { e.preventDefault(); edit.onMove(p.id, n + d); } })}
            style={shaped(p)}
            className={cn("relative flex shrink-0 items-center gap-1.5 rounded-xl border font-semibold transition-colors select-none",
              active ? chosen : floating,
              edit && active && "touch-none", moving === p.id && "z-10 scale-105 cursor-grabbing shadow-lg", edit?.hidden && "opacity-50")}>
            {p.name}
            {edit && active && <Pencil aria-hidden className="h-[0.85em] w-[0.85em] opacity-70" />}
            {list.length > 0 && <Notices list={list} />}
          </button>
        );
      })}
      {edit && adding ? <NewPage onDone={name => { setAdding(false); if (name) edit.onAdd(name); }} name={`Page ${pages.length + 1}`} size={commonSize(pages) ?? {}} /> : edit && !edit.full && (
        <button type="button" onClick={() => setAdding(true)} style={shaped(commonSize(pages) ?? {})} className={cn("flex shrink-0 items-center gap-1 rounded-xl border border-dashed font-semibold text-brand transition-colors", floating, "border-primary/60")}>
          <Plus className="h-[1.1em] w-[1.1em]" />Page
        </button>
      )}
    </nav>
  );
  if (!edit) return nav;
  return (
    <div ref={root} className="relative flex w-full justify-center">
      {nav}
      {open && <PageButtons pages={pages} current={current} edit={edit} onSelect={onSelect} />}
    </div>
  );
}

const SIZES = [["wide", "Width"], ["tall", "Height"], ["button", "Text"]] as const;

// All page buttons in a list, over the bar: each is dragged by its grip into its place, renamed and deleted here. Under it
// their size: of all of them, unless only the open page's is chosen
function PageButtons({ pages, current, edit, onSelect }: { pages: Page[]; current: string; edit: PageEditing; onSelect: (id: string) => void }) {
  const list = useRef<HTMLUListElement>(null);
  const [own, setOwn] = useState(false);
  const page = pages.find(p => p.id === current) ?? pages[0], size = buttonSize(page);
  const { moving, hold } = useSorting(pages, () => [...list.current!.children], "y", edit.onMove);
  return (
    <div role="group" aria-label="Page buttons" className="ui-float pointer-events-auto absolute bottom-full z-30 flex max-h-[60dvh] w-full max-w-xl flex-col gap-2 overflow-y-auto rounded-xl border border-edge bg-popover p-3 text-sm shadow-lg">
      <ul ref={list} className="flex flex-col gap-1">
        {pages.map((p, n) => (
          <li key={p.id} onFocus={() => { if (p.id !== current) onSelect(p.id); }}
            className={cn("flex items-center gap-2 rounded-lg px-1 py-0.5", p.id === current && "bg-accent", moving === p.id && "ring-1 ring-brand")}>
            <button type="button" aria-label={`Move ${p.name}`} title="Drag to move" onPointerDown={e => hold(p.id, e)}
              onKeyDown={e => { const d = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0; if (d) { e.preventDefault(); if (pages[n + d]) edit.onMove(p.id, n + d); } }}
              className={cn("flex h-9 w-7 shrink-0 touch-none items-center justify-center rounded-md text-muted-foreground hover:text-foreground", moving === p.id ? "cursor-grabbing" : "cursor-grab")}><GripVertical className="h-4 w-4" /></button>
            <Input aria-label={`Name of page ${n + 1}`} value={p.name} maxLength={40} onChange={e => edit.onRename(p.id, e.target.value)} onBlur={() => { if (!p.name.trim()) edit.onRename(p.id, `Page ${n + 1}`); }}
              className="h-9 min-w-0 flex-1" />
            {pages.length > 1 && (
              <button type="button" aria-label={`Delete ${p.name}`} title="Delete page" className="flex h-9 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive hover:text-white"
                onClick={() => { if (!p.cards.length || confirm(`Delete ${p.name} and its ${p.cards.length} card${p.cards.length === 1 ? "" : "s"}?`)) edit.onDelete(p.id); }}>
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </li>
        ))}
      </ul>
      <div role="group" aria-label="Size of the buttons" className="flex flex-col gap-2 border-t pt-2 pl-2">
        {pages.length > 1 && <div className="flex max-sm:flex-col"><Segmented value={own ? "one" : "all"} onChange={v => setOwn(v === "one")} options={[{ value: "all", label: "All buttons" }, { value: "one", label: `Only ${page.name}` }]} /></div>}
        <div className="grid gap-x-4 gap-y-2 sm:grid-cols-3">
          {SIZES.map(([key, label]) => (
            <label key={key} className="flex min-w-0 items-center gap-2 sm:flex-col sm:items-stretch sm:gap-1">
              <span className="flex shrink-0 justify-between gap-2 max-sm:w-[7.5em]"><span className="font-medium">{label}</span><span className="tabular-nums text-muted-foreground">{size[key]} %</span></span>
              <Range aria-label={`${label} of ${own ? page.name : "all buttons"}`} min={BUTTON[key].min} max={BUTTON[key].max} step={5} value={size[key]} onChange={e => edit.onSize(own ? page.id : null, { [key]: Number(e.target.value) })} className="w-full min-w-0" />
            </label>
          ))}
        </div>
      </div>
      <label className="flex items-center justify-between gap-3 border-t pt-2 pl-2 font-medium">Show them on screens<Switch checked={!edit.hidden} onCheckedChange={on => edit.onHide(!on)} aria-label="Show page buttons on screens" /></label>
    </div>
  );
}

// A page that doesn't exist yet: Enter makes it (with the name shown when none is typed); Esc, or leaving it empty, doesn't
function NewPage({ name, size, onDone }: { name: string; size: Partial<ButtonSize>; onDone: (name: string | null) => void }) {
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null), done = useRef(false);
  useEffect(() => { input.current?.focus(); }, []);
  const finish = (v: string | null) => { if (!done.current) { done.current = true; onDone(v); } };
  return (
    <span style={shaped(size)} className={cn("flex shrink-0 items-center gap-1 rounded-xl border font-semibold", chosen)}>
      <input ref={input} aria-label="New page name" value={text} maxLength={40} placeholder={name} onChange={e => setText(e.target.value)} onBlur={() => finish(text.trim() || null)}
        onKeyDown={e => { if (e.key === "Enter") finish(text.trim() || name); else if (e.key === "Escape") finish(null); }} className="min-w-[4ch] bg-transparent outline-none placeholder:text-muted-foreground [field-sizing:content]" />
    </span>
  );
}
