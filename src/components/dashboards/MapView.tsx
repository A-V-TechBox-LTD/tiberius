"use client";

import "leaflet/dist/leaflet.css";
import { Circle, MapContainer, Marker, TileLayer, Tooltip, useMap } from "react-leaflet";
import { useEffect } from "react";
import { latLngBounds } from "leaflet";
import type { OnMap } from "@/lib/dashboards/types";
import type { Zone } from "@/lib/location/zone-types";
import { badge } from "@/components/location/person-badge";

// Zones on OpenStreetMap: Home in the primary colour, the others grey; the view fits them all, and the people
function Fit({ zones, people }: { zones: Zone[]; people: OnMap[] }) {
  const map = useMap();
  // Moved again only when someone has left what is shown, not with every step
  useEffect(() => {
    const points = [...zones, ...people].map(z => [z.latitude, z.longitude] as [number, number]);
    if (!points.length) return;
    const b = latLngBounds(points), pad = Math.max(0, ...zones.map(z => z.radius)) / 111_000;
    const fit = () => map.fitBounds(b.pad(0.2).extend([b.getSouth() - pad, b.getWest() - pad]).extend([b.getNorth() + pad, b.getEast() + pad]), { animate: false, maxZoom: 16 });
    fit();
    const r = new ResizeObserver(() => { map.invalidateSize(); fit(); });
    r.observe(map.getContainer());
    return () => r.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- people: only when one is outside the view
  }, [map, zones, people.length]);
  useEffect(() => {
    const out = people.filter(p => !map.getBounds().contains([p.latitude, p.longitude]));
    if (out.length) map.fitBounds(out.reduce((b, p) => b.extend([p.latitude, p.longitude]), map.getBounds()).pad(0.05), { animate: false });
  }, [map, people]);
  return null;
}

export function MapView({ zones, people, interactive }: { zones: Zone[]; people: OnMap[]; interactive: boolean }) {
  // SVG attributes don't take CSS variables: the brand colour is read once
  const primary = getComputedStyle(document.documentElement).getPropertyValue("--color-primary").trim() || "#73a3e2";
  const first = zones[0] ?? people[0];
  if (!first) return <div className="flex h-full items-center justify-center p-4 text-center text-sm text-muted-foreground">Add zones in Location → Zones to see them here.</div>;
  return (
    <MapContainer center={[first.latitude, first.longitude]} zoom={14} className="h-full w-full" zoomControl={interactive}
      dragging={interactive} scrollWheelZoom={false} doubleClickZoom={interactive} touchZoom={interactive} keyboard={interactive} attributionControl>
      <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" maxZoom={19} attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' />
      {zones.map(z => (
        <Circle key={z.id} center={[z.latitude, z.longitude]} radius={z.radius} pathOptions={{ color: z.home ? primary : "#8a8f98", weight: 2, fillOpacity: 0.18 }}>
          {/* Above who is in it */}
          <Tooltip key={String(people.length > 0)} permanent direction={people.length ? "top" : "center"} offset={[0, people.length ? -16 : 0]} className="!border-0 !bg-transparent !shadow-none !text-xs !font-semibold before:!hidden">{z.name}</Tooltip>
        </Circle>
      ))}
      {people.map((p, n) => {
        // Two at one place (both arrived at Home) stand side by side
        const same = people.slice(0, n).filter(o => Math.abs(o.latitude - p.latitude) < 1e-4 && Math.abs(o.longitude - p.longitude) < 1e-4).length;
        return <Marker key={p.id} position={[p.latitude, p.longitude]} icon={badge(p.name, false, same)} title={p.name} alt={p.name} interactive={interactive} />;
      })}
      <Fit zones={zones} people={people} />
    </MapContainer>
  );
}
