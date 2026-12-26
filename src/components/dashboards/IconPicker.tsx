"use client";

import { useState } from "react";
import { Ellipsis } from "lucide-react";
import { cn } from "@/lib/utils";
import { ICONS } from "./icons";

export const round = "h-7 rounded-full border border-edge px-2.5 text-xs transition-colors hover:bg-accent";
export const chosenRound = "border-primary bg-primary/10 font-medium";

// The icon of a card, or of what is on a floorplan. auto: the one it has by itself; likely: offered first, the others behind "…"
export function IconPicker({ icon, auto, likely, onChange }: { icon?: string; auto: React.ReactNode; likely: string[]; onChange: (icon: string | undefined) => void }) {
  const [more, setMore] = useState(false);
  const first = [...new Set([...(icon ? [icon] : []), ...likely])].slice(0, 8);
  return (
    <div role="group" aria-label="Icon" className="flex flex-wrap items-center gap-1">
      <button type="button" aria-pressed={!icon} onClick={() => onChange(undefined)} className={cn(round, "flex h-8 items-center gap-1.5", !icon && chosenRound)}>{auto}Auto</button>
      {(more ? Object.keys(ICONS) : first).map(key => {
        const Icon = ICONS[key];
        return Icon && (
          <button key={key} type="button" onClick={() => onChange(key)} aria-label={key} title={key} aria-pressed={icon === key}
            className={cn("flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-accent", icon === key && "bg-primary text-primary-foreground hover:bg-primary")}><Icon className="h-4 w-4" /></button>
        );
      })}
      {!more && <button type="button" aria-label="All icons" title="All icons" onClick={() => setMore(true)} className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent"><Ellipsis className="h-4 w-4" /></button>}
    </div>
  );
}
