import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { getClientIp } from "@/lib/client-ip";
import { SignInEnded, describeError } from "@/lib/errors";
import { findElevenLabs, hear, speak, thinker } from "@/lib/integrations/elevenlabs";
import { setIntegrationStatus } from "@/lib/integrations/store";
import { isRateLimited } from "@/lib/rate-limit";
import { answerVoice } from "@/lib/voice/assistant";
import { namesOf, readHome } from "@/lib/voice/home";
import { MAX_SOUND, type VoiceEvent } from "@/lib/voice/types";

const talk = z.array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(2000) })).max(12);

// The microphone button: a recording in, what comes of it out, as it happens. `before` is what was said just before, kept by the page
export async function POST(req: NextRequest) {
  const user = await requireUser();
  if (Number(req.headers.get("content-length")) > MAX_SOUND + 100_000) return NextResponse.json({ error: "That was too long. Say it in half a minute" }, { status: 413 });
  const form = await req.formData().catch(() => null), sound = form?.get("sound");
  let said: unknown;
  try { said = JSON.parse(String(form?.get("before") ?? "[]")); } catch { said = null; }
  const before = talk.safeParse(said);
  if (!(sound instanceof Blob) || !sound.size || sound.size > MAX_SOUND || !before.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  if (isRateLimited(`voice:${user.id}`, 30, 60_000)) return NextResponse.json({ error: "Too much at once. Wait a minute" }, { status: 429 });
  const ears = await findElevenLabs(), who = ears && await thinker(ears);
  if (!ears || !who) return NextResponse.json({ error: ears ? "Connect Anthropic or OpenAI in Integrations first" : "ElevenLabs isn't connected any more" }, { status: 409 });

  const encoder = new TextEncoder(), stopped = new AbortController(), { signal } = stopped, ip = getClientIp(req);
  req.signal.addEventListener("abort", () => stopped.abort());
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const write = (line: string) => { try { controller.enqueue(encoder.encode(`${line}\n`)); } catch { stopped.abort(); } };
      const send = (e: VoiceEvent) => write(JSON.stringify(e));
      const ping = setInterval(() => write(""), 10_000);   // keeps proxies from closing it while the AI thinks
      try {
        const home = await readHome();
        const text = await hear(ears, sound, namesOf(home), signal);
        if (!text) send({ type: "error", error: "I didn't hear anything" });
        else {
          send({ type: "heard", text });
          const words = await answerVoice({ said: text, before: before.data, home, who, email: user.email, ip, send, signal });
          if (words) {
            send({ type: "answer", text: words });
            // No sound is no reason to lose the answer
            if (ears.config.voice) await speak(ears, words, signal).then(mp3 => send({ type: "sound", mp3: mp3.toString("base64") }), err => {
              if (signal.aborted) return;
              console.error(`[voice] not spoken: ${describeError(err)}`);
              send({ type: "note", text: describeError(err) });
            });
          }
        }
      } catch (err) {
        if (!signal.aborted) {
          console.error(`[voice] ${describeError(err)}`);
          if (err instanceof SignInEnded && err.message.startsWith("ElevenLabs")) await setIntegrationStatus(ears.id, "error", err.message).catch(() => {});
          send({ type: "error", error: describeError(err) });
        }
      }
      clearInterval(ping);
      try { controller.close(); } catch { /* the page is gone */ }
    },
    cancel: () => stopped.abort(),
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache, no-store, no-transform", "X-Accel-Buffering": "no" } });
}
