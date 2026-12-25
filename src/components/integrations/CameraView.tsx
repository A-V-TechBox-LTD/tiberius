"use client";

import { useCallback, useRef, useState } from "react";
import { Minus, Plus, X } from "lucide-react";
import { LiveView } from "@/components/integrations/LiveView";
import { LARGE, useLargeView } from "@/components/integrations/use-large-view";
import { cn } from "@/lib/utils";

interface Zoom { scale: number; x: number; y: number }   // x, y: how far the picture is moved, in parts of its frame
const WHOLE: Zoom = { scale: 1, x: 0, y: 0 };
const MOST = 10;

// The picture never leaves its frame: at 100 % it is centred, zoomed in it can be moved as far as its edges
function within({ scale, x, y }: Zoom): Zoom {
  const s = Math.min(MOST, Math.max(1, scale)), far = (s - 1) / 2;
  return { scale: s, x: Math.min(far, Math.max(-far, x)), y: Math.min(far, Math.max(-far, y)) };
}

// A camera's live view: pressed, it opens in a large window over the page. The same video goes there
// (useLargeView), so nothing stops or connects again; a camera with a sharper stream then switches to it. There: Ctrl + scroll (or a
// pinch) zooms where the pointer is, dragging moves the picture, a double click zooms in and back; the X, Esc or a
// press beside the window closes it.
export function CameraView({ live, picture, name, sharper, mp4, className }: { live: string; picture: string; name: string; sharper?: boolean; mp4?: boolean; className?: string }) {
  const stage = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(WHOLE);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const [held, setHeld] = useState(false);

  // By a factor, keeping what is at (px, py) of the frame in place (parts of it, from its middle)
  const zoomBy = useCallback((factor: number, px = 0, py = 0) => setZoom(z => {
    const scale = Math.min(MOST, Math.max(1, z.scale * factor)), k = scale / z.scale;
    return within({ scale, x: px - (px - z.x) * k, y: py - (py - z.y) * k });
  }), []);

  const close = useCallback(() => { setOpen(false); setZoom(WHOLE); setHeld(false); fingers.current.clear(); }, []);

  const box = useLargeView(open, {
    close,
    wheel: e => {
      if (!e.ctrlKey && !e.metaKey) return;
      const r = stage.current!.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
      zoomBy(Math.exp(-Math.max(-100, Math.min(100, e.deltaMode ? e.deltaY * 33 : e.deltaY)) / 300), (e.clientX - r.left) / r.width - 0.5, (e.clientY - r.top) / r.height - 0.5);
    },
    key: e => {
      if (e.key === "+" || e.key === "=") zoomBy(1.5);
      else if (e.key === "-") zoomBy(1 / 1.5);
      else if (e.key === "0") setZoom(WHOLE);
      else return false;
      return true;
    },
  });

  function move(e: React.PointerEvent<HTMLDivElement>) {
    const was = fingers.current.get(e.pointerId);
    if (!was) return;
    const r = e.currentTarget.getBoundingClientRect(), now = { x: e.clientX, y: e.clientY };
    const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1];
    fingers.current.set(e.pointerId, now);
    if (!other) { setZoom(z => within({ ...z, x: z.x + (now.x - was.x) / r.width, y: z.y + (now.y - was.y) / r.height })); return; }
    const apart = (a: { x: number; y: number }) => Math.hypot(a.x - other.x, a.y - other.y);
    zoomBy(apart(now) / Math.max(1, apart(was)), ((now.x + other.x) / 2 - r.left) / r.width - 0.5, ((now.y + other.y) / 2 - r.top) / r.height - 0.5);
  }
  const release = (e: React.PointerEvent) => { fingers.current.delete(e.pointerId); setHeld(fingers.current.size > 0); };

  const { tool } = LARGE;
  return (
    <div className={cn("relative aspect-video w-full", className)}>
      <div
        ref={box}
        {...(open ? { role: "dialog", "aria-modal": true, "aria-label": `Live view of ${name}`, tabIndex: -1, onClick: (e: React.MouseEvent) => { if (e.target === e.currentTarget) close(); } } : {})}
        className={open ? LARGE.box : "h-full w-full"}
      >
        {/* As large as its header and a rim of the page around it leave room for */}
        <div className={open ? cn(LARGE.window, "w-[min(92vw,calc((92dvh-3.5rem)*16/9))]") : "h-full w-full"}>
          {open && (
            <div className={LARGE.header}>
              <span className="min-w-0 flex-1 truncate font-semibold">{name}</span>
              <button type="button" className={tool} aria-label="Zoom out" disabled={zoom.scale <= 1} onClick={() => zoomBy(1 / 1.5)}><Minus className="h-4 w-4" /></button>
              <button type="button" className={cn(tool, "w-14 px-0 text-sm tabular-nums")} aria-label="Show the whole picture" title="Ctrl + scroll zooms" onClick={() => setZoom(WHOLE)}>{Math.round(zoom.scale * 100)} %</button>
              <button type="button" className={tool} aria-label="Zoom in" disabled={zoom.scale >= MOST} onClick={() => zoomBy(1.5)}><Plus className="h-4 w-4" /></button>
              <button type="button" className={cn(tool, "ml-2 bg-accent text-foreground")} aria-label="Close" title="Close (Esc)" onClick={close}><X className="h-4 w-4" /></button>
            </div>
          )}
          <div ref={stage} className={open ? "relative aspect-video w-full overflow-hidden bg-black" : "h-full w-full"}>
            <div
              className="h-full w-full"
              style={open ? { transform: `translate(${zoom.x * 100}%, ${zoom.y * 100}%) scale(${zoom.scale})` } : undefined}
            >
              <LiveView live={live} mp4={mp4} large={open && sharper ? `${live}&large=1` : undefined} picture={picture} name={name} className={cn("aspect-auto h-full", open ? "rounded-none bg-black text-white" : className)} />
            </div>
            {open && (
              <div
                className={cn("absolute inset-0 touch-none select-none", zoom.scale > 1 && (held ? "cursor-grabbing" : "cursor-grab"))}
                onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); setHeld(true); }}
                onPointerMove={move}
                onPointerUp={release}
                onPointerCancel={release}
                onDoubleClick={e => {
                  const r = e.currentTarget.getBoundingClientRect();
                  if (zoom.scale > 1) setZoom(WHOLE); else zoomBy(2.5, (e.clientX - r.left) / r.width - 0.5, (e.clientY - r.top) / r.height - 0.5);
                }}
              />
            )}
          </div>
        </div>
        {!open && (
          <button type="button" aria-label={`Open ${name} large`} title="Open large" onClick={() => setOpen(true)}
            className="absolute inset-0 cursor-zoom-in rounded-lg focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 focus-visible:ring-inset" />
        )}
      </div>
    </div>
  );
}
