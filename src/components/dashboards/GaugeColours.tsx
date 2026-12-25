"use client";

import { useRef, useState } from "react";
import { bandAt, COLORS, startBands, type Bands, type Card } from "@/lib/dashboards/types";
import { cn } from "@/lib/utils";
import { BAND_COLORS } from "./charts";

const ORDER = { low: ["red", "yellow", "green"], high: ["green", "yellow", "red"] } as const;
const typed = (v: string) => v.trim() === "" || !Number.isFinite(Number(v)) ? undefined : Number(v);

// A gauge's colours: what is bad (low, high or nothing), each drawn as the gauge will be coloured; then where red and
// yellow start, dragged on the gauge's own range or typed, and said in words
export function GaugeColours({ card, set }: { card: Card; set: (p: Partial<Card>) => void }) {
  const min = card.min ?? 0, max = card.max ?? 100, bands = card.bands;
  const mode = !bands ? "one" : bands.low ? "low" : "high";
  const one = card.color && card.color !== "state" ? COLORS[card.color] : COLORS.primary;
  const choices = [
    { key: "low", title: "Low is bad", hint: "Battery", bar: [[BAND_COLORS.red, 1], [BAND_COLORS.yellow, 1], [BAND_COLORS.green, 2]] },
    { key: "high", title: "High is bad", hint: "Power, heat", bar: [[BAND_COLORS.green, 2], [BAND_COLORS.yellow, 1], [BAND_COLORS.red, 1]] },
    { key: "one", title: "One colour", hint: "No warning", bar: [[one, 1]] },
  ] as const;
  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label="Colours" className="grid grid-cols-3 gap-2">
        {choices.map(c => (
          <button key={c.key} type="button" aria-pressed={mode === c.key} onClick={() => { if (mode !== c.key) set({ bands: c.key === "one" ? undefined : startBands(c.key === "low", min, max) }); }}
            className={cn("flex min-w-0 flex-col rounded-xl border p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 sm:p-3",
              mode === c.key ? "border-primary bg-primary/15 ring-1 ring-primary" : "border-border hover:bg-accent")}>
            <span aria-hidden className="flex w-full gap-0.5">{c.bar.map(([color, size]) => <span key={color} className="h-2 rounded-full" style={{ background: color, flex: size }} />)}</span>
            <span className="mt-2 text-sm font-semibold leading-tight">{c.title}</span>
            <span className="text-xs text-muted-foreground">{c.hint}</span>
          </button>
        ))}
      </div>
      {bands && <Limits bands={bands} min={min} max={max} set={b => set({ bands: b })} />}
      <div className="flex justify-between gap-2 text-xs text-muted-foreground">
        <label className="flex items-center gap-1.5">From<NumberBox label="Lowest value" value={min} onChange={v => set({ min: v })} /></label>
        <label className="flex items-center gap-1.5">to<NumberBox label="Highest value" value={max} onChange={v => set({ max: v })} /></label>
      </div>
      {bands && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
          {ORDER[bands.low ? "low" : "high"].map(b => (
            <label key={b} className="flex items-center gap-1.5 whitespace-nowrap">
              <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: BAND_COLORS[b] }} />
              {b === "green" ? `Green ${bands.low ? "above" : "below"}` : <>
                {`${b === "red" ? "Red" : "Yellow"} ${bands.low ? "below" : "from"}`}
                <NumberBox label={`${b === "red" ? "Red" : "Yellow"} ${bands.low ? "below" : "from"}`} value={bands[b]} onChange={v => set({ bands: { ...bands, [b]: v } })}
                  // Typed past the other one: that one comes along, once the number is whole
                  onDone={() => { const other = b === "red" ? "yellow" : "red"; if (bands.low ? bands.red > bands.yellow : bands.red < bands.yellow) set({ bands: { ...bands, [other]: bands[b] } }); }} />
              </>}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

// The range in its colours, with a handle where red and where yellow start; neither goes past the other
function Limits({ bands, min, max, set }: { bands: Bands; min: number; max: number; set: (b: Bands) => void }) {
  const track = useRef<HTMLDivElement>(null);
  const range = max - min;
  if (range <= 0) return null;
  const at = (v: number) => Math.min(1, Math.max(0, (v - min) / range));
  const step = 10 ** Math.floor(Math.log10(range / 50));   // whole percents, tens of watts
  const move = (b: "red" | "yellow", v: number) => {
    const other = Math.min(max, Math.max(min, bands[b === "red" ? "yellow" : "red"])), first = (b === "red") === !!bands.low;
    const next = Number(Math.min(first ? other : max, Math.max(first ? min : other, Math.round(v / step) * step)).toPrecision(12));
    if (next !== bands[b]) set({ ...bands, [b]: next });
  };
  const stops = [min, ...[bands.yellow, bands.red].filter(v => v > min && v < max).sort((a, b) => a - b), max];
  // Both at one place: on top is the one that can still go the longer way
  const top = (at(bands.red) > 0.5) === !!bands.low ? "red" : "yellow";
  return (
    <div ref={track} className="relative mx-3 mt-1 flex h-6 items-center gap-0.5">
      {stops.slice(1).map((to, n) => to > stops[n] && <span key={n} aria-hidden className="h-2 rounded-full" style={{ flex: to - stops[n], background: BAND_COLORS[bandAt(bands, (stops[n] + to) / 2)] }} />)}
      {(["red", "yellow"] as const).map(b => (
        <span key={b} role="slider" tabIndex={0} aria-label={`${b === "red" ? "Red" : "Yellow"} ${bands.low ? "below" : "from"}`} aria-valuemin={min} aria-valuemax={max} aria-valuenow={bands[b]}
          onPointerDown={e => { e.preventDefault(); e.currentTarget.focus(); e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerMove={e => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId) || !track.current) return;
            const box = track.current.getBoundingClientRect();
            move(b, min + (e.clientX - box.left) / box.width * range);
          }}
          onKeyDown={e => {
            const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[e.key];
            if (d) { e.preventDefault(); move(b, bands[b] + d * step); }
          }}
          className={cn("absolute h-6 w-6 -translate-x-1/2 cursor-ew-resize touch-none rounded-full border-4 bg-white shadow after:absolute after:-inset-2 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60", b === top && "z-10")}
          style={{ left: `${at(bands[b]) * 100}%`, borderColor: BAND_COLORS[b] }} />
      ))}
    </div>
  );
}

// A small number to type; it follows the value while it isn't being typed in
function NumberBox({ label, value, onChange, onDone }: { label: string; value: number; onChange: (v: number) => void; onDone?: () => void }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input aria-label={label} inputMode="decimal" autoComplete="off" value={text ?? String(value)} style={{ width: `${Math.max(2, (text ?? String(value)).length) + 0.5}ch` }}
      onFocus={e => { setText(String(value)); e.currentTarget.select(); }}
      onChange={e => { setText(e.target.value); const v = typed(e.target.value); if (v !== undefined) onChange(v); }}
      onBlur={() => { setText(null); onDone?.(); }} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
      className="box-content rounded-lg bg-muted px-2 py-0.5 text-center text-sm font-semibold tabular-nums text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 max-md:py-1.5 max-md:text-base" />
  );
}
