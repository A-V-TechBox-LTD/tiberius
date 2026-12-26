import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { floorplans } from "@/lib/db/schema";
import { idOf } from "@/lib/numbers";
import { getFloorplan, planVersion } from "@/lib/floorplan/store";
import { FloorplanPage } from "@/components/floorplan/FloorplanPage";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const plan = await getFloorplan(await idOf(floorplans, (await params).id));
  if (!plan) notFound();
  const version = planVersion(plan.name, plan);
  // Changed elsewhere, or reopened with Back: the page starts again from what is saved now
  return <FloorplanPage key={`${plan.id} ${version}`} initial={{ plan, version }} />;
}
