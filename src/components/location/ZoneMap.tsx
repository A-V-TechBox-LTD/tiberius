"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import { Circle, MapContainer, Marker, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import type { Person } from "@/lib/location/people-types";
import type { Zone } from "@/lib/location/zone-types";
import { badge } from "./person-badge";

// OpenStreetMap's standard tiles (attribution shown on the map, as its tile policy asks); the host is also in the CSP
// img-src (next.config.ts)
const TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

// The zone being placed: a dot to drag (drawn with CSS, so no marker images are needed)
const pin = L.divIcon({
  className: "",
  html: '<span class="block h-full w-full rounded-full border-2 border-white bg-primary shadow-md"></span>',
  iconSize: [20, 20],
  iconAnchor: [10, 10],
});

export type Placed = Person & { position: NonNullable<Person["position"]> };

type Draft = { latitude: number; longitude: number; radius: number } | null;

// The zones as circles (Home filled more), the one being edited as a draggable dot with its circle. A click on the map
// moves the dot there while editing, or selects nothing otherwise. With people, `selected` and `onSelect` are theirs.
export default function ZoneMap({ zones, people, selected: chosen, draft = null, found = 0, onSelect, onPlace }: {
  zones: Zone[];
  people?: Placed[];
  selected: number | null;
  draft?: Draft;
  found?: number;   // goes up with each place found by search or by this device, or chosen in the list
  onSelect: (id: number) => void;
  onPlace?: (latitude: number, longitude: number) => void;
}) {
  const home = zones.find(z => z.home);
  const selected = people ? null : chosen;
  const person = people?.find(p => p.id === chosen) ?? people?.[0];
  const start: [number, number] = person ? [person.position.latitude, person.position.longitude] : draft ? [draft.latitude, draft.longitude] : home ? [home.latitude, home.longitude] : zones[0] ? [zones[0].latitude, zones[0].longitude] : [35.17, 33.36];
  return (
    <MapContainer center={start} zoom={zones.length || draft || person ? 15 : 3} className="isolate h-full w-full" scrollWheelZoom>
      <TileLayer url={TILES} attribution={ATTRIBUTION} maxZoom={19} />
      {zones.map(z => z.id === selected && draft ? null : (
        <Circle
          key={`${z.id}:${z.home}`}   // its label's permanence is fixed when it is made
          center={[z.latitude, z.longitude]}
          radius={z.radius}
          pathOptions={{ className: "stroke-primary fill-primary", weight: z.id === selected ? 3 : 2, fillOpacity: z.home ? 0.25 : 0.12 }}
          eventHandlers={people ? {} : { click: () => onSelect(z.id) }}
        >
          <Tooltip direction="top" permanent={z.home}>{z.name}</Tooltip>
        </Circle>
      ))}
      {people?.map(p => <PersonDot key={p.id} person={p} selected={p.id === chosen} onSelect={onSelect} />)}
      {draft && (
        <>
          <Circle center={[draft.latitude, draft.longitude]} radius={draft.radius} pathOptions={{ className: "stroke-primary fill-primary", weight: 2, dashArray: "6 4", fillOpacity: 0.2 }} />
          <Marker
            position={[draft.latitude, draft.longitude]}
            icon={pin}
            draggable
            eventHandlers={{ dragend: e => { const p = (e.target as L.Marker).getLatLng().wrap(); onPlace?.(p.lat, p.lng); } }}
          />
        </>
      )}
      <Clicks onPlace={draft && onPlace ? onPlace : null} />
      <Follow target={person && person.id === chosen ? { ...person.position, radius: Math.max(person.position.accuracy, 150) } : draft ?? zones.find(z => z.id === selected) ?? null} found={found} />
    </MapContainer>
  );
}

// Where someone last was, the circle around it as wide as their phone is unsure
function PersonDot({ person: { id, name, position: p }, selected, onSelect }: { person: Placed; selected: boolean; onSelect: (id: number) => void }) {
  const icon = useMemo(() => badge(name, selected), [name, selected]);
  return (
    <>
      {selected && <Circle center={[p.latitude, p.longitude]} radius={p.accuracy} interactive={false} pathOptions={{ className: "stroke-primary fill-primary", weight: 1, fillOpacity: 0.1 }} />}
      <Marker position={[p.latitude, p.longitude]} icon={icon} title={name} zIndexOffset={selected ? 1000 : 0} eventHandlers={{ click: () => onSelect(id) }} />
    </>
  );
}

function Clicks({ onPlace }: { onPlace: ((lat: number, lon: number) => void) | null }) {
  useMapEvents({ click: e => { const p = e.latlng.wrap(); onPlace?.(p.lat, p.lng); } });
  return null;
}

// Keeps the zone in view (selected from the list, placed by search or "Use my location"), its whole circle shown.
// A place just found is always zoomed to, so it can be checked on the map
function Follow({ target, found }: { target: { latitude: number; longitude: number; radius: number } | null; found: number }) {
  const map = useMap();
  const shown = useRef(found);
  const lat = target?.latitude, lon = target?.longitude, r = target?.radius;
  useEffect(() => {
    if (lat === undefined || lon === undefined || r === undefined) return;
    const bounds = L.latLng(lat, lon).toBounds(r * 2.4);
    if (shown.current !== found || !map.getBounds().contains(bounds)) map.flyToBounds(bounds, { duration: 0.6 });
    shown.current = found;
  }, [map, lat, lon, r, found]);
  return null;
}
