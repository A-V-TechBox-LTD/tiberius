"use client";

import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { type VariantProps } from "class-variance-authority";
import { buttonVariants } from "./button-variants";
import { Spinner } from "./spinner";
import { cn } from "@/lib/utils";

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  /** Busy state: the label fades into a centred spinner. The button keeps its colour and size and ignores clicks and
   *  form submits. Nothing changes for the first 0.1 s (an instant save shows no flicker at all), and once shown the
   *  spinner stays 0.3 s before fading back, so it never blinks. */
  loading?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, loading, children, onClick, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    if (loading === undefined || asChild) {
      return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} onClick={onClick} {...props}>{children}</Comp>;
    }
    return (
      <button
        ref={ref}
        className={cn(buttonVariants({ variant, size, className }), "relative", loading && "cursor-progress")}
        aria-busy={loading || undefined}
        onClick={e => { if (loading) e.preventDefault(); else onClick?.(e); }}
        {...props}
      >
        <span className={cn("inline-flex min-w-0 max-w-full items-center justify-center gap-[inherit] transition-opacity", loading ? "opacity-0 delay-100 duration-150" : "opacity-100 delay-300 duration-200")}>
          {children}
        </span>
        <span aria-hidden className={cn("absolute inset-0 flex items-center justify-center transition-opacity", loading ? "opacity-100 delay-100 duration-150" : "opacity-0 delay-300 duration-200")}>
          <Spinner />
        </span>
      </button>
    );
  }
);
Button.displayName = "Button";

export { Button };
