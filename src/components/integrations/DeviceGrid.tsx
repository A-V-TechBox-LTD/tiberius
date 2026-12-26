"use client";

import { ListRow, ListSection, ListTile } from "@/components/ui/inset-list";
import { CATEGORIES, DeviceCard } from "@/components/integrations/DeviceCard";
import { PROVIDER_ICONS } from "@/lib/integrations/icons";
import type { Device, IntegrationDevices } from "@/lib/integrations/types";
import { Pack } from "@/components/Pack";
import { cardGrid } from "@/lib/ui-conventions";
import type { DeviceItem } from "@/components/integrations/device-ui";

// An integration's devices on its page: a section per category (Lights, Switches and plugs, Covers, Sensors…), each a
// grid of device cards (one per row on phones, up to four on wide screens). A card opens the device's page.
export function DeviceGrid({ group, titled, onChange }: {
  group: IntegrationDevices;
  titled?: boolean;   // what stands above says what they are: a lone section needs no title
  onChange: (f: (group: IntegrationDevices) => IntegrationDevices) => void;
}) {
  const { integration, devices, error } = group;
  const changed = (device: Device) => onChange(g => ({ ...g, devices: g.devices.map(d => d.id === device.id ? device : d) }));

  if (!devices.length) {
    return (
      <ListSection footer={error ?? (integration.status === "pending" ? "Sign in to see its devices." : integration.provider === "matter" ? "Use Add Device: it takes the device's pairing code." : integration.provider === "rtsp" ? "Use Add Camera: it takes the camera's stream address." : integration.provider === "esphome" ? "Use Add Device: it takes the device's address and encryption key." : integration.provider === "mqtt" ? "The broker answered, but nothing announces itself there. In Zigbee2MQTT and the like, turn on Home Assistant discovery." : "It answered, with no devices.")}>
        <ListRow
          label={integration.status === "pending" ? "Not connected yet" : error ? "Couldn't reach the devices" : "No devices"}
          media={<ListTile icon={PROVIDER_ICONS[integration.provider]} />}
          className={integration.status === "error" ? "text-destructive" : "text-muted-foreground"}
        />
      </ListSection>
    );
  }

  return (
    <>
      {error && <p className="mb-3 text-sm text-destructive">{error}</p>}
      <DeviceSections titled={titled} items={devices.map(device => ({ integration, device }))} onChange={item => changed(item.device)} />
    </>
  );
}

const byCategory = (items: DeviceItem[]) => CATEGORIES.map(c => ({ ...c, items: items.filter(x => c.kinds.includes(x.device.kind)) })).filter(c => c.items.length);

function Cards({ items, onChange }: { items: DeviceItem[]; onChange: (item: DeviceItem) => void }) {
  return items.map(x => <DeviceCard key={`${x.integration.id}:${x.device.id}`} integration={x.integration} device={x.device} onChange={device => onChange({ ...x, device })} />);
}

// An integration's devices: a section per category, each a grid of device cards; small ones stand side by side
function DeviceSections({ items, titled, onChange }: { items: DeviceItem[]; titled?: boolean; onChange: (item: DeviceItem) => void }) {
  const sections = byCategory(items);
  return (
    <Pack steady className="gap-x-3" cards={sections.map(s => ({ key: s.title, wide: s.items.length, node: (
      <section aria-label={s.title}>
        {!(titled && sections.length === 1) && <h2 className="mb-2 font-semibold">{s.title}</h2>}
        <div className={cardGrid}><Cards items={s.items} onChange={onChange} /></div>
      </section>
    ) }))} />
  );
}

// An area's devices (a room has few), in category order, cameras first: each stands right under the one above, so a
// camera's tall picture leaves no hole beside it
export function DeviceCards({ items, onChange }: { items: DeviceItem[]; onChange: (item: DeviceItem) => void }) {
  const sorted = byCategory(items).flatMap(s => s.items).sort((a, b) => Number(!!b.device.live) - Number(!!a.device.live));
  return <Pack steady className="gap-3" cards={sorted.map(x => ({ key: `${x.integration.id}:${x.device.id}`, node: <Cards items={[x]} onChange={onChange} /> }))} />;
}
