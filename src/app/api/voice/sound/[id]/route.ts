import { soundOf } from "@/lib/voice/sounds";

// What a speaker (ESPHome) plays: it can't sign in, so nobody is asked who they are. The address can't be guessed and
// ends within two minutes (lib/voice/sounds.ts)
export async function GET(_: Request, ctx: { params: Promise<{ id: string }> }) {
  const sound = soundOf((await ctx.params).id);
  if (!sound) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(sound.data), { headers: { "Content-Type": sound.type, "Content-Length": String(sound.data.length), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}
