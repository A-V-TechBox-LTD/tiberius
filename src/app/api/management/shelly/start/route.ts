import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { requireUser } from "@/lib/api-auth";
import { getBaseUrl } from "@/lib/base-url";
import { getIntegration } from "@/lib/integrations/store";
import { SHELLY_CLIENT_ID, SHELLY_LOGIN_URL, SHELLY_STATE_COOKIE } from "@/lib/integrations/shelly";

// Sends the browser to Shelly's sign-in page. The state (random, remembered in a short-lived cookie with the
// integration id) is checked on the way back, so only a sign-in started here can connect an integration.
export async function GET(req: NextRequest) {
  await requireUser();
  const id = Number(req.nextUrl.searchParams.get("id"));
  const i = Number.isInteger(id) && id > 0 ? await getIntegration(id) : null;
  if (!i || i.config.provider !== "shelly" || i.config.method !== "oauth") return NextResponse.redirect(new URL("/user/management/integrations", getBaseUrl(req)));

  const state = crypto.randomBytes(16).toString("hex");
  const url = new URL(SHELLY_LOGIN_URL);
  url.searchParams.set("client_id", SHELLY_CLIENT_ID);
  url.searchParams.set("state", state);
  url.searchParams.set("redirect_uri", `${getBaseUrl(req)}/api/management/shelly/callback`);
  const res = NextResponse.redirect(url);
  res.cookies.set(SHELLY_STATE_COOKIE, `${state}.${id}`, { httpOnly: true, sameSite: "lax", secure: getBaseUrl(req).startsWith("https:"), path: "/api/management/shelly", maxAge: 600 });
  return res;
}
