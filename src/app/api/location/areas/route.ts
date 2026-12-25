import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { areas } from "@/lib/db/schema";
import { numberOf } from "@/lib/numbers";
import { createArea, listAreas } from "@/lib/location/areas";
import { areaInput } from "@/lib/location/area-types";

export async function GET() {
  await requireUser();
  return NextResponse.json({ areas: await listAreas() });
}

export async function POST(req: NextRequest) {
  const user = await requireUser();
  const parsed = areaInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  const id = await createArea(parsed.data.name, parsed.data.icon);
  await logAudit({ userEmail: user.email, action: "create", resource: "area", detail: parsed.data.name, ip: getClientIp(req) });
  return NextResponse.json({ id, number: await numberOf(areas, id) });
}
