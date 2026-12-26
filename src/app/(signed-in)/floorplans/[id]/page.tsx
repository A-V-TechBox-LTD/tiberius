import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { floorplans } from "@/lib/db/schema";
import { idOf } from "@/lib/numbers";
import { getFloorplan, planVersion } from "@/lib/floorplan/store";
import { getTalk } from "@/lib/ai-chat/talks";
import { connectedAis } from "@/lib/integrations/ai";
import { FloorplanPage } from "@/components/floorplan/FloorplanPage";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const plan = await getFloorplan(await idOf(floorplans, (await params).id));
  if (!plan) notFound();
  const version = planVersion(plan.name, plan), [said, ais] = await Promise.all([getTalk("floorplan", plan.id), connectedAis()]);
  // Changed elsewhere, or reopened with Back: the page starts again from what is saved now
  return <FloorplanPage key={`${plan.id} ${version}`} initial={{ plan, version }} said={said} ais={ais} />;
}
