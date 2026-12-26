import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { addImage, getDashboard, uploadedImage } from "@/lib/dashboards/store";

// A Picture card's image: PNG, JPEG or WebP up to 5 MB
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  await requireUser();
  const d = await getDashboard(Number((await ctx.params).id));
  if (!d) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const image = await uploadedImage(req);
  if (typeof image === "string") return NextResponse.json({ error: image }, { status: 400 });
  return NextResponse.json({ id: await addImage(d.id, image.type, image.data) });
}
