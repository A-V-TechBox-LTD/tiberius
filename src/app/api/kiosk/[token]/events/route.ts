import { NextRequest, NextResponse } from "next/server";
import { mayOpen } from "@/lib/dashboards/access";
import { kioskDashboard, showsPeople } from "@/lib/dashboards/kiosk";
import { dashboardByToken } from "@/lib/dashboards/store";
import { PEOPLE, entityKey, graphRefs, layoutRefs, refKey } from "@/lib/dashboards/types";
import { watch } from "@/lib/integrations/hub";
import { live, type KioskClient } from "@/lib/live";

// A wall screen's event stream: its devices as they change (`devices`), each minute's graph values (`samples`), and
// `layout` when the dashboard was saved or removed (the screen reads it again). While it is open, its
// integrations' devices that have no push are polled at the faster pace. A `ping` every 15 s keeps proxies from closing
// an idle stream, and lets the screen see that a connection died. With its dashboard deleted, the
// stream ends.
export const dynamic = "force-dynamic";

const PING_MS = 15_000;
const CHECK_EVERY = 4;   // pings between looks at whether it may still be open (signed out, turned off)

export async function GET(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const d = await kioskDashboard(ctx.params);
  if (d instanceof NextResponse) return d;
  if (live.stopping) return new Response(null, { status: 503 });

  const refs = layoutRefs(d.layout, d.plans);
  const encoder = new TextEncoder();
  let client: KioskClient | undefined;
  let ping: ReturnType<typeof setInterval> | undefined;
  let unwatch = () => {};
  const stop = () => {
    clearInterval(ping);
    unwatch();
    if (client) live.kiosks.delete(client);
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const end = () => {
        stop();
        try { controller.close(); } catch { /* already closed */ }
      };
      client = {
        dashboardId: d.id,
        told: new Map(),
        devices: new Set(refs.map(refKey)),
        graphs: new Set(d.layout.pages.flatMap(p => p.cards.flatMap(c => graphRefs(c).map(entityKey)))),
        peopleMap: showsPeople(d.layout.pages.flatMap(p => p.cards)),
        plan: !!d.plans,
        send: chunk => {
          try { controller.enqueue(encoder.encode(chunk)); } catch { stop(); return; }
          if (chunk.startsWith("event: layout")) dashboardByToken(d.token).then(now => { if (!now) end(); }).catch(() => {});
        },
      };
      live.kiosks.add(client);
      unwatch = watch(`kiosk:${crypto.randomUUID()}`, [...new Set(refs.map(r => r.integrationId).filter(id => id !== PEOPLE))]);
      client.send("retry: 3000\nevent: hello\ndata: {}\n\n");
      let pings = 0;
      ping = setInterval(() => {
        client?.send("event: ping\ndata: {}\n\n");
        if (++pings % CHECK_EVERY === 0) mayOpen(req.headers).then(may => { if (!may) end(); }).catch(() => { /* asked again */ });
      }, PING_MS);
      req.signal.addEventListener("abort", end);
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
