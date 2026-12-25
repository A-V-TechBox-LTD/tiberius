"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { deviceKey, type Area } from "@/lib/location/area-types";

const NONE = "none";

// A device's room, chosen on its page (Location → Areas lists every room's devices)
export function AreaSelect({ integrationId, deviceId, deviceName }: { integrationId: number; deviceId: string; deviceName: string }) {
  const [areas, setAreas] = useState<Area[] | null>(null);
  const [value, setValue] = useState(NONE);

  useEffect(() => {
    let live = true;
    fetch("/api/location/areas", { cache: "no-store" }).then(r => r.ok ? r.json() : null).then((j: { areas: Area[] } | null) => {
      if (!live || !j) return;
      setAreas(j.areas);
      setValue(String(j.areas.find(a => a.devices.includes(deviceKey(integrationId, deviceId)))?.id ?? NONE));
    }).catch(() => {});
    return () => { live = false; };
  }, [integrationId, deviceId]);

  async function change(v: string) {
    const before = value;
    setValue(v);
    const res = await fetch("/api/location/device-area", {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ integrationId, deviceId, deviceName, areaId: v === NONE ? null : Number(v) }),
    }).catch(() => null);
    if (!res?.ok) { setValue(before); toast.error((await res?.json().catch(() => null))?.error ?? "Couldn't change the area", { duration: 15000, closeButton: true }); }
  }

  if (!areas) return <span className="text-muted-foreground">…</span>;
  if (!areas.length) return <Link href="/user/location/areas" className="text-brand hover:underline">Add areas</Link>;
  return (
    <Select value={value} onValueChange={change}>
      <SelectTrigger className="ml-auto h-auto min-h-8 w-auto min-w-0 max-w-full leading-tight [&>span]:line-clamp-2" aria-label={`Area of ${deviceName}`}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>No area</SelectItem>
        {areas.map(a => <SelectItem key={a.id} value={String(a.id)}>{a.name}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}
