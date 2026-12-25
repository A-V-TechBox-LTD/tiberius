"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export interface SwipeAction { label: string; icon: React.ElementType; onClick: () => void; destructive?: boolean }

// A list row whose actions sit behind it on a touch screen, as in iOS Mail: swipe left to reveal them, tap one, or tap
// anywhere else (or swipe back) to close. Mouse and pen don't drag; the row's own buttons serve them.
export function SwipeRow({ actions, className, children }: { actions: SwipeAction[]; className?: string; children: React.ReactNode }) {
  const [offset, setOffset] = React.useState(0);
  const [dragging, setDragging] = React.useState(false);
  const root = React.useRef<HTMLDivElement>(null);
  const tray = React.useRef<HTMLDivElement>(null);
  const g = React.useRef<{ x: number; y: number; base: number; axis: "x" | "y" | null } | null>(null);

  // An open row closes when anything else is touched
  React.useEffect(() => {
    if (!offset) return;
    const close = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOffset(0); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [offset]);

  const width = () => tray.current?.offsetWidth ?? 0;

  return (
    <div ref={root} className={cn("relative overflow-hidden", className)}>
      <div ref={tray} className="swipe-actions" style={{ visibility: offset ? "visible" : "hidden" }}>
        {actions.map(a => (
          <button key={a.label} type="button" tabIndex={-1} onClick={() => { setOffset(0); a.onClick(); }} className={a.destructive ? "bg-destructive" : "bg-[oklch(0.6_0.01_286)]"}>
            <a.icon className="h-5 w-5" />{a.label}
          </button>
        ))}
      </div>
      <div
        className={cn("relative touch-pan-y bg-card", !dragging && "transition-[translate] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]")}
        style={{ translate: `${offset}px 0` }}
        onPointerDown={e => { if (e.pointerType === "touch") g.current = { x: e.clientX, y: e.clientY, base: offset, axis: null }; }}
        onPointerMove={e => {
          const s = g.current;
          if (!s) return;
          const dx = e.clientX - s.x, dy = e.clientY - s.y;
          if (!s.axis) {
            if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
            s.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
            if (s.axis === "x") { e.currentTarget.setPointerCapture(e.pointerId); setDragging(true); }
          }
          if (s.axis !== "x") return;
          const w = width(), next = s.base + dx;
          // Past the actions the row resists, as on iOS
          setOffset(next > 0 ? 0 : next < -w ? -w + (next + w) / 4 : next);
        }}
        onPointerUp={() => {
          const s = g.current;
          g.current = null;
          if (s?.axis !== "x") return;
          setDragging(false);
          setOffset(o => (o < -width() / 2 ? -width() : 0));
        }}
        onPointerCancel={() => { g.current = null; setDragging(false); setOffset(o => (o < -width() / 2 ? -width() : 0)); }}
      >
        {children}
      </div>
    </div>
  );
}
