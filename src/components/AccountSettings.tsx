import { ShieldCheck, Sparkles, UserRound } from "lucide-react";
import { requireAdmin, requireUser, type Area } from "@/lib/auth";
import { pageWrapper } from "@/lib/ui-conventions";
import { PageHeader } from "@/components/ui/page-header";
import { Avatar } from "@/components/BrandMark";
import { ListSection, ListRow, ListTile } from "@/components/ui/inset-list";
import { LogoutRow } from "@/components/LogoutRow";

// The account page (/admin/account, /user/account), a phone's Account tab: what the desktop account menu offers, so who is
// signed in, What's New and the other area (admin sessions), and Log out
export async function AccountSettings({ area }: { area: Area }) {
  const user = area === "admin" ? { ...(await requireAdmin()), area } : await requireUser();
  const name = user.displayName || user.email;
  const other = area === "admin"
    ? { href: "/user", label: "User Area", icon: UserRound }
    : { href: "/admin/system", label: "Admin Area", icon: ShieldCheck };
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
      {user.area === "admin" && (
        <ListSection>
          {[{ href: "/admin/whats-new", label: "What's New", icon: Sparkles }, other].map(item => (
            <ListRow key={item.href} href={item.href} label={item.label} media={<ListTile icon={item.icon} />} />
          ))}
        </ListSection>
      )}
      <LogoutRow />
    </div>
  );
}
