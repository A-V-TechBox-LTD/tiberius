import { NextRequest, NextResponse } from "next/server";
import { getSetting } from "@/lib/encryption";
import { getBaseUrl } from "@/lib/base-url";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { getUserPermissions } from "@/lib/user-groups";
import { syncEntraPerson } from "@/lib/entra-groups";
import { eq } from "drizzle-orm";
import { startSession } from "@/lib/auth";
import { afterLogin } from "@/lib/after-login";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { isMicrosoftOn } from "@/lib/microsoft-login";
import { describeError } from "@/lib/errors";

function decodeJwtPayload(token: string): Record<string, unknown> {
  try {
    const b64 = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const pad = b64.length % 4 === 0 ? 0 : 4 - (b64.length % 4);
    return JSON.parse(Buffer.from(b64 + "=".repeat(pad), "base64").toString("utf8"));
  } catch { return {}; }
}

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const storedState = req.cookies.get("azure-oauth-state")?.value;
  const base = getBaseUrl(req);

  const fail = (e: string) => {
    const res = NextResponse.redirect(`${base}/login?error=${e}`);
    res.cookies.delete("azure-oauth-state");
    return res;
  };

  if (!code || !state || state !== storedState) return fail("auth_failed");
  if (!await isMicrosoftOn()) return fail("m365_off");

  const clientId = await getSetting("m365_clientId");
  const clientSecret = await getSetting("m365_clientSecret");
  const tenantId = await getSetting("m365_tenantId");
  if (!clientId || !clientSecret || !tenantId) return fail("m365_not_configured");

  const redirectUri = `${base}/api/o365/callback`;

  const tokenRes = await fetch(
    `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
        scope: "openid profile email",
      }),
      signal: AbortSignal.timeout(20_000),
    }
  ).catch(err => { console.error(`[entra-sso] ${describeError(err)}`); return null; });

  const tokenData = await tokenRes?.json().catch(() => null) as { id_token?: string; error_description?: string } | null;
  if (!tokenData?.id_token) {
    if (tokenData?.error_description) console.error(`[entra-sso] ${tokenData.error_description.split(/\r?\n/)[0]}`);
    return fail("token_failed");
  }

  const claims = decodeJwtPayload(tokenData.id_token);
  const oid = claims.oid as string | undefined;
  if (!oid) return fail("invalid_token");

  // The groups of Entra ID first: they may add this person, or take away what they had
  await syncEntraPerson(oid);
  const [user] = await db
    .select({ id: users.id, email: users.email, disabled: users.disabled })
    .from(users)
    .where(eq(users.azureOid, oid))
    .limit(1);

  if (!user) {
    console.error(`[entra-sso] no_access: oid=${oid} not found in users table`);
    return fail("not_provisioned");
  }

  if (user.disabled) return fail("disabled");

  const { groupCount, permissions } = await getUserPermissions(user.id);
  if (groupCount === 0) {
    console.error(`[entra-sso] no_group: user=${user.email} — no group assigned`);
    return fail("no_group");
  }
  if (!permissions.includes("user") && !permissions.includes("administrator")) {
    console.error(`[entra-sso] no_access: user=${user.email} perms=[${permissions.join(",")}] — missing user or administrator`);
    return fail("no_access");
  }
  const isAdmin = permissions.includes("administrator");

  const area = isAdmin ? "admin" : "user";
  await logAudit({ userEmail: user.email, action: "login", resource: "auth", detail: `azure_sso; area=${area}`, ip: getClientIp(req) });

  // Everyone starts in the User Area (or at the dashboard that asked for the login); an admin session opens it too and keeps "Admin Area" in the account menu
  const res = NextResponse.redirect(`${base}${afterLogin(state.split(".")[1])}`);
  await startSession(req, res, area, user.id);
  res.cookies.delete("azure-oauth-state");
  return res;
}
