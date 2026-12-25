"use client";

import { useEffect, useRef, useState } from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import version from "../../version.json";

// Webapp name (full width) with the tagline below. The version is a hint: hover or focus the name on desktop, tap it on
// a phone (it closes by itself after a few seconds). This is the only place the version appears. When the name is cut
// off, the hint shows it in full too.
export function WebappBrandText({ name, title }: { name: string; title?: string | null }) {
  const [open, setOpen] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const nameRef = useRef<HTMLSpanElement>(null);
  const show = (next: boolean) => {
    if (next && nameRef.current) setTruncated(nameRef.current.scrollWidth > nameRef.current.clientWidth);
    setOpen(next);
  };

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => setOpen(false), 3000);
    return () => clearTimeout(t);
  }, [open]);

  return (
    <TooltipPrimitive.Provider delayDuration={300}>
      <TooltipPrimitive.Root open={open} onOpenChange={show}>
        <TooltipPrimitive.Trigger asChild>
          <span
            tabIndex={0}
            // Radix closes a tooltip when its trigger is clicked; on a tap we want the opposite
            onClick={e => { e.preventDefault(); show(true); }}
            className="flex min-w-0 cursor-default flex-col justify-center rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40"
          >
            <span ref={nameRef} className="truncate text-base font-bold leading-tight tracking-tight text-foreground">{name}</span>
            {title && <span className="truncate text-xs leading-tight text-muted-foreground">{title}</span>}
          </span>
        </TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            side="bottom"
            align="start"
            sideOffset={6}
            collisionPadding={16}
            className="z-[70] max-w-[min(20rem,calc(100vw-2rem))] rounded-md border bg-popover px-2 py-1 text-xs text-muted-foreground shadow-md data-[state=delayed-open]:animate-pop-in data-[state=instant-open]:animate-pop-in data-[state=closed]:animate-pop-out"
          >
            {truncated && <span className="block font-semibold text-foreground">{name}</span>}
            <span data-version className="block font-mono font-semibold">Version {version.version}</span>
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}
