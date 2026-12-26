"use client";

import { useRef } from "react";
import { ImageUp, Palette, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useDash } from "@/components/dashboards/context";
import { IconPicker } from "@/components/dashboards/IconPicker";
import { CardIcon, likelyIcons } from "@/components/dashboards/icons";
import { resolve } from "@/lib/dashboards/entities";
import { switchOf } from "@/lib/dashboards/styles";
import { PICTURES } from "@/lib/floorplan/pictures";
import { isLamp, pressOf, type Placed } from "@/lib/floorplan/types";

// The chosen icon while editing: which icon it is, what a press does, what lights up with a light (drawn: on a home in 3D), and remove. It is moved by dragging
export function PlaceTools({ item, drawn, sending, onChange, onPicture, onRemove }: { item: Placed; drawn: boolean; sending: boolean; onChange: (p: Partial<Placed>) => void; onPicture: (f: File) => void; onRemove: () => void }) {
  const { devices } = useDash();
  const file = useRef<HTMLInputElement>(null);
  const r = resolve(item.entity, devices), press = pressOf(item, r);
  const light = typeof item.light === "number" ? "picture" : item.light ?? "glow";
  return (
    <div className="flex flex-col gap-4 text-sm">
      <div className="flex flex-col gap-1.5">
        <span className="text-muted-foreground">Icon</span>
        <IconPicker icon={item.icon} auto={item.sceneId ? <Palette className="h-4 w-4" /> : <CardIcon resolved={r} className="h-4 w-4" />} likely={item.sceneId ? ["sparkles", "moon", "sun", "tv", "music", "house"] : likelyIcons(r)} onChange={icon => onChange({ icon })} />
      </div>
      {switchOf(r) && (
        <div className="flex flex-col gap-1.5">
          <span className="text-muted-foreground">When pressed</span>
          <Segmented full value={press === "switch" ? "switch" : "menu"} onChange={v => onChange({ press: v })} options={[{ value: "switch", label: "Turn on or off" }, { value: "menu", label: "Open its menu" }]} />
        </div>
      )}
      {isLamp(r, item.icon) && (
        <div className="flex flex-col gap-1.5">
          <span className="text-muted-foreground">When it is on</span>
          <Select value={light} onValueChange={v => v === "picture" ? file.current?.click() : onChange({ light: v === "none" ? "none" : undefined })}>
            <SelectTrigger aria-label="When it is on"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="glow">{drawn ? "It lights its room" : "Light glows around it"}</SelectItem><SelectItem value="picture">Show a picture with it on</SelectItem><SelectItem value="none">Only its icon changes</SelectItem></SelectContent>
          </Select>
          {light === "picture" && <Button variant="outline" size="sm" loading={sending} onClick={() => file.current?.click()}><ImageUp className="mr-1.5 h-4 w-4" />Replace the picture</Button>}
          <input ref={file} type="file" accept={PICTURES} hidden aria-label="A picture with this light on" onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onPicture(f); }} />
        </div>
      )}
      <Button variant="outline" className="text-destructive hover:text-destructive" onClick={onRemove}><Trash2 className="mr-1.5 h-4 w-4" />Remove from the floorplan</Button>
    </div>
  );
}
