import { Cloud, Radio as Waves, Wifi } from "lucide-react";
import { cn } from "@/lib/utils";
import { RADIOS, type Device, type IntegrationStatus, type LinkCount, type Radio } from "@/lib/integrations/types";

const LOOK: Record<IntegrationStatus, { label: string; className: string }> = {
  connected: { label: "Connected", className: "bg-success/12 text-success" },
  error: { label: "Error", className: "bg-destructive/12 text-destructive" },
  pending: { label: "Not connected", className: "bg-warning/12 text-warning" },
};

// An integration's state: Connected, Error or Not connected
export function StatusPill({ status }: { status: IntegrationStatus }) {
  const look = LOOK[status];
  return <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", look.className)}>{look.label}</span>;
}

const CHIP = "inline-flex shrink-0 items-center rounded-full px-1.5 text-[0.6875rem] leading-5 font-medium";
const VIA = {
  local: { label: "Local", className: "bg-success/12 text-success", title: "Answers on the local network" },
  cloud: { label: "Cloud", className: "bg-warning/12 text-warning", title: "Reached through the cloud" },
} as const;

const RADIO = (Object.keys(RADIOS) as Radio[]).map(key => ({ key, label: RADIOS[key], className: "bg-primary/15 text-brand",
  title: key === "hub" ? "Reached through its hub (Zigbee or Bluetooth)" : `Speaks ${RADIOS[key]} with a device near it, which passes on what it says` }));

// How one device was reached on the last read: a green Local chip or a yellow Cloud chip; a small device behind a hub or
// gateway has its radio instead (Bluetooth, Zigbee), in blue. small: only its icon on a narrow card (the nearest @container)
export function ViaChip({ device, small }: { small?: boolean; device: Pick<Device, "via" | "radio"> }) {
  const look = RADIO.find(r => r.key === device.radio) ?? (device.via && VIA[device.via]);
  if (!look) return null;
  const Icon = look === VIA.local ? Wifi : look === VIA.cloud ? Cloud : Waves;
  return (
    <span title={look.title} className={cn(CHIP, look.className, small && "@max-[12rem]:px-1")}>
      {small && <Icon role="img" aria-label={look.label} className="hidden h-3 w-3 @max-[12rem]:block" />}
      <span className={cn("leading-5", small && "@max-[12rem]:hidden")}>{look.label}</span>
    </span>
  );
}

// How Tiberius reaches the integration's devices: "11 Local" in green, "2 Bluetooth" in blue and "4 Cloud" in yellow (a count of 0 is left out)
export function LinkChips({ link }: { link?: LinkCount }) {
  if (!link?.total) return null;
  const radios = RADIO.filter(r => link.radios?.[r.key]);
  const cloud = link.total - link.local - radios.reduce((n, r) => n + link.radios![r.key]!, 0);
  return (
    <span className="inline-flex flex-wrap items-center gap-1 align-middle">
      {link.local > 0 && <span title={VIA.local.title} className={cn(CHIP, VIA.local.className)}>{link.local} Local</span>}
      {radios.map(r => <span key={r.key} title={r.title} className={cn(CHIP, r.className)}>{link.radios![r.key]} {r.label}</span>)}
      {cloud > 0 && <span title={VIA.cloud.title} className={cn(CHIP, VIA.cloud.className)}>{cloud} Cloud</span>}
    </span>
  );
}
