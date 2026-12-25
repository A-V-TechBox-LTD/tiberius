"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { entityKey, graphRefs, type Card, type Draft } from "@/lib/dashboards/types";
import type { Series } from "@/lib/dashboards/samples";
import { cn } from "@/lib/utils";
import { DashContext, useDash } from "./context";
import { DashCard } from "./cards";

const asCard = (d: Draft): Card => ({ alert: "never", ...d, id: "preview", x: 0, y: 0, w: 6, h: 4 });

// Cards shown small to choose from: the devices as they are now, one picture of a camera, and the values their graphs draw
export function Previews({ drafts, children }: { drafts: Draft[]; children: React.ReactNode }) {
  const dash = useDash();
  const [series, setSeries] = useState<Record<string, Series>>({});
  const graphs = drafts.flatMap(d => graphRefs(asCard(d)).map(ref => ({ ref, hours: d.hours ?? 24 })))
    .filter(g => !series[`${entityKey(g.ref)}@${g.hours}`]).slice(0, 60);   // the server takes 60 at a time; the next ones follow
  const key = graphs.map(g => `${entityKey(g.ref)}@${g.hours}`).join();
  useEffect(() => {
    if (!graphs.length) return;
    let gone = false;
    fetch("/api/management/dashboards/history", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: graphs }) })
      .then(r => r.json()).then(j => { if (!gone && j.series) setSeries(s => ({ ...s, ...j.series })); }).catch(() => {});
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key says when the graphs change
  }, [key]);
  const value = useMemo(() => ({ ...dash, series: { ...series, ...dash.series }, editing: true, still: true, href: null }), [dash, series]);
  return <DashContext.Provider value={value}>{children}</DashContext.Provider>;
}

// Drawn only while it is in or near view (a list can have thousands), and laid out on its own: fitting its texts must not lay
// out the whole page again and again
export function Preview({ draft, label, chosen, onPick, className }: { draft: Draft; label: string; chosen?: boolean; onPick: () => void; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!box.current) return;
    const o = new IntersectionObserver(e => { setSeen(e[e.length - 1].isIntersecting); }, { scrollMargin: "50%" } as IntersectionObserverInit);
    o.observe(box.current);
    return () => o.disconnect();
  }, []);
  return (
    <div ref={box} className={cn("relative rounded-xl [contain:size_layout_style] transition-shadow focus-within:ring-2 focus-within:ring-primary hover:ring-2 hover:ring-primary", chosen ? "ring-2 ring-primary" : "max-md:ring-1 max-md:ring-border", className)}>
      <div inert className={cn("h-full", !seen && "rounded-xl border border-edge")}>{seen && <DashCard card={asCard(draft)} />}</div>
      <button type="button" aria-label={label} aria-pressed={chosen} onClick={onPick} className="absolute inset-0 cursor-pointer rounded-xl outline-none" />
    </div>
  );
}
