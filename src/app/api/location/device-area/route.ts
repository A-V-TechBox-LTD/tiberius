import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { listAreas, setDevicesArea } from "@/lib/location/areas";

// One device's area, from its page (areaId null: no area)
export async function PUT(req: NextRequest) {
  const user = await requireUser();
  const parsed = z.object({
    integrationId: z.number().int().positive(), deviceId: z.string().min(1).max(100), deviceName: z.string().max(255), areaId: z.number().int().positive().nullable(),
  }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const { integrationId, deviceId, deviceName, areaId } = parsed.data;
  const area = areaId === null ? null : (await listAreas()).find(a => a.id === areaId);
  if (area === undefined) return NextResponse.json({ error: "That area was removed" }, { status: 404 });
  await setDevicesArea([{ integrationId, deviceId }], areaId);
  await logAudit({ userEmail: user.email, action: "update", resource: "area", detail: `${deviceName}: ${area ? area.name : "no area"}`, ip: getClientIp(req) });
  return NextResponse.json({ ok: true });
}
