"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, X } from "lucide-react";
import { DashContext, setNumber, useDash } from "@/components/dashboards/context";
import { DashCard } from "@/components/dashboards/cards";
import { DeviceCard } from "@/components/integrations/DeviceCard";
import { NumberControl } from "@/components/integrations/NumberControl";
import { pressLook } from "@/components/integrations/press-icons";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { shownValue } from "@/lib/integrations/state";
import type { DeviceControl } from "@/lib/integrations/types";
import { inMenu } from "@/lib/dashboards/styles";
import { refKey, type Card } from "@/lib/dashboards/types";
import type { Placed } from "@/lib/floorplan/types";
import { useNarrow } from "@/lib/use-narrow";

const MOST = 8;   // controls besides its card; all of them are on the device's page

// What a device on the floorplan can be told to do: a camera's live picture, a player, else its device card with its other
// controls under it
export function PlanMenu({ item, onClose }: { item: Placed; onClose: () => void }) {
  const dash = useDash();
  const entry = item.entity && dash.devices[refKey(item.entity)];
  const [busy, setBusy] = useState<string | null>(null);
  const id = `plan-${item.id}`, narrow = useNarrow();
  // Its video plays at once: it was asked for
  const playing = useMemo(() => ({ ...dash, videos: { playing: [id], play: () => {} } }), [dash, id]);
  if (!entry || !item.entity) return null;
  const { device: d, integration } = entry, t = { integrationId: item.entity.integrationId, deviceId: item.entity.deviceId };
  const card = (type: Card["type"]): Card => ({ id, type, entity: t, x: 0, y: 0, w: 10, h: 9, alert: "never" });
  const more = d.online ? d.controls.filter(c => inMenu(d, c)).slice(0, MOST) : [];
  const buttons = more.filter(c => c.type === "button"), others = more.filter(c => c.type !== "button");

  async function press(c: DeviceControl) {
    setBusy(c.key);
    await dash.run(t, c.key, c.label);
    setBusy(null);
  }
  async function choose(c: Extract<DeviceControl, { type: "select" }>, value: string) {
    const put = (v: string) => dash.setDevice(t, x => ({ ...x, controls: x.controls.map(y => y.key === c.key ? { ...c, value: v } : y) }));
    put(value);
    if (!await dash.run(t, c.key, c.label, value, c.options.find(o => o.value === value)?.label)) put(c.value);
  }

  return (
    <div className="flex flex-col gap-3">
      {d.live && d.online ? <div className="aspect-video"><DashContext.Provider value={playing}><DashCard card={card("camera")} /></DashContext.Provider></div>
        : d.media && d.online ? <div className="h-64"><DashCard card={card("media")} /></div>
        : <DeviceCard integration={integration} device={d} onChange={next => dash.setDevice(t, () => next)}
            access={{ run: (_d, key, label, value, valueLabel) => dash.run(t, key, label, value, valueLabel), picture: () => dash.camera(t).picture, href: null }} />}
      {buttons.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(5.5rem,1fr))] gap-2">
          {buttons.map(c => {
            const { Icon, word } = pressLook(d.kind, c);
            return <Button key={c.key} variant="outline" className="min-w-0 px-2 max-md:px-2" aria-label={c.label} loading={busy === c.key} disabled={!!busy} onClick={() => press(c)}>{Icon && <Icon aria-hidden className="mr-1.5 h-4 w-4 shrink-0" />}{word}</Button>;
          })}
        </div>
      )}
      {others.map(c => c.type === "number" ? <NumberControl key={c.key} control={c} onCommit={v => setNumber(dash, t, c, v, shownValue(c, v))} />
        : c.type === "select" && (
          <div key={c.key} className="flex items-center justify-between gap-3 text-sm">
            <span className="min-w-0 wrap-break-word text-muted-foreground">{c.label}</span>
            <Select value={c.value} onValueChange={v => choose(c, v)}>
              <SelectTrigger aria-label={c.label} className="w-1/2"><SelectValue placeholder="Choose" /></SelectTrigger>
              <SelectContent>{c.options.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        ))}
      {dash.href && (
        <div className="-mb-1 flex items-center justify-between">
          <Link href={dash.href(t)} onClick={onClose} className="flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground">All controls<ChevronRight aria-hidden className="h-4 w-4" /></Link>
          {!narrow && <button type="button" aria-label="Close" onClick={onClose} className="-mr-1 rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"><X className="h-4 w-4" /></button>}
        </div>
      )}
    </div>
  );
}
