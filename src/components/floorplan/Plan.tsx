"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Palette, X } from "lucide-react";
import { toast } from "sonner";
import { setSwitch, type Dash } from "@/components/dashboards/context";
import { CardIcon } from "@/components/dashboards/icons";
import { useRem } from "@/components/dashboards/grid";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { COLORS } from "@/lib/dashboards/types";
import { resolve, type Resolved } from "@/lib/dashboards/entities";
import { switchOf } from "@/lib/dashboards/styles";
import { isLamp, isLit, pressOf, type Placed, type SavedPlan } from "@/lib/floorplan/types";
import { useNarrow } from "@/lib/use-narrow";
import { cn } from "@/lib/utils";

const HOLD_MS = 500, MOVED = 5;   // pixels a finger may tremble
const round = (n: number) => Math.round(Math.min(100, Math.max(0, n)) * 100) / 100;

// Where a point of the screen is on the picture (percent), also when the picture is turned; null: beside it
export function pointOn(stage: HTMLElement | null, x: number, y: number): { x: number; y: number } | null {
  const b = stage?.getBoundingClientRect();
  if (!stage || !b || x < b.left || x > b.right || y < b.top || y > b.bottom) return null;
  const across = (x - b.left) / b.width * 100, down = (y - b.top) / b.height * 100;
  return stage.dataset.turned === undefined ? { x: round(across), y: round(down) } : { x: round(down), y: round(100 - across) };
}

export const nameOf = (item: Placed, r: Resolved, scenes: { id: number; name: string }[]) => item.sceneId ? scenes.find(s => s.id === item.sceneId)?.name ?? "Scene removed" : r.name;
export const stateOf = (item: Placed, r: Resolved) => item.sceneId ? "Scene" : !r.entry ? "Not in Tiberius any more" : !r.online ? "Offline" : r.control?.type === "button" ? "Button" : r.state;

const lightOf = (i: Placed) => typeof i.light === "number" ? i.light : i.drawn;
const BUSY = /clean|return|running|washing|spot|zone|mapping/i;
// The colours of its icon: what is on, open or at work stands out
function lookOf(item: Placed, r: Resolved): React.CSSProperties | undefined {
  const lit = (background: string, color = "white", glow = false) => ({ background, color, ...(glow ? { boxShadow: `0 0 1em .15em color-mix(in oklch, ${background} 60%, transparent)` } : {}) });
  const kind = r.entry?.device.kind;
  if (item.sceneId) return lit(COLORS.purple);
  if (!r.online) return undefined;
  if (r.attention) return lit(COLORS.orange);
  if (r.on) return isLamp(r, item.icon) ? lit("oklch(0.85 0.15 82)", "oklch(0.3 0.07 70)", true) : lit(kind === "cover" ? COLORS.purple : COLORS.blue);
  if (kind === "cover" && !/^closed$/i.test(r.state)) return lit(COLORS.purple);
  if (kind === "camera") return lit("oklch(0.95 0.01 270)", "oklch(0.27 0.03 270)");
  if (kind === "vacuum" && BUSY.test(r.state) || kind === "media" && r.entry?.device.media?.state === "playing") return lit(COLORS.teal);
  return undefined;
}
// A sensor says what it measures; a door or motion sensor's icon and colour say it all
const showsValue = (r: Resolved) => r.online && r.attention === null && (!!r.reading || r.control?.type === "number" || r.entry?.device.kind === "sensor");

