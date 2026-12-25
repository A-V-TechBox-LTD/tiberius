import { headers } from "next/headers";
import { requireAdmin } from "@/lib/auth";
import { getBaseUrl } from "@/lib/base-url";
import { pageWrapper, pageInner } from "@/lib/ui-conventions";
import { PageHeader } from "@/components/ui/page-header";
import { ListSection } from "@/components/ui/inset-list";
import { RedirectUriRows } from "@/components/m365/PhoneM365";
import { M365SetupSteps } from "@/components/m365/M365SetupSteps";

// The app registration guide as a page (a phone's Setup Guide row; desktop shows it in a dialog)
export default async function M365SetupGuidePage() {
  const [, h] = await Promise.all([requireAdmin(), headers()]);
  const redirectUri = `${getBaseUrl({ headers: h })}/api/o365/callback`;
  return (
    <div className={pageWrapper}>
      <div className={pageInner}>
        <PageHeader title="Setup Guide" description="Entra ID app registration, about 5 minutes." />
        <RedirectUriRows redirectUri={redirectUri} />
        <ListSection header="Steps">
          <div className="p-4"><M365SetupSteps redirectUri={redirectUri} /></div>
        </ListSection>
      </div>
    </div>
  );
}
