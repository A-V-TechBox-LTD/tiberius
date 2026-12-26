import { requireUser } from "@/lib/auth";
import { getFloorplan, planVersion } from "@/lib/floorplan/store";
import { FloorplanPage } from "@/components/floorplan/FloorplanPage";

export const dynamic = "force-dynamic";

export default async function Page() {
  await requireUser();
  const plan = await getFloorplan(), version = planVersion(plan);
  // Changed elsewhere, or reopened with Back: the page starts again from what is saved now
  return <FloorplanPage key={version} initial={{ plan, version }} />;
}
