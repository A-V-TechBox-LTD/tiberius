"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

const Dialog = DialogPrimitive.Root;
const DialogTrigger = DialogPrimitive.Trigger;
const DialogPortal = DialogPrimitive.Portal;
const DialogClose = DialogPrimitive.Close;

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn("fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out", className)}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

// On a phone the dialog is a bottom sheet (globals.css): it sits above the keyboard, and dragging its top edge down
// dismisses it. Desktop keeps the centred dialog.
function useSheetGestures(contentRef: React.RefObject<HTMLDivElement | null>, closeRef: React.RefObject<HTMLButtonElement | null>) {
  // Keep the sheet above the on-screen keyboard (iOS overlays it on the layout viewport)
  React.useEffect(() => {
    const vv = window.visualViewport;
    const el = contentRef.current;
    if (!vv || !el) return;
    const update = () => el.style.setProperty("--keyboard", `${Math.max(0, window.innerHeight - vv.height - vv.offsetTop)}px`);
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => { vv.removeEventListener("resize", update); vv.removeEventListener("scroll", update); };
  }, [contentRef]);

  const settle = (el: HTMLElement) => {
    el.style.transition = "translate 0.3s cubic-bezier(0.32, 0.72, 0, 1)";
    el.style.translate = "";
  };
  const drag = React.useRef<{ y: number; t: number; dy: number } | null>(null);
  return {
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { y: e.clientY, t: performance.now(), dy: 0 };
      if (contentRef.current) contentRef.current.style.transition = "none";
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      const d = drag.current, el = contentRef.current;
      if (!d || !el) return;
      d.dy = e.clientY - d.y;
      // Dragging up only stretches a little, as a native sheet resists
      el.style.translate = `0 ${d.dy > 0 ? d.dy : d.dy / 6}px`;
    },
    onPointerUp: () => {
      const d = drag.current, el = contentRef.current;
      drag.current = null;
      if (!d || !el) return;
      const velocity = d.dy / Math.max(1, performance.now() - d.t);
      settle(el);
      if (d.dy > el.offsetHeight * 0.3 || velocity > 0.6) {
        el.style.translate = "0 105%";
        setTimeout(() => {
          closeRef.current?.click();
          // A dialog that is busy doesn't close: it comes back into view
          setTimeout(() => { if (el.isConnected && el.dataset.state === "open") settle(el); }, 100);
        }, 200);
      }
    },
    // The system took the finger over (a call, a gesture of its own)
    onPointerCancel: () => {
      drag.current = null;
      if (contentRef.current) settle(contentRef.current);
    },
  };
}

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>
>(({ className, children, onEscapeKeyDown, onOpenAutoFocus, ...props }, ref) => {
  const contentRef = React.useRef<HTMLDivElement | null>(null);
  const closeRef = React.useRef<HTMLButtonElement | null>(null);
  const sheet = useSheetGestures(contentRef, closeRef);
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Content
        ref={node => {
          contentRef.current = node;
          if (typeof ref === "function") ref(node); else if (ref) ref.current = node;
        }}
        // Touch screens: a sheet opens without popping up the keyboard, as on iOS; focus goes to the sheet itself
        onOpenAutoFocus={e => {
          onOpenAutoFocus?.(e);
          if (!e.defaultPrevented && matchMedia("(pointer: coarse)").matches) { e.preventDefault(); contentRef.current?.focus(); }
        }}
        // An open part of the dialog marked data-dismiss-first (e.g. GroupPicker's list) takes Esc before the dialog
        onEscapeKeyDown={e => {
          if (e.target instanceof Element && e.target.closest("[data-dismiss-first]")) e.preventDefault();
          onEscapeKeyDown?.(e);
        }}
        className={cn(
          "ui-dialog fixed left-[50%] top-[50%] z-50 outline-none grid grid-cols-1 w-[calc(100%-2rem)] max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto translate-x-[-50%] translate-y-[-50%] gap-4 rounded-xl border border-edge bg-popover text-popover-foreground p-5 sm:p-6 shadow-xl data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out",
          className
        )}
        {...props}
      >
        <div aria-hidden className="sheet-drag md:hidden" {...sheet}><div className="sheet-grabber" /></div>
        {children}
        <DialogClose ref={closeRef} className="sheet-close absolute right-4 top-4 rounded-md p-1 text-muted-foreground opacity-80 hover:bg-accent hover:text-foreground transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:pointer-events-none">
          <X className="h-4 w-4" />
          <span className="sr-only">Close</span>
        </DialogClose>
      </DialogPrimitive.Content>
    </DialogPortal>
  );
});
DialogContent.displayName = DialogPrimitive.Content.displayName;

const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-col gap-1 pr-6 text-left", className)} {...props} />
);
DialogHeader.displayName = "DialogHeader";

const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)} {...props} />
);
DialogFooter.displayName = "DialogFooter";

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title ref={ref} className={cn("text-base font-semibold leading-tight tracking-tight", className)} {...props} />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description ref={ref} className={cn("text-sm text-muted-foreground", className)} {...props} />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export { Dialog, DialogPortal, DialogOverlay, DialogTrigger, DialogClose, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription };
