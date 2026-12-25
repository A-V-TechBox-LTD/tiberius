import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { loadDevices } from "@/lib/integrations";
import { isAiIntegration, isSignedIn, saveAi, savedAi } from "@/lib/integrations/ai";
import { getIntegration } from "@/lib/integrations/store";

// Forgets Claude's backup token
export async function DELETE(req: NextRequest) {
  const user = await requireUser();
  const id = Number(req.nextUrl.searchParams.get("id"));
  const i = Number.isInteger(id) && id > 0 ? await getIntegration(id) : null;
  if (!i || !isAiIntegration(i) || !i.config.backup) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await saveAi(i, { backup: undefined });
  await logAudit({ userEmail: user.email, action: "disconnect", resource: "integration", detail: `anthropic: ${i.name}, backup token`, ip: getClientIp(req) });
  return NextResponse.json(isSignedIn(i.config) ? await savedAi(i) : await loadDevices((await getIntegration(i.id))!));
}
