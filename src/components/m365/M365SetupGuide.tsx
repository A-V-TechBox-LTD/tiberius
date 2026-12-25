"use client";

// Desktop: the Setup Guide button and dialog in the Microsoft 365 tab (a phone opens /user/configuration/connectivity/m365/setup-guide)
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { M365SetupSteps } from "@/components/m365/M365SetupSteps";

export function M365SetupGuide() {
  return (
    <Dialog>
      <DialogTrigger asChild><Button variant="outline" size="sm">Setup Guide</Button></DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Entra ID app registration</DialogTitle>
          <p className="text-sm text-brand font-medium">Setup guide — takes about 5 minutes</p>
        </DialogHeader>
        <BrowserSetupSteps />
      </DialogContent>
    </Dialog>
  );
}

// Reads window only when rendered, which is inside the open dialog in the browser (a prop built in M365SetupGuide
// would be evaluated during server rendering and fail)
function BrowserSetupSteps() {
  return <M365SetupSteps redirectUri={`${window.location.origin}/api/o365/callback`} />;
}
