"use client";

import { useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AlertCircle } from "lucide-react";

const ERROR_MESSAGES: Record<string, string> = {
  auth_failed: "Authentication failed. Please try again.",
  m365_off: "Sign in with Microsoft is turned off on this webapp.",
  m365_not_configured: "Microsoft 365 is not configured on this webapp.",
  token_failed: "Could not authenticate with Microsoft.",
  invalid_token: "Invalid authentication response.",
  not_provisioned: "Your account has not been added to this webapp.",
  disabled: "Your account has been disabled.",
  no_access: "Your account does not have access to this webapp. Ask an administrator to grant you User or Administrator permission.",
  no_group: "Your account exists but has no permission group assigned. Ask an administrator to assign you to a group.",
};

function MicrosoftLogo() {
  return (
    <svg viewBox="0 0 21 21" className="h-4 w-4 shrink-0" aria-hidden="true">
      <rect x="1" y="1" width="9" height="9" fill="#f25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
      <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
      <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
    </svg>
  );
}

// localLogin: the username/password form; microsoftLogin: the Microsoft button. The page always passes at least one.
export function LoginForm({ localLogin, microsoftLogin }: { localLogin: boolean; microsoftLogin: boolean }) {
  const searchParams = useSearchParams();
  const dashboard = searchParams.get("dashboard") ?? undefined;
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const error = searchParams.get("error");
  const errorBanner = error && (ERROR_MESSAGES[error] ?? "Login failed");
  useEffect(() => { if (errorBanner) toast.error(errorBanner); }, [errorBanner]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, dashboard }),
      });
      const data = await res.json();
      if (data.azureLogin) {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- an API route that leads to Microsoft, not a page
        window.location.assign(`/api/auth/azure?${new URLSearchParams({ email: username, ...(dashboard ? { dashboard } : {}) })}`);
        return;
      }
      if (!res.ok) { toast.error(data.error ?? "Login failed"); return; }
      window.location.assign(data.redirect ?? "/");
    } catch {
      toast.error("Network error");
    } finally {
      setLoading(false);
    }
  }

  const microsoftButton = (
    <Button type="button" variant="outline" className="w-full gap-2" asChild>
      <a href={`/api/auth/azure${dashboard ? `?${new URLSearchParams({ dashboard })}` : ""}`}><MicrosoftLogo />Sign in with Microsoft</a>
    </Button>
  );
  const banner = errorBanner && (
    <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/8 px-3 py-2.5 text-sm text-destructive">
      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
      <span>{errorBanner}</span>
    </div>
  );

  // No enabled local account: Microsoft is the only way in
  if (!localLogin) return <div className="flex flex-col gap-4">{banner}{microsoftButton}</div>;

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      {banner}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="username">Username</Label>
        <Input id="username" type="text" required value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="password">Password</Label>
        <Input id="password" type="password" value={password} onChange={e => setPassword(e.target.value)} />
      </div>
      <Button type="submit" className="w-full" loading={loading}>
        Sign in
      </Button>
      {microsoftLogin && (
        <>
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" />
          </div>
          {microsoftButton}
        </>
      )}
    </form>
  );
}
