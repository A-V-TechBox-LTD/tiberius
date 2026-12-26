import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { describeError } from "@/lib/errors";
import { addCamera, addEsphome } from "@/lib/integrations/cameras";
import { esphomeProblem } from "@/lib/integrations/esphome";
import { cameraProblem } from "@/lib/integrations/rtsp";
import { buildCamera, buildConfig, buildEsphome, cameraInput, esphomeInput, integrationInput } from "@/lib/integrations/input";
import { createIntegration, getIntegration, listIntegrations, signInPath, summarize } from "@/lib/integrations/store";
import { restartHomepodSpotify } from "@/lib/integrations/homepod";
import { loadDevices } from "@/lib/integrations";
import { restart } from "@/lib/integrations/hub";
import { isAi } from "@/lib/integrations/types";

export async function GET() {
  await requireUser();
  return NextResponse.json({ integrations: (await listIntegrations()).map(summarize) });
}

// Adds an integration and checks it at once; a platform signed in on its own page (Shelly account, Spotify) answers
// with the sign-in address instead
export async function POST(req: NextRequest) {
  const user = await requireUser();
  const body = await req.json().catch(() => null);
  const parsed = integrationInput.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  // A camera by its address joins the others: the first makes the integration
  if (parsed.data.provider === "rtsp") {
    const input = cameraInput.safeParse(body);
    const made = input.success ? buildCamera(input.data) : input.error.issues[0]?.message ?? "Invalid input";
    if (typeof made === "string") return NextResponse.json({ error: made }, { status: 400 });
    try {
      const { id, camera } = await addCamera(made), i = (await getIntegration(id))!;
      await logAudit({ userEmail: user.email, action: "create", resource: "device", detail: `${i.name} · ${camera.name}`, ip: getClientIp(req) });
      restart(id);
      const { integration } = await loadDevices(i);
      return NextResponse.json({ id, number: i.number, integration, camera: camera.id, error: cameraProblem(id, camera.id) });
    } catch (err) { return NextResponse.json({ error: describeError(err) }, { status: 400 }); }
  }
  // And so does an ESPHome device
  if (parsed.data.provider === "esphome") {
    const input = esphomeInput.safeParse(body), made = input.success ? buildEsphome(input.data) : input.error.issues[0]?.message ?? "Invalid input";
    if (typeof made === "string") return NextResponse.json({ error: made }, { status: 400 });
    try {
      const { id, device } = await addEsphome(made), i = (await getIntegration(id))!;
      await logAudit({ userEmail: user.email, action: "create", resource: "device", detail: `${i.name} · ${device.name}`, ip: getClientIp(req) });
      restart(id);
      const { integration } = await loadDevices(i);
      return NextResponse.json({ id, number: i.number, integration, error: esphomeProblem(id, device.id) });
    } catch (err) { return NextResponse.json({ error: describeError(err) }, { status: 400 }); }
  }
  const config = await buildConfig(parsed.data);
  if (typeof config === "string") return NextResponse.json({ error: config }, { status: 400 });

  const id = await createIntegration(parsed.data.name, config);
  await logAudit({ userEmail: user.email, action: "create", resource: "integration", detail: `${config.provider}: ${parsed.data.name}`, ip: getClientIp(req) });
  if (config.provider === "spotify" && config.soloistKey) await restartHomepodSpotify();
  restart(id);   // its push connections and polling start
  const made = (await getIntegration(id))!, { number } = made;
  if (isAi(config.provider)) return NextResponse.json({ id, number });   // signed in on its page
  const signIn = signInPath(id, config);
  if (signIn) return NextResponse.json({ id, number, signIn });
  const { integration, error } = await loadDevices(made);
  return NextResponse.json({ id, number, integration, error });
}
