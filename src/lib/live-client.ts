"use client";

import { useEffect, useRef } from "react";
import type { OwnTheme } from "@/lib/design-themes";
import type { PeopleNow } from "@/lib/dashboards/people";
import type { Device, IntegrationSummary } from "@/lib/integrations/types";

// Device changes and graph values from the browser's live stream (held by one tab, see UpdateOverlay, and passed to the
// others), for the pages that show devices. Sent only to a browser that is signed in.
export interface LiveDevices { integration: IntegrationSummary; devices: Device[]; error?: string; searching?: boolean }
export interface LiveSamples { rows: { key: string; at: number; value: number }[] }
// The user's theme, and the page it was changed on
export interface LiveTheme extends OwnTheme { from: string | null }
// connected: the stream (re)opened; a page reads its devices again for what it may have missed meanwhile
type Events = { people: PeopleNow; devices: LiveDevices; samples: LiveSamples; theme: LiveTheme; floorplan: { from: string | null }; connected: null };

export const LIVE_EVENT = "tiberius-live";

export function dispatchLive(type: keyof Events, data: unknown) {
  window.dispatchEvent(new CustomEvent(LIVE_EVENT, { detail: { type, data } }));
}

export function useLive<K extends keyof Events>(type: K, fn: (data: Events[K]) => void) {
  const ref = useRef(fn);
  useEffect(() => { ref.current = fn; });
  useEffect(() => {
    const on = (e: Event) => {
      const { type: t, data } = (e as CustomEvent<{ type: keyof Events; data: unknown }>).detail;
      if (t === type) ref.current(data as Events[K]);
    };
    window.addEventListener(LIVE_EVENT, on);
    return () => window.removeEventListener(LIVE_EVENT, on);
  }, [type]);
}

// Changed devices put into a page's list (by id); ones the page doesn't have yet are added at its end
export function mergeDevices(list: Device[], changed: Device[]) {
  const fresh = new Map(changed.map(d => [d.id, d]));
  const had = new Set(list.map(d => d.id));
  return changed.length ? [...list.map(d => fresh.get(d.id) ?? d), ...changed.filter(d => !had.has(d.id))] : list;
}

// Each minute's graph values added to the graphs showing them (keyed "entity@hours"); points older than a graph's
// hours drop off
export function appendSamples(all: Record<string, [number, number][]>, rows: LiveSamples["rows"]) {
  const next = { ...all };
  for (const [k, list] of Object.entries(all)) {
    const at = k.lastIndexOf("@");
    const row = rows.find(r => r.key === k.slice(0, at));
    if (!row) continue;
    const since = row.at - Number(k.slice(at + 1)) * 3600_000;
    next[k] = [...list.filter(([t]) => t >= since), [row.at, row.value]];
  }
  return next;
}
