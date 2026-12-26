import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { floorplans } from "@/lib/db/schema";
import { createFloorplan } from "@/lib/floorplan/store";
import { planName } from "@/lib/floorplan/types";
import { numberOf } from "@/lib/numbers";

export async function POST(req: NextRequest) {
  const user = await requireUser();
  const parsed = z.object({ name: planName }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter a name" }, { status: 400 });
  const id = await createFloorplan(parsed.data.name);
  await logAudit({ userEmail: user.email, action: "create", resource: "floorplan", detail: parsed.data.name, ip: getClientIp(req) });
  return NextResponse.json({ id, number: await numberOf(floorplans, id) });
}
