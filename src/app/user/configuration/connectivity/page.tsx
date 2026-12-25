import { Mail, Settings } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { pageWrapper, pageInner } from "@/lib/ui-conventions";
import { PageHeader } from "@/components/ui/page-header";
import { ListSection, ListRow, ListTile } from "@/components/ui/inset-list";
import { DesktopConnectivity } from "@/components/configuration/DesktopConnectivity";

// Microsoft 365 and Email Settings: a phone opens each as its own page, from md they are the tabs of one card
export default async function ConnectivityPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const [, { tab }] = await Promise.all([requireAdmin(), searchParams]);
  return (
    <div className={pageWrapper}>
      <div className={pageInner}>
        <PageHeader title="Connectivity" />
        <div className="md:hidden">
          <ListSection>
            <ListRow href="/user/configuration/connectivity/m365" label="Microsoft 365" media={<ListTile icon={Settings} />} />
            <ListRow href="/user/configuration/connectivity/email" label="Email Settings" media={<ListTile icon={Mail} />} />
          </ListSection>
        </div>
        <div className="max-md:hidden">
          <DesktopConnectivity tab={tab} />
        </div>
      </div>
    </div>
  );
}
