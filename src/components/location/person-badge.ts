import L from "leaflet";

// A person on a map: their initials (set as text, never as HTML). beside: how many are at the same place already, so that
// they stand next to one another
export function badge(name: string, selected: boolean, beside = 0) {
  const html = document.createElement("span");
  html.className = `flex h-full w-full items-center justify-center rounded-full border-2 border-white bg-primary text-xs font-semibold text-primary-foreground shadow-md${selected ? " ring-3 ring-primary/50" : ""}`;
  html.textContent = name.split(/[\s.@_-]+/).filter(Boolean).slice(0, 2).map(w => [...w][0].toUpperCase()).join("");
  return L.divIcon({ className: "", html, iconSize: [32, 32], iconAnchor: [16 - beside * 24, 16] });
}
