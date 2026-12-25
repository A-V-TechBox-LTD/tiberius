import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { IMAGE_MAX, addImage, getDashboard, imageType } from "@/lib/dashboards/store";

// A Picture card's image (a floor plan): PNG, JPEG or WebP up to 5 MB
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  await requireUser();
  const d = await getDashboard(Number((await ctx.params).id));
  if (!d) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose a picture" }, { status: 400 });
  if (file.size > IMAGE_MAX) return NextResponse.json({ error: "The picture is larger than 5 MB" }, { status: 400 });
  const data = Buffer.from(await file.arrayBuffer());
  const type = imageType(data);
  if (!type) return NextResponse.json({ error: "Use a PNG, JPEG or WebP picture" }, { status: 400 });
  return NextResponse.json({ id: await addImage(d.id, type, data) });
}
