import version from "../../../version.json";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { listScenes } from "@/lib/automations/scenes";
import { getDateTimePrefs } from "@/lib/datetime-server";
import { listZones } from "@/lib/location/zones";
import { listFloorplans } from "@/lib/floorplan/store";
import { mayOpen } from "./access";
import { readPeople } from "./people";
import { forScreen, readDevices } from "./read";
import { dashboardByToken, type Dashboard } from "./store";
import { scenesOf } from "./allowed";
import { layoutRefs, plansShown, showsPlan, type Card } from "./types";

// The dashboard a wall screen's request is about, only for who may open it: at a local address on the internal network, or
// signed in. Each request may only reach what that dashboard shows.
export async function kioskDashboard(params: Promise<{ token: string }>): Promise<Dashboard | NextResponse> {
  if (!await mayOpen(await headers())) return NextResponse.json({ error: "Sign in to use this dashboard" }, { status: 401 });
  const d = await dashboardByToken((await params).token);
  if (!d) return NextResponse.json({ error: "This dashboard isn't there any more" }, { status: 404 });
  return showsPlan(d.layout) ? { ...d, plans: plansShown(d.layout, await listFloorplans()) } : d;
}

// Whether a map shows people: without one, no position leaves for the screen
export const showsPeople = (cards: Card[]) => cards.some(c => c.type === "map" && c.people);

export const kioskBy = (d: Dashboard) => `Dashboard: ${d.name}`;

// What a wall screen shows: the layout, the state of its devices (changes then come over its event stream) and how dates
// and times are written
export async function kioskState(d: Dashboard) {
  const cards = d.layout.pages.flatMap(p => p.cards);
  const sceneIds = scenesOf(d);
  const [{ devices, failed }, scenes, zones, prefs, people] = await Promise.all([
    readDevices(layoutRefs(d.layout, d.plans)),
    sceneIds.size ? listScenes() : [],
    cards.some(c => c.type === "map") ? listZones() : [],
    getDateTimePrefs(),
    showsPeople(cards) ? readPeople() : null,
  ]);
  return {
    version: version.version, name: d.name, layout: d.layout, plans: d.plans ?? null, zones, prefs, failed, onMap: people?.onMap ?? [],
    devices: Object.fromEntries(Object.entries(devices).map(([key, e]) => [key, forScreen(e.integration, e.device)])),
    scenes: scenes.filter(s => sceneIds.has(s.id)).map(s => ({ id: s.id, name: s.name })),
  };
}
