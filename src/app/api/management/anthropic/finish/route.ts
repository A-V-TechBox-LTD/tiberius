import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { describeError } from "@/lib/errors";
import { isAiIntegration, keeper, saveAi } from "@/lib/integrations/ai";
import { finishClaudeBackup, finishClaudeSignIn } from "@/lib/integrations/claude-code";
import { getIntegration } from "@/lib/integrations/store";
import { loadDevices } from "@/lib/integrations";

const body = z.object({ id: z.number().int().positive(), code: z.string().trim().regex(/^[!-~]{10,4000}$/), backup: z.boolean().optional() });

// The code Claude's page showed, pasted: Claude Code completes the sign-in with it, or gives the backup token for it
export async function POST(req: NextRequest) {
  const user = await requireUser();
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "That isn't the code. Copy all of it from Claude's page." }, { status: 400 });
  const i = await getIntegration(parsed.data.id);
  if (!i || !isAiIntegration(i) || i.config.provider !== "anthropic") return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    if (parsed.data.backup) await saveAi(i, { backup: await finishClaudeBackup(i.id, parsed.data.code) });
    else await finishClaudeSignIn(keeper(i), parsed.data.code);
    await logAudit({ userEmail: user.email, action: "connect", resource: "integration", detail: `anthropic: ${i.name}${parsed.data.backup ? ", backup token" : ""}`, ip: getClientIp(req) });
    return NextResponse.json(await loadDevices((await getIntegration(i.id))!));
  } catch (err) {
    const message = describeError(err);
    console.error(`[integration:anthropic] ${i.name} sign-in: ${message}`);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
