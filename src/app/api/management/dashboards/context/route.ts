import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { listScenes } from "@/lib/automations/scenes";
import { readPeople } from "@/lib/dashboards/people";
import { getFloorplan } from "@/lib/floorplan/store";
import { listZones } from "@/lib/location/zones";

// What the editor offers besides devices: scenes for Button cards, zones for Map cards, people and the floorplan
export async function GET() {
  await requireUser();
  const [scenes, zones, people, plan] = await Promise.all([listScenes(), listZones(), readPeople(), getFloorplan()]);
  return NextResponse.json({ scenes: scenes.map(s => ({ id: s.id, name: s.name })), zones, people, plan });
}
