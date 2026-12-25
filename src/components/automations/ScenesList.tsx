"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Palette, Play, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ListTile } from "@/components/ui/inset-list";
import { pageTitle, smallCardGrid } from "@/lib/ui-conventions";
import { sceneIcon } from "@/lib/automations/scene-icons";
import type { Scene } from "@/lib/automations/scene-types";
import { runSavedScene } from "./scene-run";

const devicesIn = (s: Scene) => new Set(s.actions.map(a => `${a.integrationId}:${a.deviceId}`)).size;

// Automations → Scenes: one compact card per scene (the whole card opens its editor; Run sets it at once). A new scene is
// made empty and opens, as a flow does: its devices, and the AI chat, are in the scene itself
export function ScenesList({ scenes }: { scenes: Scene[] }) {
  const router = useRouter();
  const [running, setRunning] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);

  async function add() {
    setAdding(true);
    const res = await fetch("/api/automations/scenes", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: `Scene ${scenes.length + 1}`, icon: "sparkles", actions: [] }),
    }).catch(() => null);
    const json = await res?.json().catch(() => null) as { number?: number; error?: string } | null;
    if (res?.ok && json?.number) { router.push(`/user/automations/scenes/${json.number}`); return; }
    toast.error(json?.error ?? "Couldn't add the scene", { duration: 15000, closeButton: true });
    setAdding(false);
  }

  async function run(s: Scene) {
    setRunning(s.id);
    await runSavedScene(s.id, s.name);
    setRunning(null);
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className={pageTitle}>Scenes</h1>
        {scenes.length > 0 && <span className="text-sm text-muted-foreground max-sm:order-last max-sm:w-full">{scenes.length} scene{scenes.length === 1 ? "" : "s"}</span>}
        <Button onClick={add} loading={adding} aria-label="Add Scene" className="ml-auto max-sm:h-9 max-sm:w-9 max-sm:px-0">
          <Plus className="h-4 w-4 sm:mr-1.5" /><span className="max-sm:hidden">Add Scene</span>
        </Button>
      </div>
      {scenes.length ? (
        <div className={smallCardGrid}>
          {scenes.map(s => {
            const n = devicesIn(s);
            return (
              <div key={s.id} className="ui-card relative flex min-w-0 flex-col gap-3 rounded-xl border border-edge bg-card p-3 shadow-xs transition-colors hover:bg-accent/40">
                {/* Run on a line of its own, so the text has the card's width */}
                <div className="flex flex-1 gap-3 max-sm:flex-col sm:items-center">
                  <ListTile icon={sceneIcon(s.icon)} />
                  <span className="min-w-0 flex-1">
                    <Link href={`/user/automations/scenes/${s.number}`} className="block wrap-break-word font-semibold after:absolute after:inset-0 after:rounded-xl">{s.name}</Link>
                    <span className="block wrap-break-word text-xs text-muted-foreground sm:text-sm">{n} device{n === 1 ? "" : "s"}</span>
                  </span>
                </div>
                <Button size="sm" variant="outline" className="relative z-10 w-full" onClick={() => run(s)} loading={running === s.id} disabled={!s.actions.length}>
                  <Play className="h-4 w-4 mr-1.5" />Run
                </Button>
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyState icon={Palette} title="No scenes yet" description="A scene sets several devices at once: lights dimmed, blinds closed, the TV plug on." action={<Button onClick={add} loading={adding}><Plus className="h-4 w-4 mr-1.5" />Add Scene</Button>} />
      )}
    </>
  );
}
