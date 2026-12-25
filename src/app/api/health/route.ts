import { NextResponse } from "next/server";
import version from "../../../../version.json";
import { bootTime } from "@/lib/boot";

// Docker healthcheck and the update screen's probe. `boot` is when this server process started (a restart changes
// it, so a page compares it to the boot it was loaded from). Never cached or pre-rendered.
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(
    { status: "ok", boot: bootTime(), version: version.version },
    { headers: { "Cache-Control": "no-store" } },
  );
}
