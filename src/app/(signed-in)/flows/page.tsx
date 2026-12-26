import { requireUser } from "@/lib/auth";
import { listFlows } from "@/lib/automations/flows";
import { FlowsList } from "@/components/automations/FlowsList";

export const dynamic = "force-dynamic";

export default async function FlowsPage() {
  await requireUser();
  return <FlowsList flows={await listFlows()} />;
}
