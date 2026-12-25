import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { describeError } from "@/lib/errors";
import { homeWeather } from "@/lib/integrations/weather";

export async function GET() {
  await requireUser();
  try {
    return NextResponse.json({ weather: await homeWeather() });
  } catch (err) {
    return NextResponse.json({ error: describeError(err) }, { status: 424 });
  }
}
