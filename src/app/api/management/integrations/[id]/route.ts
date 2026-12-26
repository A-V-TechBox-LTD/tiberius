import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { accountOf, buildConfig, integrationInput } from "@/lib/integrations/input";
import { deleteIntegration, getIntegration, listIntegrations, setIntegrationStatus, signInPath, summarize, updateIntegration } from "@/lib/integrations/store";
import { forgetLinks } from "@/lib/integrations/links";
import { restartHomepodSpotify } from "@/lib/integrations/homepod";
import { aiEnded, aiModels, effortFor, isAiIntegration, isSignedIn, revokeAi, saveAi, savedAi, usedNow } from "@/lib/integrations/ai";
import { chooseSpeech, isElevenLabs, savedElevenLabs } from "@/lib/integrations/elevenlabs";
import { EFFORTS } from "@/lib/integrations/types";
import { SignInEnded, describeError } from "@/lib/errors";
import { loadDevices } from "@/lib/integrations";
import { forget, restart, renumber } from "@/lib/integrations/hub";
import { forgetSamples } from "@/lib/dashboards/samples";

type Ctx = { params: Promise<{ id: string }> };

async function find(ctx: Ctx) {
  const id = Number((await ctx.params).id);
  return Number.isInteger(id) && id > 0 ? getIntegration(id) : null;
}

export async function GET(_req: NextRequest, ctx: Ctx) {
  await requireUser();
  const i = await find(ctx);
  if (!i) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ integration: summarize(i) });
}

// Name and credentials; saved credentials are checked straight away
export async function PUT(req: NextRequest, ctx: Ctx) {
  const user = await requireUser();
  const i = await find(ctx);
  if (!i) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = integrationInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success || parsed.data.provider !== i.config.provider) return NextResponse.json({ error: parsed.error?.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  const config = await buildConfig(parsed.data, i.config);
  if (typeof config === "string") return NextResponse.json({ error: config }, { status: 400 });

  await updateIntegration(i.id, { name: parsed.data.name, config });
  // Another account (or another way into it): what was learned about the old one's devices is dropped
  if (accountOf(i.config) !== accountOf(config)) await forgetLinks(i.id);
  await logAudit({ userEmail: user.email, action: "update", resource: "integration", detail: `${config.provider}: ${parsed.data.name}`, ip: getClientIp(req) });
  if (config.provider === "spotify" && i.config.provider === "spotify" && config.soloistKey !== i.config.soloistKey) await restartHomepodSpotify();
  restart(i.id);   // connections start again with the new settings
  const updated = (await getIntegration(i.id))!;
  const signIn = signInPath(i.id, config);
  if (signIn) return NextResponse.json({ integration: summarize(updated), signIn });
  return NextResponse.json(isAiIntegration(updated) ? await savedAi(updated) : await loadDevices(updated));   // an AI's form has only its name
}

// ElevenLabs: the voice, the language and who thinks. An AI integration's model, one of those its account can use, and how much it thinks ("": as its maker sets it)
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const user = await requireUser();
  const i = await find(ctx);
  if (i && isElevenLabs(i)) {
    const did = await chooseSpeech(i, await req.json().catch(() => null));
    if (!did) return NextResponse.json({ error: "This can't be chosen any more. Press Check" }, { status: 400 });
    await logAudit({ userEmail: user.email, action: "update", resource: "integration", detail: `elevenlabs: ${i.name}, ${did}`, ip: getClientIp(req) });
    return NextResponse.json(await savedElevenLabs(i));
  }
  if (!i || !isAiIntegration(i)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { model: wanted = i.config.model, effort = i.config.effort } = (await req.json().catch(() => null) ?? {}) as { model?: string; effort?: string };
  try {
    const known = isSignedIn(i.config) ? i.config.models : undefined;
    const model = (known ?? await aiModels(i)).find(m => m.value === wanted);
    if (!model) return NextResponse.json({ error: "This model isn't available" }, { status: 400 });
    const used = effortFor(model, effort);
    await saveAi(i, { model: model.value, modelLabel: model.label, effort: used });
    if (!known || i.status === "connected") await setIntegrationStatus(i.id, "connected", usedNow(i, model), !known);
    await logAudit({ userEmail: user.email, action: "update", resource: "integration", detail: `${i.config.provider}: ${i.name}, model ${model.label}${used ? `, effort ${EFFORTS[used]}` : ""}`, ip: getClientIp(req) });
  } catch (err) {
    if (err instanceof SignInEnded) await aiEnded(i, err);
    return NextResponse.json({ error: describeError(err) }, { status: 424 });
  }
  return NextResponse.json({ integration: summarize((await getIntegration(i.id))!) });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const user = await requireUser();
  const i = await find(ctx);
  if (!i) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (isAiIntegration(i)) await revokeAi(i);
  forget(i.id);
  await deleteIntegration(i.id);
  await forgetSamples(i.id);
  renumber(await listIntegrations());
  await logAudit({ userEmail: user.email, action: "delete", resource: "integration", detail: `${i.config.provider}: ${i.name}`, ip: getClientIp(req) });
  return NextResponse.json({ ok: true });
}
