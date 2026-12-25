"use client";

import { useEffect, useState } from "react";
import { useDateTime } from "@/components/DateTimeProvider";
import { cn } from "@/lib/utils";

interface MapInfo { at: number; moving: boolean; room: string | null; rooms: { id: number; name: string; color: string }[] }

// A vacuum's map with its rooms. Read again while the page is visible: every 30 s while the vacuum moves, every
// 5 minutes otherwise (Tiberius keeps the map, so a read that comes early gets the same one).
// src: the map's address (the device's page, or a dashboard's kiosk API) with ?device=
export function VacuumMap({ src, name, className }: { src: string; name: string; className?: string }) {
  const { formatRecent } = useDateTime();
  const [info, setInfo] = useState<MapInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let moving = false;
    const read = async () => {
      if (timer) clearTimeout(timer);
      timer = null;
      if (document.hidden) return;
      try {
        const res = await fetch(`${src}&info=1`, { cache: "no-store" });
        const j = await res.json() as MapInfo & { error?: string };
        if (gone) return;
        if (!res.ok) setError(j.error ?? "The map couldn't be read");
        else { setInfo(j); setError(null); moving = j.moving; }
      } catch { if (!gone) setError("The map couldn't be read"); }
      if (!gone) timer = setTimeout(read, moving ? 30_000 : 300_000);
    };
    read();
    const onVisible = () => { if (!document.hidden && !timer) read(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { gone = true; if (timer) clearTimeout(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [src]);

  return (
    <div className={cn("flex min-h-0 flex-col gap-2", className)}>
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden">
        {info ? (
          // eslint-disable-next-line @next/next/no-img-element -- an SVG drawn by Tiberius, sized by its card
          <img src={`${src}&v=${info.at}`} alt={`${name}: map`} className="max-h-full max-w-full object-contain" />
        ) : (
          <span className="flex aspect-[4/3] w-full items-center justify-center rounded-lg bg-muted/40 p-4 text-center text-sm text-muted-foreground">
            {error ?? "Reading the map…"}
          </span>
        )}
      </div>
      {info && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {info.rooms.map(r => (
            <span key={r.id} className={cn("inline-flex items-center gap-1.5", r.name === info.room && "font-semibold text-foreground")}>
              <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: r.color }} />
              {r.name}
            </span>
          ))}
          <span className="ml-auto">{info.room ? `In ${info.room} · ` : ""}{formatRecent(new Date(info.at))}</span>
        </div>
      )}
    </div>
  );
}
