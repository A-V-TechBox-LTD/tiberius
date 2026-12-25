"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useDateTime } from "@/components/DateTimeProvider";
import type { Series } from "@/lib/dashboards/samples";
import { bandAt, type Bands } from "@/lib/dashboards/types";

// Categorical slots in fixed order (validated light and dark steps of the data-viz reference palette)
export const SERIES_COLORS = [
  "light-dark(#257de0, #338ced)", "light-dark(#f47230, #e76624)", "light-dark(#00b894, #00a888)", "light-dark(#f2a600, #d28e05)",
  "light-dark(#ee7fac, #e24d8b)", "light-dark(#008a17, #0aac23)", "light-dark(#6a4ce2, #9887ef)", "light-dark(#ec4647, #eb6263)",
];

// The lines, drawn from left to right when the graph appears. They keep their own coordinates (hours and values from where
// the graph began) and are moved into view as a whole, so time passing, a new value or another scale glides
function Lines({ lines, start, end, lo, hi }: { lines: { color?: string; pieces: Series[] }[]; start: number; end: number; lo: number; hi: number }) {
  const [from] = useState({ t: start, v: lo });
  const sx = 100 / (end - start) * 3600_000, sy = -100 / (hi - lo);
  const x = (t: number) => (t - from.t) / 3600_000, y = (v: number) => v - from.v;
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="chart-in absolute inset-0 h-full w-full" aria-hidden>
      <g className="transition-transform duration-1000 ease-in-out" style={{ transform: `translate(${-x(start) * sx}px, ${100 - y(lo) * sy}px) scale(${sx}, ${sy})` }}>
        {lines.flatMap((s, n) => s.pieces.map(piece => (
          <polyline key={`${n}-${piece[0][0]}`} fill="none" stroke={s.color ?? SERIES_COLORS[n % SERIES_COLORS.length]} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round"
            points={(piece.length > 1 ? piece : [piece[0], piece[0]]).map(p => `${x(p[0]).toFixed(5)},${Number(y(p[1]).toPrecision(8))}`).join(" ")} />
        )))}
      </g>
    </svg>
  );
}

// A value that counts up from nothing when it appears, and to its next one when it changes. Only the text on the screen
// runs; the value itself is in the page at once
export function Count({ value }: { value: string }) {
  const text = useRef<HTMLSpanElement>(null), at = useRef(0);
  useLayoutEffect(() => {
    const el = text.current, to = Number(value);
    if (!el || !/^-?\d+(\.\d+)?$/.test(value)) return;
    const from = at.current, digits = value.split(".")[1]?.length ?? 0;
    if (from === to || matchMedia("(prefers-reduced-motion: reduce)").matches) { at.current = to; return; }
    let frame = 0, began: number | null = null;
    const show = (part: number) => { at.current = part === 1 ? to : from + (to - from) * (1 - (1 - part) ** 3); el.textContent = part === 1 ? value : at.current.toFixed(digits); };
    const step = (now: number) => { began ??= now; const part = Math.min(1, (now - began) / GAUGE_MS); show(part); if (part < 1) frame = requestAnimationFrame(step); };
    show(0);
    frame = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(frame); el.textContent = value; };
  }, [value]);
  return <span ref={text}>{value}</span>;
}

const GAUGE_MS = 1000;       // as .gauge-in in globals.css
const GAP_MS = 35 * 60_000;   // a steady value is saved every 15 minutes
const SLOTS = 120;           // a longer time comes averaged into this many (seriesOf)
const fmt = (v: number) => String(Math.round(v * 10) / 10);

