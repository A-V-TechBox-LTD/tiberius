import { requireAdmin } from "@/lib/auth";
import { getWebappInfo } from "@/lib/webapp";
import { pageWrapper, pageInner } from "@/lib/ui-conventions";
import { PageHeader } from "@/components/ui/page-header";
import { NameSettings } from "@/components/settings/PhoneSettings";

export default async function NamePage() {
  const [, webapp] = await Promise.all([requireAdmin(), getWebappInfo()]);
  return (
    <div className={pageWrapper}>
      <div className={pageInner}>
        <PageHeader title="Name" />
        <NameSettings initial={{ name: webapp.name, title: webapp.title, tabTitle: webapp.tabTitle, icon: webapp.icon }} primaryColor={webapp.primaryColor} />
      </div>
    </div>
  );
}
