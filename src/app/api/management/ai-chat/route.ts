import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { chooseChatAi } from "@/lib/integrations/ai";

// Which AI answers the chat of Flows, Scenes, Dashboards and Floorplans, for everyone
export async function PUT(req: NextRequest) {
  const user = await requireUser();
  const parsed = z.object({ id: z.number().int().positive() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const ai = await chooseChatAi(parsed.data.id);
  if (!ai) return NextResponse.json({ error: "This AI isn't connected" }, { status: 409 });
  await logAudit({ userEmail: user.email, action: "update", resource: "integration", detail: `${ai.name} answers the chat of Flows, Scenes, Dashboards and Floorplans`, ip: getClientIp(req) });
  return NextResponse.json({ answers: ai });
}
