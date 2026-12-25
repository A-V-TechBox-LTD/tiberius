"use client";

import { useLinkStatus } from "next/link";
import { ChevronRight } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";

// The chevron of a row that opens a page. While that page loads the row stays pressed and the chevron turns into a
// spinner, so the tap answers at once. Both fade in after a short delay: a page that arrives quickly never flashes them.
export function LinkChevron() {
  const { pending } = useLinkStatus();
  if (!pending) return <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground/50" />;
  return (
    <>
      <span aria-hidden className="pointer-events-none absolute inset-0 -z-10 animate-fade-in bg-accent [animation-delay:80ms]" />
      <span role="status" aria-label="Loading" className="flex shrink-0"><Spinner className="h-5 w-5 text-muted-foreground" /></span>
    </>
  );
}
