"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { iconUrl } from "@/lib/webapp-shared";

// Webapp icon on a soft brand tile; falls back to the name's initial if the icon can't load.
export function BrandMark({ icon, name, primaryColor, className }: { icon: string; name: string; primaryColor: string; className?: string }) {
  const url = iconUrl(icon, encodeURIComponent(primaryColor));
  const [failed, setFailed] = useState<string | null>(null);   // the address that failed: another icon is tried again
  const img = useRef<HTMLImageElement>(null);
  // A server-rendered <img> can fail before React attaches onError, so also check once mounted
  useEffect(() => {
    const el = img.current;
    if (el && el.complete && el.naturalWidth === 0) setFailed(url);
  }, [url]);
  return (
    <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/12", className)}>
      {failed === url ? (
        <span className="text-sm font-semibold text-brand">{name.slice(0, 1).toUpperCase()}</span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img ref={img} src={url} alt="" className="h-[70%] w-[70%]" onError={() => setFailed(url)} />
      )}
    </div>
  );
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
