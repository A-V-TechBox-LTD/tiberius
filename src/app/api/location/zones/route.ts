import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { listZones, saveZone } from "@/lib/location/zones";
import { learnZone } from "@/lib/location/people";
import { zoneInput } from "@/lib/location/zone-types";

export async function POST(req: NextRequest) {
  const user = await requireUser();
  const parsed = zoneInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  const id = await saveZone(null, parsed.data);
  await learnZone(id);
  await logAudit({ userEmail: user.email, action: "create", resource: "zone", detail: parsed.data.name, ip: getClientIp(req) });
  return NextResponse.json({ id, zones: await listZones() });
}
