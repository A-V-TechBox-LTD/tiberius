import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { describeError } from "@/lib/errors";
import { isAiIntegration, keeper } from "@/lib/integrations/ai";
import { codexSignIn, startCodexSignIn } from "@/lib/integrations/codex";
import { getIntegration } from "@/lib/integrations/store";

async function find(req: NextRequest) {
  const id = Number(req.nextUrl.searchParams.get("id"));
  const i = Number.isInteger(id) && id > 0 ? await getIntegration(id) : null;
  return i && isAiIntegration(i) && i.config.provider === "openai" ? i : null;
}

// Starts the ChatGPT sign-in: OpenAI's page, and the code to enter there
export async function POST(req: NextRequest) {
  const user = await requireUser();
  const i = await find(req);
  if (!i) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    return NextResponse.json(await startCodexSignIn(keeper(i), () => logAudit({ userEmail: user.email, action: "connect", resource: "integration", detail: `openai: ${i.name}`, ip: getClientIp(req) })));
  } catch (err) {
    const error = describeError(err);
    console.error(`[integration:openai] ${i.name} sign-in: ${error}`);
    return NextResponse.json({ error }, { status: 424 });
  }
}

// How far it is: the page asks until the code was entered
export async function GET(req: NextRequest) {
  await requireUser();
  const i = await find(req);
  return i ? NextResponse.json(codexSignIn(i.id)) : NextResponse.json({ error: "Not found" }, { status: 404 });
}
