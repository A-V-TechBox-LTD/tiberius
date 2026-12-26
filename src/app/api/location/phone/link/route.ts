import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { phoneKey } from "@/lib/location/people";
import { linkOfZone } from "@/lib/location/zone-types";
import { listZones } from "@/lib/location/zones";

// One's own key for the arrive and leave links, and the zones they are for (the iPhone app watches those); POST makes a new one, and the old links stop working
export async function GET() {
  const user = await requireUser();
  const [link, zones] = await Promise.all([phoneKey(user.id), listZones()]);
  return NextResponse.json({ ...link, zones: zones.map(z => ({ name: z.name, link: linkOfZone(zones, z), latitude: z.latitude, longitude: z.longitude, radius: z.radius })) }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  const user = await requireUser();
  const link = await phoneKey(user.id, true);
  await logAudit({ userEmail: user.email, action: "update", resource: "phone link", detail: "New arrive and leave links", ip: getClientIp(req) });
  return NextResponse.json(link);
}
