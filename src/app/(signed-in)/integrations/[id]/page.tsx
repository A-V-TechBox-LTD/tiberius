import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { integrations } from "@/lib/db/schema";
import { idOf } from "@/lib/numbers";
import { getIntegration, summarize } from "@/lib/integrations/store";
import { pageWrapper } from "@/lib/ui-conventions";
import { isAiIntegration, savedAi } from "@/lib/integrations/ai";
import { isElevenLabs, savedElevenLabs } from "@/lib/integrations/elevenlabs";
import { ElevenLabsDetail } from "@/components/integrations/ElevenLabsDetail";
import { AiDetail } from "@/components/integrations/AiDetail";
import { IntegrationDetail } from "@/components/integrations/IntegrationDetail";

export const dynamic = "force-dynamic";

export default async function IntegrationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ signin?: string }> }) {
  await requireUser();
  const [{ id }, { signin }] = await Promise.all([params, searchParams]);
  const integration = await getIntegration(await idOf(integrations, id));
  if (!integration) notFound();
  return (
    // Full width: the device cards fill as many columns as fit
    <div className={pageWrapper}>
      {isAiIntegration(integration) ? <AiDetail key={integration.id} initial={await savedAi(integration)} />
        : isElevenLabs(integration) ? <ElevenLabsDetail key={integration.id} initial={await savedElevenLabs(integration)} />
        : <IntegrationDetail key={integration.id} initial={summarize(integration)} signin={signin === "ok" || signin === "failed" || signin === "address" ? signin : undefined} />}
    </div>
  );
}
