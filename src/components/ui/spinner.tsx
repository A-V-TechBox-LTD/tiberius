import { cn } from "@/lib/utils";

// The one loading indicator: a faint ring with a rounded arc, turning smoothly (0.75 s; 1.6 s with reduced motion,
// never stopped or sped up by the reduced-motion rule in globals.css). Inherits the text colour; size via className.
export function Spinner({ className }: { className?: string }) {
  return (
    <svg data-spinner viewBox="0 0 24 24" fill="none" aria-hidden className={cn("spinner h-4 w-4 shrink-0", className)}>
      <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="2.5" opacity="0.22" />
      <path d="M21.5 12a9.5 9.5 0 0 0-9.5-9.5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}
