import { currentUser } from "@/lib/auth";
import { bootTime } from "@/lib/boot";
import { watch } from "@/lib/integrations/hub";
import { live, sse } from "@/lib/live";

// One Server-Sent Events stream per browser (the tabs share it, see UpdateOverlay). It says which server process
// answers (`hello` with `boot`, sent on every connect) and announces a shutdown (`stopping`). Signed in, it also carries
// every device change (`devices`, from the device hub), each minute's graph values (`samples`) and the user's theme
// (`theme`, on every connect and when it changes on any of their browsers); while one is open,
// what has no push is polled at the faster pace. A comment every 15 s keeps proxies from closing an idle stream.
// `no-transform` stops gzip from buffering events; `X-Accel-Buffering: no` does the same for nginx.
export const dynamic = "force-dynamic";

const PING_MS = 15_000;
const CHECK_EVERY = 4;   // pings between looks at the session

export async function GET(req: Request) {
  // Shutting down: don't accept a connection that is about to be cut
  if (live.stopping) return new Response(null, { status: 503 });

  const user = await currentUser().catch(() => null);
  const encoder = new TextEncoder();
  let client: { send: (chunk: string) => void; userId: number | null } | undefined;
  let ping: ReturnType<typeof setInterval> | undefined;
  let unwatch = () => {};
  const stop = () => {
    clearInterval(ping);
    unwatch();
    if (client) live.clients.delete(client);
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      client = { send: chunk => { try { controller.enqueue(encoder.encode(chunk)); } catch { stop(); } }, userId: user?.id ?? null };
      live.clients.add(client);
      if (user) unwatch = watch(`live:${crypto.randomUUID()}`, "all");
      client.send(`retry: 2000\nevent: hello\ndata: ${JSON.stringify({ boot: bootTime() })}\n\n`);
      if (user) client.send(sse("theme", { ...user.theme, from: null }));
      let pings = 0;
      ping = setInterval(() => {
        client?.send(": ping\n\n");
        // Signed out (here, by a new password, turned off or run out): no more device changes on this stream
        if (client && client.userId !== null && ++pings % CHECK_EVERY === 0) {
          currentUser().then(still => { if (!still && client) { client.userId = null; unwatch(); unwatch = () => {}; } }).catch(() => { /* asked again */ });
        }
      }, PING_MS);
      req.signal.addEventListener("abort", () => {
        stop();
        try { controller.close(); } catch { /* already closed */ }
      });
    },
    cancel: stop,
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
