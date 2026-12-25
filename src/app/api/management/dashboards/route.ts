import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { createDashboard, linkNumbers } from "@/lib/dashboards/store";

export async function POST(req: NextRequest) {
  const user = await requireUser();
  const parsed = z.object({ name: z.string().trim().min(1).max(100), bar: z.boolean().optional() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter a name" }, { status: 400 });
  const id = await createDashboard(parsed.data.name, parsed.data.bar);
  await logAudit({ userEmail: user.email, action: "create", resource: "dashboard", detail: parsed.data.name, ip: getClientIp(req) });
  return NextResponse.json({ id, number: (await linkNumbers())[id] });
}
