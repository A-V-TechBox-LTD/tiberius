import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { roborockSendCode } from "@/lib/integrations/roborock";

// Add Roborock, step 1: Roborock emails a sign-in code; the answer names the server the code is checked on
export async function POST(req: NextRequest) {
  await requireUser();
  const parsed = z.object({ email: z.string().trim().email().max(200) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter the email of the Roborock account" }, { status: 400 });
  try {
    return NextResponse.json(await roborockSendCode(parsed.data.email));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "The code wasn't sent" }, { status: 424 });
  }
}
