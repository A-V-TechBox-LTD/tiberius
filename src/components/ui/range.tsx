import * as React from "react";
import { cn } from "@/lib/utils";

// Every slider for a device: a track thick enough to see and a knob large enough for a finger (globals.css, .ui-range). Sliding
// across moves it, sliding up or down still scrolls the page. Its size follows the text around it, or --range on its class
export function Range({ className, style, value, min = 0, max = 100, ...props }: Omit<React.ComponentProps<"input">, "type" | "value" | "min" | "max"> & { value: number; min?: number; max?: number }) {
  const at = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;
  return <input type="range" value={value} min={min} max={max} className={cn("ui-range", className)} style={{ ...style, "--at": at } as React.CSSProperties} {...props} />;
}
