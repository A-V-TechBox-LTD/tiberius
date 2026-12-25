import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { getBaseUrl } from "@/lib/base-url";
import { describeError } from "@/lib/errors";
import { isAiIntegration } from "@/lib/integrations/ai";
import { startClaudeSignIn } from "@/lib/integrations/claude-code";
import { getIntegration } from "@/lib/integrations/store";

// Sends a new tab to Claude's own sign-in, started by Claude Code (?for=backup: for the backup token). It ends with a code to paste (…/anthropic/finish)
export async function GET(req: NextRequest) {
  await requireUser();
  const base = getBaseUrl(req);
  const id = Number(req.nextUrl.searchParams.get("id"));
  const i = Number.isInteger(id) && id > 0 ? await getIntegration(id) : null;
  if (!i || !isAiIntegration(i) || i.config.provider !== "anthropic") return NextResponse.redirect(new URL("/user/management/integrations", base));
  try {
    const res = NextResponse.redirect(await startClaudeSignIn(id, req.nextUrl.searchParams.get("for") === "backup" ? "backup" : "sign-in"));
    res.headers.set("Referrer-Policy", "no-referrer");
    return res;
  } catch (err) {
    const message = describeError(err);
    console.error(`[integration:anthropic] ${i.name} sign-in: ${message}`);
    return new NextResponse(`${message}\n\nClose this tab and try again.`, { status: 502, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
}
