import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { getClientIp } from "@/lib/client-ip";
import { carryOut } from "@/lib/voice/home";
import { voicePlan } from "@/lib/voice/types";

// Yes was pressed: what was said is done. The same as pressing each of them on its device's page, which everyone signed in may
export async function POST(req: NextRequest) {
  const user = await requireUser();
  const plan = voicePlan.safeParse(await req.json().catch(() => null));
  if (!plan.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  return NextResponse.json(await carryOut(plan.data, user.email, getClientIp(req)));
}
