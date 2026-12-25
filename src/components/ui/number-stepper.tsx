"use client";

import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

// A whole number: one less, one more, or typed. Only values within min and max are passed on.
export function NumberStepper({ label, value, min, max, onChange, className }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; className?: string }) {
  const [text, setText] = useState<string | null>(null);   // what is being typed; null = shows the value
  const button = "flex h-full w-7 items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40";
  return (
    <div className={cn("inline-flex h-8 items-center overflow-hidden rounded-lg border border-edge bg-background focus-within:ring-[3px] focus-within:ring-ring/40", className)}>
      <button type="button" className={button} disabled={value <= min} onClick={() => onChange(value - 1)} aria-label={`${label}: less`}><Minus className="h-3.5 w-3.5" /></button>
      <input
        inputMode="numeric" aria-label={label} value={text ?? value} className="h-full w-[3ch] bg-transparent text-center text-sm tabular-nums outline-none"
        onFocus={e => e.target.select()} onBlur={() => setText(null)}
        onChange={e => {
          const t = e.target.value.replace(/\D/g, "");
          setText(t);
          const n = Number(t);
          if (t && n >= min && n <= max) onChange(n);
        }}
      />
      <button type="button" className={button} disabled={value >= max} onClick={() => onChange(value + 1)} aria-label={`${label}: more`}><Plus className="h-3.5 w-3.5" /></button>
    </div>
  );
}
