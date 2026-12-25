import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { listScenes } from "@/lib/automations/scenes";
import { readPeople } from "@/lib/dashboards/people";
import { listZones } from "@/lib/location/zones";

// What the editor offers besides devices: scenes for Button cards, zones for Map cards, and people
export async function GET() {
  await requireUser();
  const [scenes, zones, people] = await Promise.all([listScenes(), listZones(), readPeople()]);
  return NextResponse.json({ scenes: scenes.map(s => ({ id: s.id, name: s.name })), zones, people });
}
