"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Maximize2, Power, PowerOff, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { pictureError } from "@/components/integrations/LiveView";
import { LARGE, useLargeView } from "@/components/integrations/use-large-view";
import type { DeviceControl } from "@/lib/integrations/types";
import { cn } from "@/lib/utils";

interface Point { x: number; y: number }   // parts of the picture, 0 to 1

// The screen's picture, about once a second, and one after another for a moment after a touch. seen: the picture already
// here; the server answers when there is a newer one, and paces a display that is slow at them (displayPicture). A page
// not looked at asks for none
function useScreen(src: string) {
  const [picture, setPicture] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const wake = useRef(() => {}), quick = useRef(0);
  useEffect(() => {
    let gone = false, held: string | null = null, missed = 0, number = "";
    const pause = (ms: number) => new Promise<void>(done => {
      const t = setTimeout(end, ms);
      function end() { clearTimeout(t); wake.current = () => {}; done(); }
      wake.current = end;
    });
    const seen = () => { if (!document.hidden) wake.current(); };
    document.addEventListener("visibilitychange", seen);
    (async () => {
      while (!gone) {
        if (document.hidden) { await pause(60_000); continue; }
        const started = Date.now();
        const res = await fetch(`${src}&t=${started}&seen=${number}`, { cache: "no-store" }).catch(() => null);
        const blob = res?.ok ? await res.blob().catch(() => null) : null;
        if (gone) return;
        if (blob) {
          const next = URL.createObjectURL(blob);
          if (held) URL.revokeObjectURL(held);
          held = next;
          number = res!.headers.get("X-Picture") ?? "";
          missed = 0;
          setPicture(next);
          setError(null);
        } else {
          const why = await pictureError(res);
          if (!gone && (++missed > 1 || !held)) setError(why);   // one missed picture keeps the last
        }
        const every = !blob ? 5000 : Date.now() < quick.current ? 250 : 1000;
        await pause(Math.max(0, every - (Date.now() - started)));
      }
    })();
    return () => { gone = true; document.removeEventListener("visibilitychange", seen); wake.current(); if (held) URL.revokeObjectURL(held); };
  }, [src]);
  const touched = useCallback(() => { quick.current = Date.now() + 5000; wake.current(); }, []);
  return { picture, error, touched };
}

const ARROWS: Record<string, [Point, Point]> = {
  ArrowRight: [{ x: 0.8, y: 0.5 }, { x: 0.2, y: 0.5 }], ArrowLeft: [{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }],
  ArrowDown: [{ x: 0.5, y: 0.8 }, { x: 0.5, y: 0.2 }], ArrowUp: [{ x: 0.5, y: 0.2 }, { x: 0.5, y: 0.8 }],
};

