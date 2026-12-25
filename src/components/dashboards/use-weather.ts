"use client";

import { useEffect, useState } from "react";
import type { Dash } from "./context";

const EVERY_MS = 5 * 60_000, AGAIN_MS = 15_000;

// The forecast as Tiberius has it, asked for again every 5 minutes; when that fails the last one stays, and it is asked
// for again soon
export function useWeather(url: string, on: boolean): Dash["weather"] {
  const [weather, setWeather] = useState<Dash["weather"]>(undefined);
  useEffect(() => {
    if (!on) return;
    let gone = false, timer: ReturnType<typeof setTimeout> | undefined;
    const get = async () => {
      const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20_000) }).catch(() => null);
      const j = await res?.json().catch(() => null);
      if (gone) return;
      const ok = !!res?.ok && !!j;
      setWeather(was => ok ? { data: j.weather ?? null } : was?.data ? was : { data: null, error: j?.error ?? "The forecast isn't available now" });
      timer = setTimeout(get, ok ? EVERY_MS : AGAIN_MS);
    };
    get();
    return () => { gone = true; clearTimeout(timer); };
  }, [url, on]);
  return weather;
}
