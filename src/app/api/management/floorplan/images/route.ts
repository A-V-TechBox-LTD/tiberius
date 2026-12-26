import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { addImage, uploadedImage } from "@/lib/dashboards/store";
import { PLAN_IMAGES } from "@/lib/floorplan/store";

// The floorplan's picture, or the same one with a light on
export async function POST(req: NextRequest) {
  const user = await requireUser();
  const image = await uploadedImage(req);
  if (typeof image === "string") return NextResponse.json({ error: image }, { status: 400 });
  const id = await addImage(PLAN_IMAGES, image.type, image.data);
  await logAudit({ userEmail: user.email, action: "update", resource: "floorplan", detail: "New picture", ip: getClientIp(req) });
  return NextResponse.json({ id });
}
