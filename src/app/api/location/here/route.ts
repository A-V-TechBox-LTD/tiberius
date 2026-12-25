import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { report } from "@/lib/location/people";
import { hereInput } from "@/lib/location/people-types";

// The phone of whoever is signed in: what it is, and where
export async function POST(req: NextRequest) {
  const user = await requireUser();
  const parsed = hereInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid report" }, { status: 400 });
  return NextResponse.json({ zones: await report(user.id, parsed.data) });
}
