import { z } from "zod";
import { describeError } from "@/lib/errors";
import type { Question } from "./converse";
import { addToTalk, getTalk, type TalkAbout } from "./talks";
import { MAX_MESSAGE, joined, type ChatEvent, type Said } from "./types";

// What every question carries, beside what it is about as it is on the page now
export const question = z.object({
  ai: z.number().int().positive(),   // the integration that answers
  text: z.string().trim().min(1).max(MAX_MESSAGE),
});

// One question in, the answer as it is made (a JSON line per event), then both are kept in the talk. An empty line every
// 10 s keeps proxies from closing it while the AI thinks; leaving the page stops the AI.
export function answer<T>(req: Request, kind: TalkAbout, id: number, { ai, text }: z.infer<typeof question>, ask: (q: Question<T>) => Promise<void>) {
  const encoder = new TextEncoder();
  const stopped = new AbortController();
  req.signal.addEventListener("abort", () => stopped.abort());
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const reply: Said = { role: "assistant", text: "" };
      const write = (line: string) => { try { controller.enqueue(encoder.encode(`${line}\n`)); } catch { stopped.abort(); } };
      const send = (e: ChatEvent<T>) => {
        if (e.type === "text") reply.text = joined(reply.text, e.text);
        if (e.type === "error") reply.error = e.error;
        write(JSON.stringify(e));
      };
      const ping = setInterval(() => write(""), 10_000);
      try {
        await ask({ ai, before: await getTalk(kind, id), text, send, signal: stopped.signal });
      } catch (err) {
        if (!stopped.signal.aborted) {
          const message = describeError(err);
          console.error(`[ai] ${kind} chat: ${message}`);
          send({ type: "error", error: message });
        }
      }
      if (stopped.signal.aborted) reply.error = "Stopped";
      await addToTalk(kind, id, [{ role: "user", text }, reply]).catch(err => console.error(`[ai] ${kind} chat not kept: ${describeError(err)}`));
      clearInterval(ping);
      try { controller.close(); } catch { /* the page is gone */ }
    },
    cancel: () => stopped.abort(),
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache, no-store, no-transform", "X-Accel-Buffering": "no" } });
}
