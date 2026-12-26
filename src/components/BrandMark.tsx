import { cn } from "@/lib/utils";
import { LOGO } from "@/lib/webapp-shared";

// The Tiberius logo, always beside the name (so it has no text of its own)
export function BrandMark({ className }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={LOGO} alt="" className={cn("h-9 w-9 shrink-0", className)} />;
}

export function initials(str: string) {
  const parts = str.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  return str.slice(0, 2).toUpperCase();
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/12 text-[0.6875rem] font-semibold text-brand", className)}>
      {initials(name)}
    </span>
  );
}