// Values over time: 2 px lines on a recessive frame, the lowest and highest value at the left, a crosshair with the
// values at that time on hover or touch, and a legend from two series
export function LineChart({ series, hours, className }: { series: { name: string; unit: string; points: Series; color?: string }[]; hours: number; className?: string }) {
  const { formatRecent } = useDateTime();
  const box = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);   // 0–1 across the chart
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  const end = Math.max(now, ...series.map(s => s.points.at(-1)?.[0] ?? 0));   // a value can be newer than the last look at the clock
  const start = end - hours * 3600_000;
  // Only the hours shown, in pieces: nothing is saved while a device is offline, and no line is drawn across that time
  const gap = Math.max(GAP_MS, hours * 3600_000 / SLOTS * 2.5);
  const lines = series.map(s => {
    const points = s.points.filter(p => p[0] >= start), pieces: Series[] = [];
    for (const p of points) { const last = pieces.at(-1); if (last && p[0] - last.at(-1)![0] <= gap) last.push(p); else pieces.push([p]); }
    return { ...s, points, pieces };
  });
  const all = lines.flatMap(s => s.points.map(p => p[1]));
  if (!all.length) return <div title="Values are saved each time the device is read" className={`flex min-h-0 items-center justify-center overflow-hidden text-center text-xs text-muted-foreground ${className ?? ""}`}>No values yet</div>;
  let lo = Math.min(...all), hi = Math.max(...all);
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.08;
  lo -= pad; hi += pad;
  const at = hover === null ? null : start + hover * (end - start);
  const nearest = (s: Series) => at === null || !s.length ? null : s.reduce((b, p) => Math.abs(p[0] - at) < Math.abs(b[0] - at) ? p : b);

  const move = (e: React.PointerEvent) => {
    const r = box.current?.getBoundingClientRect();
    if (r) setHover(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)));
  };
  return (
    <div className={`flex min-h-0 flex-col gap-1 ${className ?? ""}`}>
      <div className="relative flex min-h-0 flex-1 gap-1.5">
        <div className="flex flex-col justify-between text-[0.625rem] tabular-nums text-muted-foreground">
          <span>{fmt(hi - pad)}</span><span>{fmt(lo + pad)}</span>
        </div>
        <div ref={box} className="relative min-h-0 flex-1 touch-pan-y border-b border-l border-edge" onPointerMove={move} onPointerDown={move} onPointerCancel={() => setHover(null)} onPointerLeave={() => setHover(null)}>
          <Lines lines={lines} start={start} end={end} lo={lo} hi={hi} />
          {hover !== null && at !== null && (
            <>
              <span className="pointer-events-none absolute inset-y-0 w-px bg-muted-foreground/50" style={{ left: `${hover * 100}%` }} />
              <span className={`pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-md border border-edge bg-popover px-2 py-1 text-xs shadow-md ${hover > 0.5 ? "-translate-x-full" : ""}`} style={{ left: `${hover * 100}%` }}>
                <span className="block text-muted-foreground">{formatRecent(new Date(at))}</span>
                {lines.map((s, n) => { const p = nearest(s.points); return p && <span key={n} className="block tabular-nums">{series.length > 1 && <span aria-hidden className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: s.color ?? SERIES_COLORS[n % SERIES_COLORS.length] }} />}{series.length > 1 ? `${s.name}: ` : ""}{fmt(p[1])}{s.unit ? ` ${s.unit}` : ""}</span>; })}
              </span>
            </>
          )}
        </div>
      </div>
      {series.length > 1 && (
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          {series.map((s, n) => <span key={n} className="flex min-w-0 items-center gap-1"><span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: s.color ?? SERIES_COLORS[n % SERIES_COLORS.length] }} /><span className="truncate">{s.name}</span></span>)}
        </div>
      )}
    </div>
  );
}

export const BAND_COLORS = { red: "var(--color-destructive)", yellow: "light-dark(#f2a600, #d28e05)", green: "var(--color-success)" };

const HALF_RING = "M 10 50 A 40 40 0 0 1 90 50";

// A half ring from min to max, coloured by the band the value is in (bandAt)
export function GaugeArc({ value, min, max, bands, color }: { value: number | null; min: number; max: number; bands?: Bands; color?: string | null }) {
  const f = value === null ? 0 : Math.min(1, Math.max(0, (value - min) / ((max - min) || 1)));
  const band = value === null || !bands ? null : BAND_COLORS[bandAt(bands, value)];
  return (
    <svg viewBox="0 0 100 56" className="h-full w-full" aria-hidden>
      <path d={HALF_RING} fill="none" stroke="var(--color-muted)" strokeWidth={9} strokeLinecap="round" />
      {/* The part that is filled, as a dash: it sweeps up when it appears and on to each new value */}
      <path d={HALF_RING} pathLength={1} fill="none" strokeWidth={9} strokeLinecap="round" className="gauge-in" style={{ stroke: band ?? color ?? "var(--color-primary)", strokeDasharray: `${f.toFixed(4)} 2`, opacity: f > 0 ? 1 : 0 }} />
    </svg>
  );
}
