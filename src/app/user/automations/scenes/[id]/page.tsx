import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getTalk } from "@/lib/ai-chat/talks";
import { scenes } from "@/lib/db/schema";
import { idOf } from "@/lib/numbers";
import { connectedAis } from "@/lib/integrations/ai";
import { getScene } from "@/lib/automations/scenes";
import { SceneEditor } from "@/components/automations/SceneEditor";

export const dynamic = "force-dynamic";

export default async function ScenePage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const scene = await getScene(await idOf(scenes, (await params).id));
  if (!scene) notFound();
  const [said, ais] = await Promise.all([getTalk("scene", scene.id), connectedAis()]);
  return <SceneEditor key={scene.id} version={JSON.stringify([scene.name, scene.icon, scene.actions, said.length, said.at(-1)?.text])} scene={scene} said={said} ais={ais} />;
}
