import { Sparkles } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { pageWrapper } from "@/lib/ui-conventions";
import { PageHeader } from "@/components/ui/page-header";
import { Avatar } from "@/components/BrandMark";
import { ListSection, ListRow, ListTile } from "@/components/ui/inset-list";
import { AppSettingsRow } from "@/components/iphone/AppSettingsRow";
import { LogoutRow } from "@/components/LogoutRow";

// A phone's Account tab: what the desktop account menu offers, so who is signed in, What's New (administrators), the iPhone app's own settings and Log out
export default async function Page() {
  const user = await requireUser();
  const name = user.displayName || user.email;
  return (
    <div className={pageWrapper}>
      <PageHeader oneLine title="Account" description="Who is signed in." />
      <ListSection>
        <ListRow
          label={<span className="text-lg font-semibold">{name}</span>}
          sublabel={user.displayName ? user.email : undefined}
          media={<Avatar name={name} className="my-1 h-14 w-14 text-lg" />}
        />
      </ListSection>
      {user.isAdmin && <ListSection><ListRow href="/whats-new" label="What's New" media={<ListTile icon={Sparkles} />} /></ListSection>}
      <AppSettingsRow />
      <LogoutRow />
    </div>
  );
}
