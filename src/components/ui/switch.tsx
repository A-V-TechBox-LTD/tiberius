"use client";

import * as React from "react";
import * as SwitchPrimitives from "@radix-ui/react-switch";
import { cn } from "@/lib/utils";

// On a phone it takes the iOS size (51 × 31 pt) and off colour (globals.css: .ui-switch)

const Switch = React.forwardRef<
  React.ElementRef<typeof SwitchPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitives.Root>
>(({ className, ...props }, ref) => (
  <SwitchPrimitives.Root
    className={cn(
      "ui-switch peer inline-flex h-5 w-9 max-md:h-[1.9375rem] max-md:w-[3.1875rem] shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary data-[state=unchecked]:bg-muted-foreground/45",
      className
    )}
    {...props}
    ref={ref}
  >
    <SwitchPrimitives.Thumb
      className={cn(
        "pointer-events-none block h-4 w-4 max-md:h-[1.6875rem] max-md:w-[1.6875rem] rounded-full bg-white shadow-sm max-md:shadow-[0_0.1875rem_0.5rem_oklch(0_0_0/0.15),0_0.0625rem_0.0625rem_oklch(0_0_0/0.16)] ring-0 transition-transform max-md:duration-300 data-[state=checked]:translate-x-4 max-md:data-[state=checked]:translate-x-5 data-[state=unchecked]:translate-x-0"
      )}
    />
  </SwitchPrimitives.Root>
));
Switch.displayName = SwitchPrimitives.Root.displayName;

export { Switch };
