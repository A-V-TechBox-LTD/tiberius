"use client";

import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { MAX_VIDEOS, type Card } from "@/lib/dashboards/types";

// Over https a page's requests share one connection; over plain http a browser opens only 6 to a site, and every video
// keeps one for itself
const shared = () => /^h[23]/.test((performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.nextHopProtocol ?? "");

export interface Videos { playing: string[]; play: (id: string) => void }

// Which of the page's cameras play video (the others show pictures): the ones pressed last, else the first ones
export function useVideos(cards: Card[], most = MAX_VIDEOS): Videos {
  const all = useSyncExternalStore(() => () => {}, shared, () => false);
  const [pressed, setPressed] = useState<string[]>([]);
  const cameras = cards.filter(c => c.type === "camera").map(c => c.id);
  const playing = all ? cameras : [...pressed.filter(id => cameras.includes(id)), ...cameras.filter(id => !pressed.includes(id))].slice(0, most);
  const play = useCallback((id: string) => setPressed(p => [id, ...p.filter(x => x !== id)].slice(0, most)), [most]);
  const key = playing.join();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- key says when they change
  return useMemo(() => ({ playing, play }), [key, play]);
}
