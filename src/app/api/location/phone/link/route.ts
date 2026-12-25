import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { phoneKey } from "@/lib/location/people";

// One's own key for the arrive and leave links; POST makes a new one, and the old links stop working
export async function GET() {
  const user = await requireUser();
  return NextResponse.json(await phoneKey(user.id));
}

export async function POST(req: NextRequest) {
  const user = await requireUser();
  const link = await phoneKey(user.id, true);
  await logAudit({ userEmail: user.email, action: "update", resource: "phone link", detail: "New arrive and leave links", ip: getClientIp(req) });
  return NextResponse.json(link);
}
