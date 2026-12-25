"use client";

import { toast } from "sonner";

// Runs a saved scene; one toast with what failed (each device's own error)
export async function runSavedScene(id: number, name: string) {
  const res = await fetch(`/api/automations/scenes/${id}/run`, { method: "POST" }).catch(() => null);
  const json = await res?.json().catch(() => null) as { failed?: string[]; error?: string } | null;
  if (!res?.ok || !json) { toast.error(json?.error ?? `${name}: didn't run`, { duration: 15000, closeButton: true }); return false; }
  if (json.failed?.length) { toast.error(`${name}: ${json.failed.join(" · ")}`, { duration: 15000, closeButton: true }); return false; }
  toast.success(`${name}: done`);
  return true;
}
