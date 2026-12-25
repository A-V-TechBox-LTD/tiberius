import { NextRequest, NextResponse } from "next/server";
import { DEFAULT_PRIMARY_COLOR, tabIconColor } from "@/lib/webapp-shared";
import { fetchIconSvg, fetchTabIconSvg } from "@/lib/icon-svg";

export async function GET(req: NextRequest) {
  const icon = req.nextUrl.searchParams.get("icon");
  const color = req.nextUrl.searchParams.get("color") ?? DEFAULT_PRIMARY_COLOR;
  if (!icon) return new NextResponse("Missing icon", { status: 400 });

  const { svg, status } = await (req.nextUrl.searchParams.has("tab") ? fetchTabIconSvg(icon, tabIconColor(color)) : fetchIconSvg(icon, color));
  if (!svg) return new NextResponse(null, { status });
  return new NextResponse(svg, {
    headers: {
      "Content-Type": "image/svg+xml",
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
    },
  });
}
