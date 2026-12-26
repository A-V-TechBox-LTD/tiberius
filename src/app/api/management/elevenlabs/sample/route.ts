import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { isElevenLabs, sampleOf } from "@/lib/integrations/elevenlabs";
import { getIntegration } from "@/lib/integrations/store";

// How a voice sounds: ElevenLabs's own sample, which uses none of the allowance
export async function GET(req: NextRequest) {
  await requireUser();
  const { searchParams: q } = req.nextUrl, i = await getIntegration(Number(q.get("id")) || 0);
  const mp3 = i && isElevenLabs(i) ? await sampleOf(i, q.get("voice") ?? "").catch(() => null) : null;
  if (!mp3) return NextResponse.json({ error: "This voice has no sample" }, { status: 404 });
  return new Response(mp3, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=86400" } });
}
