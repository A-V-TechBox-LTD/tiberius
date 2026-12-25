import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { dashboardFromAreas, setHome } from "@/lib/dashboards/home";
import { getDashboard } from "@/lib/dashboards/store";

// What the signed-in user's Home shows: a dashboard, or null for the page made from the areas
export async function PUT(req: NextRequest) {
  const user = await requireUser();
  const parsed = z.object({ dashboardId: z.number().int().positive().nullable() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const { dashboardId } = parsed.data;
  if (dashboardId !== null && !await getDashboard(dashboardId)) return NextResponse.json({ error: "This dashboard was deleted" }, { status: 404 });
  await setHome(user.id, dashboardId);
  return NextResponse.json({ ok: true });
}

// A new dashboard made from the areas, shown as Home
export async function POST(req: NextRequest) {
  const user = await requireUser();
  const made = await dashboardFromAreas();
  if (!made) return NextResponse.json({ error: "Put devices in areas first: Location → Areas" }, { status: 400 });
  await setHome(user.id, made.id);
  await logAudit({ userEmail: user.email, action: "create", resource: "dashboard", detail: made.name, ip: getClientIp(req) });
  return NextResponse.json({ id: made.id });
}
