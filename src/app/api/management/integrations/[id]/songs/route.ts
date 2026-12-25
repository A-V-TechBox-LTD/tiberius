import { NextRequest } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { findSongs } from "@/lib/integrations/spotify";
import { getIntegration } from "@/lib/integrations/store";

// Spotify's search (?q=): songs, artists, albums and playlists to play
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  await requireUser();
  return findSongs(await getIntegration(Number((await ctx.params).id) || 0), req.nextUrl.searchParams.get("q"));
}
