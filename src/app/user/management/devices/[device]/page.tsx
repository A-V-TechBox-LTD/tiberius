import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { integrations } from "@/lib/db/schema";
import { idOf } from "@/lib/numbers";
import { getIntegration, summarize } from "@/lib/integrations/store";
import { pageWrapper } from "@/lib/ui-conventions";
import { DevicePage } from "@/components/integrations/DevicePage";

export const dynamic = "force-dynamic";

// /user/management/devices/{integration's number}-{device id}: one device, read live
export default async function Page({ params }: { params: Promise<{ device: string }> }) {
  await requireUser();
  const raw = (await params).device;
  let segment = raw;
  try { segment = decodeURIComponent(raw); } catch { /* already plain */ }
  const dash = segment.indexOf("-");
  const integration = dash > 0 ? await getIntegration(await idOf(integrations, segment.slice(0, dash))) : null;
  if (!integration) notFound();
  const deviceId = segment.slice(dash + 1);
  return (
    <div className={pageWrapper}>
      <DevicePage key={`${integration.id}:${deviceId}`} integration={summarize(integration)} deviceId={deviceId} />
    </div>
  );
}
