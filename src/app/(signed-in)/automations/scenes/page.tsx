import { requireUser } from "@/lib/auth";
import { listScenes } from "@/lib/automations/scenes";
import { pageWrapper } from "@/lib/ui-conventions";
import { ScenesList } from "@/components/automations/ScenesList";

export const dynamic = "force-dynamic";

export default async function ScenesPage() {
  await requireUser();
  return (
    <div className={pageWrapper}>
      <ScenesList scenes={await listScenes()} />
    </div>
  );
}
