"use client";

import { useEffect, useState } from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { APP_NAME } from "@/lib/webapp-shared";
import version from "../../version.json";

// Webapp name (full width) with the tagline below. The version is a hint: hover or focus the name on desktop, tap it on
// a phone (it closes by itself after a few seconds). This is the only place the version appears.
export function WebappBrandText({ title }: { title?: string }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => setOpen(false), 3000);
    return () => clearTimeout(t);
  }, [open]);

  return (
    <TooltipPrimitive.Provider delayDuration={300}>
      <TooltipPrimitive.Root open={open} onOpenChange={setOpen}>
        <TooltipPrimitive.Trigger asChild>
          <span
            tabIndex={0}
            // Radix closes a tooltip when its trigger is clicked; on a tap we want the opposite
            onClick={e => { e.preventDefault(); setOpen(true); }}
            className="flex min-w-0 cursor-default flex-col justify-center rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40"
          >
            <span className="text-base font-bold leading-tight tracking-tight text-foreground">{APP_NAME}</span>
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
            <span data-version className="block font-mono font-semibold">Version {version.version}</span>
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}
