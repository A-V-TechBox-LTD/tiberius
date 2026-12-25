import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { hasUserAreaSession } from "@/lib/auth";

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { BrandMark } from "@/components/BrandMark";
import { getWebappInfo } from "@/lib/webapp";
import { isLocalLoginAvailable, isMicrosoftLoginAvailable } from "@/lib/microsoft-login";
import { openDashboards } from "@/lib/dashboards/access";
import { OpenDashboards } from "./OpenDashboards";
import { afterLogin } from "@/lib/after-login";
import { LoginForm } from "./LoginForm";
import { Spinner } from "@/components/ui/spinner";

// Rendered on the server so the name, icon and Microsoft button are right on first paint. Anyone already signed in
// (user or admin) goes to the User Area, like every login. A screen on the internal network gets the dashboards instead of
// the form. `dashboard`: the number of the one that asked for the sign-in, opened after it
export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  if (await hasUserAreaSession()) redirect(afterLogin(query.dashboard));
  const dashboards = Object.keys(query).length ? null : await openDashboards(await headers());
  const [webapp, microsoftLogin, localAccounts] = await Promise.all([getWebappInfo(), isMicrosoftLoginAvailable(), isLocalLoginAvailable()]);
  const localLogin = localAccounts || !microsoftLogin;
  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-12">
      <Card className="w-full max-w-sm animate-fade-in">
        <CardHeader className="items-center text-center">
          <BrandMark icon={webapp.icon} name={webapp.name} primaryColor={webapp.primaryColor} className="mb-2 h-12 w-12" />
          <CardTitle className="text-xl">{webapp.name}</CardTitle>
          <CardDescription>{dashboards ? "Dashboards" : "Sign in to your account"}</CardDescription>
        </CardHeader>
        <CardContent className="pt-0 sm:pt-0">
          {dashboards ? <OpenDashboards dashboards={dashboards} /> : <Suspense fallback={<div className="flex justify-center py-4"><Spinner className="h-5 w-5 text-muted-foreground" /></div>}>
            <LoginForm localLogin={localLogin} microsoftLogin={microsoftLogin} />
          </Suspense>}
        </CardContent>
      </Card>
    </div>
  );
}