// A floorplan: its picture with rooms lit where a light is on, and an icon for everything placed on it. A picture wider
// than tall is turned upright where that shows it larger (a phone); the icons stay upright.
// fit: inside a box, or as wide as there is room. open: whose panel shows, beside its icon (a sheet on a phone).
// edit: icons are dragged and a press opens their panel instead of switching them
export function Plan({ plan, dash, fit, hidden, open, onOpen, panel, edit, stage: given, className }: {
  plan: SavedPlan; dash: Dash; fit: "box" | "width"; hidden?: (item: Placed) => boolean;
  open: string | null; onOpen: (id: string | null) => void; panel: (item: Placed) => React.ReactNode;
  edit?: { onMove: (id: string, x: number, y: number, done: boolean) => void; onRemove: (id: string) => void }; stage?: React.RefObject<HTMLDivElement | null>; className?: string;
}) {
  const own = useRef<HTMLDivElement>(null), stage = given ?? own, frame = useRef<HTMLDivElement>(null);
  const rem = useRem(), narrow = useNarrow();
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const seen = new ResizeObserver(() => setBox({ w: el.offsetWidth, h: el.offsetHeight }));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  const ratio = plan.ratio;
  // How much of the box a picture of these proportions fills
  const size = (r: number) => { const w = Math.min(box!.w, fit === "width" ? Infinity : box!.h * r); return w * w / r; };
  const turned = !!box && box.w < rem * 40 && ratio > 1.2 && size(1 / ratio) > size(ratio) * 1.2;
  const shape = turned ? 1 / ratio : ratio;
  const spot = (i: Placed) => turned ? { x: 100 - i.y, y: i.x } : { x: i.x, y: i.y };
  const at = (i: Placed): React.CSSProperties => { const p = spot(i); return { left: `clamp(1.1em, ${p.x}%, 100% - 1.1em)`, top: `clamp(1.1em, ${p.y}%, 100% - 1.1em)` }; };
  const picture = cn("absolute", turned ? "top-1/2 left-1/2 max-w-none -translate-1/2 rotate-90" : "inset-0 h-full w-full");
  const area = turned ? { width: `${ratio * 100}%`, height: `${100 / ratio}%` } : undefined;

  const items = useMemo(() => plan.items.map(item => ({ item, r: resolve(item.entity, dash.devices) })), [plan.items, dash.devices]);
  const shown = items.filter(({ item }) => !hidden?.(item));
  const now = shown.find(({ item }) => item.id === open);
  const [moving, setMoving] = useState(false);

  function press(item: Placed, r: Resolved) {
    if (edit) return onOpen(open === item.id ? null : item.id);
    const what = pressOf(item, r), t = item.entity;
    if (what === "scene") {
      if (dash.scenes.some(s => s.id === item.sceneId)) void dash.runScene(item.sceneId!);
      else toast.error("The scene was removed");
    } else if (what === "menu" || !r.online || !t) onOpen(open === item.id ? null : item.id);
    else if (what === "button") void dash.run(t, r.control!.key, r.control!.label).then(ok => { if (ok) toast.success(`${r.name} done`); });
    else { const sw = switchOf(r)!; void setSwitch(dash, t, sw, !sw.on); }
  }

  const title = now && nameOf(now.item, now.r, dash.scenes);
  return (
    <div ref={frame} className={cn("relative flex w-full items-center justify-center", fit === "box" && "h-full", className)}>
      {box && (
        <div ref={stage} data-plan data-turned={turned ? "" : undefined} className="relative isolate shrink-0 rounded-[inherit] [container-type:size]"
          style={{ aspectRatio: shape, width: fit === "width" ? "100%" : `min(100%, ${box.h * shape}px)`, "--icon": `clamp(${dash.still ? "0.2rem" : "0.8rem"}, ${turned ? "1.08cqh" : "1.08cqw"}, 1.5rem)` } as React.CSSProperties}>
          <div className={cn("absolute inset-0 overflow-hidden bg-muted", fit === "width" || edit ? "rounded-xl" : "rounded-[inherit]")}>
            {/* An uploaded picture; not a logo or icon, so no BrandMark */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {plan.imageId && <img src={dash.planImage(plan.id, plan.imageId)} alt={plan.name} draggable={false} className={picture} style={area} />}
            {items.filter(({ item, r }) => item.light !== "none" && isLamp(r, item.icon) && (!lightOf(item) || !dash.still || isLit(r, item.icon))).map(({ item, r }) => {
              const p = spot(item), fade = cn("pointer-events-none transition-opacity duration-500", isLit(r, item.icon) ? "opacity-100" : "opacity-0");
              const light = lightOf(item);
              // A picture of the home with it on, or on a home drawn in 3D only the light it adds
              // eslint-disable-next-line @next/next/no-img-element
              return light ? <img key={item.id} src={dash.planImage(plan.id, light)} alt="" draggable={false} className={cn(picture, fade, light === item.drawn ? "mix-blend-screen" : "mix-blend-lighten")} style={area} />
                : <span key={item.id} aria-hidden className={cn("absolute inset-0 mix-blend-soft-light", fade)} style={{ background: `radial-gradient(circle at ${p.x}% ${p.y}%, oklch(0.93 0.14 80) 0, oklch(0.88 0.15 75 / 0.75) 9cqmax, transparent 20cqmax)` }} />;
            })}
          </div>
          {shown.map(({ item, r }) => (
            <Spot key={item.id} item={item} r={r} name={nameOf(item, r, dash.scenes)} style={at(item)} chosen={open === item.id} hold={!edit && !item.sceneId}
              onPress={() => press(item, r)} onHold={() => onOpen(item.id)}
              edit={edit && {
                move: (x, y, done) => {
                  setMoving(!done);
                  const b = stage.current!.getBoundingClientRect(), p = pointOn(stage.current, Math.min(b.right, Math.max(b.left, x)), Math.min(b.bottom, Math.max(b.top, y)));
                  if (p) edit.onMove(item.id, p.x, p.y, done);
                },
                // On the screen, whichever way the picture is turned
                nudge: (dx, dy) => edit.onMove(item.id, round(item.x + (turned ? dy : dx)), round(item.y + (turned ? -dx : dy)), true),
                remove: () => edit.onRemove(item.id),
              }} />
          ))}
          {now && !narrow && !moving && (
            <Popover.Root open onOpenChange={o => { if (!o) onOpen(null); }}>
              <Popover.Anchor asChild><span aria-hidden className="pointer-events-none absolute h-[2.15em] w-[2.15em] -translate-1/2 text-(length:--icon)" style={at(now.item)} /></Popover.Anchor>
              <Popover.Portal>
                <Popover.Content side="right" align="start" sideOffset={10} collisionPadding={12} aria-label={title} onOpenAutoFocus={e => e.preventDefault()}
                  // A press on its own icon closes it by itself
                  onInteractOutside={e => { if ((e.detail.originalEvent.target as Element | null)?.closest?.(`[data-item="${now.item.id}"]`)) e.preventDefault(); }}
                  className="ui-dialog z-50 max-h-(--radix-popover-content-available-height) w-[min(21rem,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain rounded-xl border border-edge bg-popover p-4 text-popover-foreground shadow-xl outline-none data-[state=open]:animate-pop-in">
                  {/* A device's own card has its name and state on it */}
                  {(edit || !now.r.entry) && <div className="mb-3 flex items-start gap-2.5">
                    <span className="min-w-0 flex-1"><span className="block font-semibold leading-snug wrap-break-word">{title}</span><span className={cn("block text-sm text-muted-foreground", now.r.entry && !now.r.online && "text-destructive")}>{stateOf(now.item, now.r)}</span></span>
                    <Popover.Close aria-label="Close" className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"><X className="h-4 w-4" /></Popover.Close>
                  </div>}
                  {panel(now.item)}
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          )}
          {narrow && !moving && (
            <Dialog open={!!now} onOpenChange={o => { if (!o) onOpen(null); }}>
              <DialogContent>
                <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{now && stateOf(now.item, now.r)}</DialogDescription></DialogHeader>
                {now && panel(now.item)}
              </DialogContent>
            </Dialog>
          )}
        </div>
      )}
    </div>
  );
}

// One icon on the plan. Pressed: what it does; held (or the right button): its menu. While editing it is dragged, or moved
// with the arrow keys
function Spot({ item, r, name, style, chosen, hold, edit, onPress, onHold }: {
  item: Placed; r: Resolved; name: string; style: React.CSSProperties; chosen: boolean; hold: boolean; onPress: () => void; onHold: () => void;
  edit?: { move: (x: number, y: number, done: boolean) => void; nudge: (dx: number, dy: number) => void; remove: () => void };
}) {
  const from = useRef<{ x: number; y: number; moved: boolean } | null>(null), timer = useRef<ReturnType<typeof setTimeout>>(undefined), used = useRef(false);
  useEffect(() => () => clearTimeout(timer.current), []);
  const state = stateOf(item, r), value = showsValue(r), off = !item.sceneId && !r.online;
  const end = (e: React.PointerEvent) => {
    clearTimeout(timer.current);
    if (from.current?.moved) { used.current = true; edit?.move(e.clientX, e.clientY, true); }
    from.current = null;
  };
  const arrows: Record<string, [number, number]> = { ArrowLeft: [-0.5, 0], ArrowRight: [0.5, 0], ArrowUp: [0, -0.5], ArrowDown: [0, 0.5] };
  return (
    <button type="button" data-item={item.id} title={`${name} · ${state}`} aria-label={`${name}: ${state}`} aria-expanded={chosen || undefined}
      onPointerDown={e => {
        used.current = false;
        if (e.button) return;
        from.current = { x: e.clientX, y: e.clientY, moved: false };
        if (edit) e.currentTarget.setPointerCapture(e.pointerId);
        else if (hold) timer.current = setTimeout(() => { used.current = true; onHold(); }, HOLD_MS);
      }}
      onPointerMove={e => {
        const f = from.current;
        if (!f || (!f.moved && Math.hypot(e.clientX - f.x, e.clientY - f.y) < MOVED)) return;
        clearTimeout(timer.current);
        if (edit) { f.moved = true; edit.move(e.clientX, e.clientY, false); }
      }}
      onPointerUp={end} onPointerCancel={end} onPointerLeave={() => clearTimeout(timer.current)}
      onContextMenu={e => { e.preventDefault(); clearTimeout(timer.current); if (hold && !used.current) { used.current = true; onHold(); } }}
      onClick={() => { if (used.current) used.current = false; else onPress(); }}
      onKeyDown={e => {
        used.current = false;
        if (!edit) return;
        if (arrows[e.key]) { e.preventDefault(); edit.nudge(...arrows[e.key]); }
        else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); edit.remove(); }
      }}
      className={cn("absolute flex h-[2.15em] min-w-[2.15em] -translate-1/2 items-center justify-center gap-[0.3em] rounded-full text-(length:--icon) text-white shadow-[0_0.1em_0.4em_rgb(0_0_0/0.45),inset_0_0_0_1px_rgb(255_255_255/0.18)] outline-none select-none [-webkit-touch-callout:none] transition-[background-color,box-shadow,scale] duration-300 hover:z-10 hover:scale-110 focus-visible:z-10 focus-visible:ring-[0.2em] focus-visible:ring-ring motion-reduce:transition-none",
        edit ? "cursor-grab touch-none active:cursor-grabbing" : "touch-manipulation", value && "px-[0.6em]", off && "opacity-70 ring-2 ring-destructive", chosen && "z-10 ring-[0.2em] ring-white", "bg-[oklch(0.24_0.03_275/0.78)]")}
      style={{ ...lookOf(item, r), ...style }}>
      {item.sceneId && !item.icon ? <Palette aria-hidden className="h-[1.1em] w-[1.1em]" /> : <CardIcon icon={item.icon} resolved={r} className="h-[1.1em] w-[1.1em] shrink-0" />}
      {value && <span className="text-[0.85em] font-semibold whitespace-nowrap tabular-nums">{r.state}</span>}
    </button>
  );
}
