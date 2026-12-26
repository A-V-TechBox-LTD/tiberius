import { NextRequest, NextResponse } from "next/server";
import { getIntegration } from "@/lib/integrations/store";
import { cameraLive } from "@/lib/integrations/camera";
import { mayOpen } from "@/lib/dashboards/access";
import { kioskDevice } from "@/lib/dashboards/allowed";
import { kioskDashboard } from "@/lib/dashboards/kiosk";
import { dashboardByToken } from "@/lib/dashboards/store";

const CHECK_MS = 30_000;

// A camera on the wall screen (?device=integrationId:deviceId), until its dashboard is deleted or the sign-in it needs is over
export async function GET(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const d = await kioskDashboard(ctx.params);
  if (d instanceof NextResponse) return d;
  const ref = kioskDevice(d, req.nextUrl.searchParams.get("device") ?? "", "live");
  if (!ref) return NextResponse.json({ error: "Not on this dashboard" }, { status: 403 });
  const ended = new AbortController();
  const res = await cameraLive(await getIntegration(ref.integrationId), ref.deviceId, AbortSignal.any([req.signal, ended.signal]), req.nextUrl.searchParams);
  if (!res.ok || !res.body) return res;
  const check = setInterval(() => {
    Promise.all([dashboardByToken(d.token), mayOpen(req.headers)]).then(([now, may]) => { if (!now || !may) { stop(); ended.abort(); } }).catch(() => {});   // the database busy: asked again
  }, CHECK_MS);
  const stop = () => clearInterval(check);
  req.signal.addEventListener("abort", stop);
  if (req.signal.aborted) stop();
  return new Response(res.body.pipeThrough(new TransformStream({ flush: stop, cancel: stop } as Transformer)), res);
}
