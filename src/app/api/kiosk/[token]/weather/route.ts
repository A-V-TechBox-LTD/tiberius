import { NextRequest, NextResponse } from "next/server";
import { describeError } from "@/lib/errors";
import { kioskDashboard } from "@/lib/dashboards/kiosk";
import { homeWeather } from "@/lib/integrations/weather";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const d = await kioskDashboard(ctx.params);
  if (d instanceof NextResponse) return d;
  if (!d.layout.pages.some(p => p.cards.some(c => c.type === "weather"))) return NextResponse.json({ error: "Not on this dashboard" }, { status: 403 });
  try {
    return NextResponse.json({ weather: await homeWeather() });
  } catch (err) {
    return NextResponse.json({ error: describeError(err) }, { status: 424 });
  }
}
