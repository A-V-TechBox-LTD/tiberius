"use client";

// The three steps of the app registration: in the desktop Setup Guide dialog and on the phone's Setup Guide page.
// redirectUri is this site's /api/o365/callback.
import { toast } from "sonner";
import { Copy, ExternalLink } from "lucide-react";
import { copyText } from "@/lib/copy";

export const copyRedirectUri = async (uri: string) => { if (await copyText(uri)) toast.success("Copied"); else toast.error("Couldn't copy. Select the address and copy it."); };

export function M365SetupSteps({ redirectUri }: { redirectUri: string }) {
  return (
    <div className="space-y-4 text-sm">
      {[
        {
          n: 1,
          title: "Create the App Registration",
          body: (
            <div className="space-y-2">
              <p>In the <strong>Microsoft Entra admin center</strong>, go to <strong>Entra ID → App registrations → New registration</strong>.</p>
              <ul className="space-y-1 pl-2">
                <li><span className="text-muted-foreground">· </span><strong>Name:</strong> your app name</li>
                <li><span className="text-muted-foreground">· </span><strong>Supported account types:</strong> Any Microsoft Entra ID tenant + Personal Microsoft accounts</li>
                <li className="flex flex-wrap items-center gap-1.5">
                  <span className="text-muted-foreground">· </span><strong>Redirect URI:</strong>
                  <span className="text-muted-foreground">Web →</span>
                  <code className="bg-muted px-1.5 py-0.5 rounded text-xs break-all">{redirectUri}</code>
                  <button
                    type="button"
                    className="shrink-0 p-1 rounded hover:bg-accent"
                    onClick={() => copyRedirectUri(redirectUri)}
                    title="Copy"
                  >
                    <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                  </button>
                </li>
              </ul>
              <a href="https://entra.microsoft.com" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand font-medium hover:underline">
                Open the Entra admin center <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          ),
        },
        {
          n: 2,
          title: "Copy IDs & Grant API Permissions",
          body: (
            <div className="space-y-2">
              <p>From the app&apos;s <strong>Overview</strong> page, copy the <strong>Application (client) ID</strong> and <strong>Directory (tenant) ID</strong> and paste them in the form.</p>
              <p>Then go to <strong>API permissions → Add a permission → Microsoft Graph → Application permissions</strong>, and add <code className="bg-muted px-1 py-0.5 rounded text-xs">User.Read.All</code> (people) and <code className="bg-muted px-1 py-0.5 rounded text-xs">GroupMember.Read.All</code> (groups and who is in them). Finally, click <strong>Grant admin consent</strong>.</p>
            </div>
          ),
        },
        {
          n: 3,
          title: "Create a Client Secret",
          body: (
            <div className="space-y-2">
              <p>Go to <strong>Certificates &amp; secrets → Client secrets → New client secret</strong>.</p>
              <ul className="space-y-1 pl-2">
                <li><span className="text-muted-foreground">· </span><strong>Description:</strong> your app name</li>
                <li><span className="text-muted-foreground">· </span><strong>Expires:</strong> 730 days</li>
              </ul>
              <p>Copy the <strong>Value</strong> (not the Secret ID) and paste it in the form. <span className="text-destructive font-medium">The value is only shown once.</span></p>
            </div>
          ),
        },
      ].map(({ n, title, body }) => (
        <div key={n} className="flex gap-3">
          <span className="shrink-0 flex items-center justify-center h-6 w-6 rounded-full bg-primary text-primary-foreground text-xs font-bold mt-0.5">{n}</span>
          <div className="space-y-1.5">
            <p className="font-semibold">{title}</p>
            {body}
          </div>
        </div>
      ))}
    </div>
  );
}
