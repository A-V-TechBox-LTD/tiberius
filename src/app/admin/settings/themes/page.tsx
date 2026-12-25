import { cookies } from "next/headers";
import { requireAdmin } from "@/lib/auth";
import { getWebappInfo } from "@/lib/webapp";
import { shownTheme } from "@/lib/user-theme";
import { pageWrapper, pageInner } from "@/lib/ui-conventions";
import { PageHeader } from "@/components/ui/page-header";
import { ThemeSettings } from "@/components/settings/ThemeSettings";

export default async function ThemePage() {
  const [, webapp, cookieStore] = await Promise.all([requireAdmin(), getWebappInfo(), cookies()]);
  const { design, glass } = await shownTheme(cookieStore);
  return (
    <div className={pageWrapper}>
      <div className={pageInner}>
        <PageHeader title="Themes" />
        <ThemeSettings initial={{ designTheme: design, glass, colours: webapp.colours, ownColours: webapp.ownColours }} />
      </div>
    </div>
  );
}