// A wall display's screen: a tap or a swipe on its picture is done on the display itself, where it stands on the page and
// large, which only Control opens (there the arrow keys swipe too). On the page a finger sliding up or down still scrolls
// the page.
// touch: where touches go; power: its screen on / off controls; buttons: those and Control under the picture, else Control
// is a small button on it
export function ScreenView({ name, picture: src, touch, power, onPower, buttons, className }: {
  name: string; picture: string; touch: string; power: DeviceControl[]; onPower: (c: DeviceControl) => unknown; buttons?: boolean; className?: string;
}) {
  const { picture, error, touched } = useScreen(src);
  const img = useRef<HTMLImageElement>(null);
  const [open, setOpen] = useState(false);
  const [shape, setShape] = useState(16 / 10);   // the picture's own, once it is there
  const [finger, setFinger] = useState<(Point & { up?: boolean }) | null>(null);
  const from = useRef<Point | null>(null), queue = useRef<Promise<void>>(Promise.resolve()), waiting = useRef(0);

  const close = useCallback(() => { setOpen(false); setFinger(null); from.current = null; }, []);

  // One after another, in the order they were made; the picture is asked for after the last of them
  const send = useCallback((a: Point, b?: Point) => {
    const w = img.current?.naturalWidth, h = img.current?.naturalHeight;
    if (!w || !h) return;
    const px = (v: number, size: number) => Math.min(size - 1, Math.max(0, Math.round(v * size)));
    const body = JSON.stringify({ x: px(a.x, w), y: px(a.y, h), ...(b ? { toX: px(b.x, w), toY: px(b.y, h) } : {}) });
    waiting.current++;
    queue.current = queue.current.then(async () => {
      const res = await fetch(touch, { method: "POST", headers: { "Content-Type": "application/json" }, body }).catch(() => null);
      if (!--waiting.current) touched();
      if (res?.ok) return;
      const why = (await res?.json().catch(() => null) as { error?: string } | null)?.error;
      toast.error(why ?? "The connection to Tiberius was lost", { id: "screen-touch", duration: 8000 });
    });
  }, [touch, touched]);

  const box = useLargeView(open, { close, key: e => { const way = ARROWS[e.key]; if (way) send(...way); return !!way; } });

  const at = (e: React.PointerEvent): Point => { const r = e.currentTarget.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
  const run = (c: DeviceControl) => Promise.resolve(onPower(c)).then(touched);
  const label = (c: DeviceControl) => c.key === "ui:on" ? "Screen on" : "Screen off";
  const icon = (c: DeviceControl, size: string) => c.key === "ui:on" ? <Power className={size} /> : <PowerOff className={size} />;

  return (
    <div className={cn("w-full", className)}>
      {/* The page keeps the picture's place while it is open */}
      <div className={cn("relative w-full", className ? "h-full" : "max-h-[70dvh]")} style={className ? undefined : { aspectRatio: shape }}>
        <div
          ref={box}
          {...(open ? { role: "dialog", "aria-modal": true, "aria-label": `Screen of ${name}`, tabIndex: -1, onClick: (e: React.MouseEvent) => { if (e.target === e.currentTarget) close(); } } : {})}
          className={open ? LARGE.box : "h-full w-full"}
        >
          <div className={open ? LARGE.window : "h-full w-full"} style={open ? { width: `min(94vw, calc((92dvh - 3.5rem) * ${shape}))` } : undefined}>
            {open && (
              <div className={LARGE.header}>
                <span className="min-w-0 flex-1 truncate font-semibold">{name}</span>
                {power.map(c => <button key={c.key} type="button" aria-label={label(c)} title={label(c)} className={cn(LARGE.tool, "gap-1.5 px-2 text-sm whitespace-nowrap")} onClick={() => run(c)}>{icon(c, "h-4 w-4")}<span className="max-sm:hidden">{label(c)}</span></button>)}
                <button type="button" className={cn(LARGE.tool, "ml-2 bg-accent text-foreground")} aria-label="Close" title="Close (Esc)" onClick={close}><X className="h-4 w-4" /></button>
              </div>
            )}
            <div className={cn("relative w-full", open ? "overflow-hidden bg-black" : "h-full", className && "bg-black")} style={open ? { aspectRatio: shape } : undefined}>
              {/* A display's screen through Tiberius; not a logo or icon, so no BrandMark */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {picture && <img ref={img} src={picture} alt={`Screen of ${name}`} draggable={false} onLoad={e => { const { naturalWidth: w, naturalHeight: h } = e.currentTarget; if (w && h) setShape(w / h); }} className={cn("h-full w-full object-contain", !open && !className && "rounded-lg")} />}
              {(error || !picture) && <div className={cn("absolute inset-0 flex items-center justify-center p-3 text-center text-sm", open ? "bg-black/70 text-white" : "bg-muted text-muted-foreground", !open && !className && "rounded-lg")}>{error}</div>}
              {picture && (
                <div className="absolute inset-0 flex items-center justify-center [container-type:size]">
                {/* As large as the picture in it, without the empty bands beside it */}
                <div
                  data-screen
                  className={cn("relative cursor-pointer select-none", open ? "touch-none" : "touch-pan-y")} style={{ width: `min(100cqw, calc(100cqh * ${shape}))`, aspectRatio: shape }}
                  onPointerDown={e => { if (!e.isPrimary || e.button) return; e.currentTarget.setPointerCapture(e.pointerId); from.current = at(e); setFinger(from.current); }}
                  onPointerMove={e => { if (from.current && e.isPrimary) setFinger(at(e)); }}
                  onPointerUp={e => {
                    const a = from.current, b = at(e), r = e.currentTarget.getBoundingClientRect();
                    if (!a || !e.isPrimary) return;
                    from.current = null;
                    setFinger({ ...b, up: true });
                    // A finger moves a little on every tap
                    if (Math.hypot((b.x - a.x) * r.width, (b.y - a.y) * r.height) < 12) send(a); else send(a, b);
                  }}
                  onPointerCancel={() => { from.current = null; setFinger(null); }}
                >
                  {finger && <span aria-hidden className={cn("pointer-events-none absolute h-10 w-10 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-white/30 shadow", finger.up && "opacity-0 transition-opacity duration-500")} style={{ left: `${finger.x * 100}%`, top: `${finger.y * 100}%` }} />}
                </div>
                </div>
              )}
            </div>
          </div>
          {!open && !buttons && picture && (
            <button type="button" aria-label={`Control ${name} in a large window`} title="Control" onClick={() => setOpen(true)}
              className="absolute right-[0.4rem] bottom-[0.4rem] z-10 flex h-8 w-8 items-center justify-center rounded-md bg-black/40 text-white transition-colors hover:bg-black/70 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40"><Maximize2 className="h-4 w-4" /></button>
          )}
        </div>
      </div>
      {buttons && (
        <div className="mt-3 flex gap-2 max-sm:gap-1.5">
          {power.map(c => <Button key={c.key} variant="outline" className="min-w-0 flex-1 max-sm:px-2" onClick={() => run(c)}>{icon(c, "mr-1.5 h-4 w-4 max-sm:hidden")}{label(c)}</Button>)}
          <Button variant="outline" className="min-w-0 flex-1 max-sm:px-2" onClick={() => setOpen(true)}><Maximize2 className="mr-1.5 h-4 w-4 max-sm:hidden" />Control</Button>
        </div>
      )}
    </div>
  );
}
