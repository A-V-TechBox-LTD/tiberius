import { NextResponse } from "next/server";
import { describeError } from "@/lib/errors";
import { roborockMap } from "./roborock";
import type { Integration } from "./store";

// A vacuum's map, fetched through Tiberius for the device's page and for dashboards' wall screens: the SVG, or with
// info its rooms (name and colour on the map), the room the vacuum is in and when the map was read
export async function vacuumMapResponse(i: Integration | null, device: string, info: boolean): Promise<Response> {
  if (!i || i.config.provider !== "roborock") return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(device)) return NextResponse.json({ error: "Invalid vacuum" }, { status: 400 });
  try {
    const m = await roborockMap(i, device);
    if (info) return NextResponse.json({ at: m.at, moving: m.moving, room: m.room, rooms: m.rooms }, { headers: { "Cache-Control": "no-store" } });
    return new NextResponse(m.svg, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'" } });
  } catch (err) {
    const message = describeError(err);
    console.error(`[integration:roborock] ${i.name} map: ${message}`);
    return NextResponse.json({ error: message }, { status: 424 });
  }
}
