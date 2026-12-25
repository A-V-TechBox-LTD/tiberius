"use client";

import { useState } from "react";
import { Range } from "@/components/ui/range";
import { shownValue } from "@/lib/integrations/state";
import type { DeviceControl } from "@/lib/integrations/types";

type NumberDef = Extract<DeviceControl, { type: "number" }>;

// A slider (position, brightness, a temperature to keep…): moves freely, sent once when released
export function NumberControl({ control: c, disabled, onCommit }: { control: NumberDef; disabled?: boolean; onCommit: (value: number) => void }) {
  const [dragging, setDragging] = useState<number | null>(null);
  const value = dragging ?? c.value ?? c.min;
  const commit = () => {
    if (dragging === null) return;
    const v = dragging;
    setDragging(null);
    if (v !== c.value) onCommit(v);
  };
  return (
    <div className="flex min-w-0 flex-col">
      <span className="flex items-baseline justify-between gap-2">
        <span className="wrap-break-word text-xs text-muted-foreground">{c.label}</span>
        <span className="shrink-0 text-sm font-semibold tabular-nums">{shownValue(c, dragging ?? c.value)}</span>
      </span>
      <Range
        aria-label={c.label}
        min={c.min}
        max={c.max}
        step={c.step}
        value={value}
        disabled={disabled}
        onChange={e => setDragging(Number(e.target.value))}
        onPointerUp={commit}
        onPointerCancel={() => setDragging(null)}   // the browser took the touch to scroll: nothing is sent
        onKeyUp={commit}
        onBlur={commit}
        className="mt-2 w-full"
      />
    </div>
  );
}
