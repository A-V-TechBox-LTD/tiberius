"use client";

import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import { Lock } from "lucide-react";

export function EnvBadge({ name }: { name: string }) {
  return (
    <DropdownMenuPrimitive.Root modal={false}>
      <DropdownMenuPrimitive.Trigger
        aria-label="Why is this setting locked?"
        className="inline-flex items-center justify-center h-6 w-6 rounded-md text-warning hover:bg-warning/12 transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40"
      >
        <Lock className="h-3.5 w-3.5" />
      </DropdownMenuPrimitive.Trigger>
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content
          align="start"
          sideOffset={6}
          collisionPadding={16}
          className="z-50 max-w-[calc(100vw-2rem)] rounded-lg border bg-popover text-popover-foreground shadow-lg px-3 py-2 text-xs data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out"
        >
          <p className="text-muted-foreground">Locked by Docker variable</p>
          <p className="font-mono font-medium mt-0.5 break-all">{name}</p>
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}
