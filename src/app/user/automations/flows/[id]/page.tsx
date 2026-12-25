import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getTalk } from "@/lib/ai-chat/talks";
import { flows } from "@/lib/db/schema";
import { idOf } from "@/lib/numbers";
import { connectedAis } from "@/lib/integrations/ai";
import { flowRuns, getFlow } from "@/lib/automations/flows";
import { FlowEditor } from "@/components/automations/FlowEditor";

export const dynamic = "force-dynamic";

// The editor fills the page below the shell's bars (no page padding: the canvas is the page)
export default async function FlowPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const flow = await getFlow(await idOf(flows, (await params).id));
  if (!flow) notFound();
  const [said, ais, runs] = await Promise.all([getTalk("flow", flow.id), connectedAis(), flowRuns(flow.id)]);
  return <FlowEditor key={flow.id} version={JSON.stringify([flow.name, flow.enabled, flow.graph, said.length, said.at(-1)?.text])} initial={flow} initialRuns={runs} said={said} ais={ais} />;
}
