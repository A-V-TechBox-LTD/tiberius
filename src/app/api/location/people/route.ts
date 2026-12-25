import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { listPeople, removePerson } from "@/lib/location/people";

export async function GET() {
  await requireUser();
  return NextResponse.json({ people: await listPeople() });
}

// ?id=: someone whose phone is gone, who would otherwise stay where they last were
export async function DELETE(req: NextRequest) {
  const user = await requireUser();
  const name = await removePerson(Number(req.nextUrl.searchParams.get("id")) || 0);
  if (name) await logAudit({ userEmail: user.email, action: "delete", resource: "person", detail: name, ip: getClientIp(req) });
  return NextResponse.json({ people: await listPeople() });
}
