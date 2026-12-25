import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { integrations } from "@/lib/db/schema";
import { numberOf } from "@/lib/numbers";
import { getBaseUrl } from "@/lib/base-url";
import { getClientIp } from "@/lib/client-ip";
import { describeError } from "@/lib/errors";
import { getIntegration, setIntegrationStatus, updateIntegration } from "@/lib/integrations/store";
import { forgetLinks } from "@/lib/integrations/links";
import { exchangeShellyCode, SHELLY_STATE_COOKIE } from "@/lib/integrations/shelly";
import { loadDevices } from "@/lib/integrations";
import { restart } from "@/lib/integrations/hub";

// Shelly sends the browser back here with `code` and our `state`
export async function GET(req: NextRequest) {
  const user = await requireUser();
  const base = getBaseUrl(req);
  const [state, idText] = (req.cookies.get(SHELLY_STATE_COOKIE)?.value ?? "").split(".");
  const id = Number(idText);
  const back = async (query: string) => {
    const res = NextResponse.redirect(new URL(`/user/management/integrations${id ? `/${await numberOf(integrations, id)}` : ""}?${query}`, base));
    res.cookies.delete({ name: SHELLY_STATE_COOKIE, path: "/api/management/shelly" });
    return res;
  };

  const code = req.nextUrl.searchParams.get("code");
  if (!state || state !== req.nextUrl.searchParams.get("state") || !code) return back("signin=failed");
  const i = await getIntegration(id);
  if (!i || i.config.provider !== "shelly") return back("signin=failed");

  try {
    const creds = await exchangeShellyCode(code);
    await updateIntegration(i.id, { config: { provider: "shelly", ...creds } });
    await forgetLinks(i.id);   // possibly another account: its devices are listed afresh
  } catch (err) {
    const message = describeError(err);
    console.error(`[integration:shelly] ${i.name} sign-in: ${message}`);
    await setIntegrationStatus(i.id, "error", message);
    return back("signin=failed");
  }
  await logAudit({ userEmail: user.email, action: "connect", resource: "integration", detail: `shelly: ${i.name}`, ip: getClientIp(req) });
  restart(i.id);   // the cloud's pushes with the new sign-in
  await loadDevices((await getIntegration(i.id))!);
  return back("signin=ok");
}
