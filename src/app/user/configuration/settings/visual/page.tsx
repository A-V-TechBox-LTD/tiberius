import { cookies } from "next/headers";
import { requireUser } from "@/lib/auth";
import { pageWrapper } from "@/lib/ui-conventions";
import { shownTheme } from "@/lib/user-theme";
import { SettingsHeader } from "@/components/configuration/SettingsHeader";
import { VisualSettings } from "@/components/configuration/VisualSettings";

export default async function Page() {
  await requireUser();
  const { theme, design, glass } = await shownTheme(await cookies());
  return (
    <div className={pageWrapper}>
      <SettingsHeader tab="Visual" />
      <VisualSettings initial={glass[design].dark ? "dark" : theme} />
    </div>
  );
}
