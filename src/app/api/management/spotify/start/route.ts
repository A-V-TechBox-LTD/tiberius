import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { requireUser } from "@/lib/api-auth";
import { getBaseUrl } from "@/lib/base-url";
import { getIntegration } from "@/lib/integrations/store";
import { pkcePair, SPOTIFY_STATE_COOKIE, spotifyAuthorizeUrl } from "@/lib/integrations/spotify";
import { spotifyRedirect } from "@/lib/integrations/types";

// Sends the browser to Spotify's sign-in page (Authorization Code with PKCE). The state and the PKCE verifier are
// remembered in a short-lived httpOnly cookie with the integration id; the callback checks the state and proves the
// verifier, so only a sign-in started here can connect an integration.
export async function GET(req: NextRequest) {
  await requireUser();
  const base = getBaseUrl(req);
  const id = Number(req.nextUrl.searchParams.get("id"));
  const i = Number.isInteger(id) && id > 0 ? await getIntegration(id) : null;
  if (!i || i.config.provider !== "spotify") return NextResponse.redirect(new URL("/user/management/integrations", base));
  // An address Spotify refuses: back to the integration, which says why
  const redirect = spotifyRedirect(base);
  if (redirect.problem) return NextResponse.redirect(new URL(`/user/management/integrations/${i.number}?signin=address`, base));

  const state = crypto.randomBytes(16).toString("hex");
  const { verifier, challenge } = pkcePair();
  const res = NextResponse.redirect(spotifyAuthorizeUrl(i.config.clientId, redirect.uri, state, challenge));
  res.cookies.set(SPOTIFY_STATE_COOKIE, `${state}.${id}.${verifier}`, { httpOnly: true, sameSite: "lax", secure: base.startsWith("https:"), path: "/api/management/spotify", maxAge: 600 });
  return res;
}
