import { cookies } from "next/headers";
import { requireUser } from "@/lib/auth";
import { pageWrapper } from "@/lib/ui-conventions";
import { shownTheme } from "@/lib/user-theme";
import { getWebappInfo } from "@/lib/webapp";
import { SettingsPage } from "@/components/configuration/SettingsPage";
import { ThemeSettings } from "@/components/configuration/ThemeSettings";

export default async function Page() {
  const [user, webapp, jar] = await Promise.all([requireUser(), getWebappInfo(), cookies()]);
  const { theme, design, glass } = await shownTheme(jar);
  return (
    <div className={pageWrapper}>
      <SettingsPage tab="Visual" admin={user.isAdmin}>
        <ThemeSettings admin={user.isAdmin} initial={{ mode: glass[design].dark ? "dark" : theme, design, glass, colours: webapp.colours, ownColours: webapp.ownColours }} />
      </SettingsPage>
    </div>
  );
}
