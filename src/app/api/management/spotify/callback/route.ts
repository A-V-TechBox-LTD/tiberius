import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { integrations } from "@/lib/db/schema";
import { numberOf } from "@/lib/numbers";
import { getBaseUrl } from "@/lib/base-url";
import { getClientIp } from "@/lib/client-ip";
import { describeError } from "@/lib/errors";
import { getIntegration, setIntegrationStatus, updateIntegration } from "@/lib/integrations/store";
import { exchangeSpotifyCode, SPOTIFY_STATE_COOKIE, spotifyAccount } from "@/lib/integrations/spotify";
import { spotifyRedirect } from "@/lib/integrations/types";
import { loadDevices } from "@/lib/integrations";

// Spotify sends the browser back here with `code` and our `state` (or `error` when the owner said no)
export async function GET(req: NextRequest) {
  const user = await requireUser();
  const base = getBaseUrl(req);
  const [state, idText, verifier] = (req.cookies.get(SPOTIFY_STATE_COOKIE)?.value ?? "").split(".");
  const id = Number(idText);
  const back = async (query: string) => {
    const res = NextResponse.redirect(new URL(`/user/management/integrations${id ? `/${await numberOf(integrations, id)}` : ""}?${query}`, base));
    res.cookies.delete({ name: SPOTIFY_STATE_COOKIE, path: "/api/management/spotify" });
    return res;
  };

  const code = req.nextUrl.searchParams.get("code");
  if (!state || !verifier || state !== req.nextUrl.searchParams.get("state") || !code) return back("signin=failed");
  const i = await getIntegration(id);
  if (!i || i.config.provider !== "spotify") return back("signin=failed");

  try {
    const tokens = await exchangeSpotifyCode(i.config.clientId, code, spotifyRedirect(base).uri, verifier);
    const who = await spotifyAccount(tokens.accessToken);
    await updateIntegration(i.id, { config: { ...i.config, ...tokens, ...who, signedInAt: Date.now(), reminded: undefined, ...(i.config.reminderEmail === undefined && user.email.includes("@") ? { reminderEmail: user.email } : {}) } });
  } catch (err) {
    const message = describeError(err);
    console.error(`[integration:spotify] ${i.name} sign-in: ${message}`);
    await setIntegrationStatus(i.id, "error", message);
    return back("signin=failed");
  }
  await logAudit({ userEmail: user.email, action: "connect", resource: "integration", detail: `spotify: ${i.name}`, ip: getClientIp(req) });
  await loadDevices((await getIntegration(i.id))!);
  return back("signin=ok");
}
