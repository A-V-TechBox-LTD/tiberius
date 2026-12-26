import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { addImage, uploadedImage } from "@/lib/dashboards/store";
import { getFloorplan, planImagesOf } from "@/lib/floorplan/store";

// The floorplan's picture, the same one with a light on, or a drawing for the AI (?for=light, ?for=ai: not worth a line in the audit)
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const plan = await getFloorplan(Number((await ctx.params).id));
  if (!plan) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const image = await uploadedImage(req);
  if (typeof image === "string") return NextResponse.json({ error: image }, { status: 400 });
  const id = await addImage(planImagesOf(plan.id), image.type, image.data);
  if (!req.nextUrl.searchParams.has("for")) await logAudit({ userEmail: user.email, action: "update", resource: "floorplan", detail: `${plan.name}: new picture`, ip: getClientIp(req) });
  return NextResponse.json({ id });
}
