"use client";

import { useState } from "react";
import { LayoutGrid } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { CATEGORIES, kindIcon } from "@/components/integrations/DeviceCard";
import { PROVIDER_ICONS } from "@/lib/integrations/icons";
import { areaIcon, type Area } from "@/lib/location/area-types";
import { parseNumber, type EntityOption } from "@/lib/dashboards/entities";
import { cn } from "@/lib/utils";
import { ICONS } from "./icons";
import type { Row } from "@/lib/dashboards/find";

// How the lists of devices for a card are arranged: chosen where they are shown, kept on this device
export const GROUPINGS = { none: "All, A to Z", type: "Type", area: "Area", integration: "Integration", entity: "Entity" } as const;
export type GroupBy = keyof typeof GROUPINGS;
const KEY = "dashboard-group-by";

export function useGroupBy(): [GroupBy, (g: GroupBy) => void] {
  // The list opens on a press, never on the server: storage can be read at once
  const [by, setBy] = useState<GroupBy>(() => { try { const kept = localStorage.getItem(KEY); return kept && kept in GROUPINGS ? kept as GroupBy : "type"; } catch { return "type"; } });
  return [by, g => { setBy(g); try { localStorage.setItem(KEY, g); } catch {} }];
}

export function GroupBySelect({ value, onChange, className }: { value: GroupBy; onChange: (g: GroupBy) => void; className?: string }) {
  return (
    <Select value={value} onValueChange={v => onChange(v as GroupBy)}>
      <SelectTrigger aria-label="Group by" className={cn("w-auto shrink-0 gap-2", className)}><span className="text-muted-foreground">Group by <span className="font-medium text-foreground">{GROUPINGS[value]}</span></span></SelectTrigger>
      <SelectContent>{Object.entries(GROUPINGS).map(([key, name]) => <SelectItem key={key} value={key}>{name}</SelectItem>)}</SelectContent>
    </Select>
  );
}

// What an entity is, whatever its device: a control by how it is used, a value by what it measures
const ENTITY_TYPES: { name: string; icon: string; test: (o: EntityOption, unit: string, words: string) => boolean }[] = [
  { name: "On and off", icon: "power", test: o => o.kind === "switch" },
  { name: "Sliders", icon: "gauge", test: o => o.kind === "number" },
  { name: "Buttons", icon: "activity", test: o => o.kind === "button" },
  { name: "Options", icon: "palette", test: o => o.kind === "select" },
  { name: "Temperature", icon: "thermometer", test: (_, unit) => /^(°|℃|℉)/.test(unit) },
  { name: "Humidity", icon: "droplets", test: (_, unit, w) => unit.startsWith("%") && /humid|moist/.test(w) },
  { name: "Battery", icon: "battery", test: (_, __, w) => /battery/.test(w) },
  { name: "Power and energy", icon: "zap", test: (_, unit) => /^(m?W|k[Ww]|[kM]?[Ww]h|m?V|m?A|VA|kVA|var|Hz)$/.test(unit) },
  { name: "Signal", icon: "wifi", test: (_, unit, w) => /^dBm?$/.test(unit) || /signal|rssi/.test(w) },
  { name: "Other numbers", icon: "gauge", test: o => o.numeric },
  { name: "States", icon: "radar", test: () => true },
];

function entityType(x: Row, o: EntityOption) {
  const r = o.kind === "reading" ? x.entry.device.readings.find(r => r.key === o.ref.reading) : undefined;
  const unit = r ? parseNumber(r.value).unit : "";
  return ENTITY_TYPES.find(t => t.test(o, unit, `${r?.key ?? ""} ${o.label}`.toLowerCase()))!;
}

export function groupRows(rows: Row[], areas: Area[], by: GroupBy): { key: string; name: string; Icon: React.ElementType; rows: Row[] }[] {
  const named = <T,>(list: T[], make: (t: T) => { key: string; name: string; Icon: React.ElementType; rows: Row[] }) => list.map(make).filter(g => g.rows.length);
  if (by === "type") return named(CATEGORIES, c => ({ key: c.title, name: c.title, Icon: kindIcon(c.kinds[0]), rows: rows.filter(x => c.kinds.includes(x.entry.device.kind)) }));
  if (by === "area") {
    const placed = new Set(areas.flatMap(a => a.devices));
    return [...named(areas, a => ({ key: `a${a.id}`, name: a.name, Icon: areaIcon(a.icon), rows: rows.filter(x => a.devices.includes(x.key)) })),
      ...named([0], () => ({ key: "none", name: "No area", Icon: areaIcon(""), rows: rows.filter(x => !placed.has(x.key)) }))];
  }
  if (by === "integration") return named([...new Map(rows.map(x => [x.entry.integration.id, x.entry.integration])).values()].sort((a, b) => a.name.localeCompare(b.name)),
    i => ({ key: `i${i.id}`, name: i.name, Icon: PROVIDER_ICONS[i.provider] ?? ICONS.users, rows: rows.filter(x => x.entry.integration.id === i.id) }));
  if (by === "entity") {
    const typed = rows.map(x => ({ x, types: x.options.map(o => o.kind === "device" ? null : entityType(x, o)) }));
    return named(ENTITY_TYPES, t => ({ key: t.name, name: t.name, Icon: ICONS[t.icon],
      rows: typed.flatMap(({ x, types }) => { const options = x.options.filter((_, n) => types[n] === t); return options.length ? [{ ...x, options, found: true }] : []; }) }));
  }
  return rows.length ? [{ key: "all", name: "All devices", Icon: LayoutGrid, rows }] : [];
}
