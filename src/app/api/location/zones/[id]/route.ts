import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { deleteZone, listZones, saveZone } from "@/lib/location/zones";
import { learnZone, peopleChanged } from "@/lib/location/people";
import { zoneInput } from "@/lib/location/zone-types";

type Ctx = { params: Promise<{ id: string }> };
const find = async (ctx: Ctx) => {
  const id = Number((await ctx.params).id) || 0;
  return (await listZones()).find(z => z.id === id) ?? null;
};

export async function PUT(req: NextRequest, ctx: Ctx) {
  const user = await requireUser();
  const zone = await find(ctx);
  if (!zone) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = zoneInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  await saveZone(zone.id, parsed.data);
  await learnZone(zone.id);
  await logAudit({ userEmail: user.email, action: "update", resource: "zone", detail: parsed.data.name, ip: getClientIp(req) });
  return NextResponse.json({ zones: await listZones() });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const user = await requireUser();
  const zone = await find(ctx);
  if (!zone) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await deleteZone(zone.id);
  peopleChanged();
  await logAudit({ userEmail: user.email, action: "delete", resource: "zone", detail: zone.name, ip: getClientIp(req) });
  return NextResponse.json({ zones: await listZones() });
}
