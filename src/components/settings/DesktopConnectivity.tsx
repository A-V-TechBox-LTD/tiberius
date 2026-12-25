"use client";

import { DesktopEmail } from "@/components/email/DesktopEmail";
import { DesktopM365 } from "@/components/m365/DesktopM365";
import { TabCard } from "@/components/ui/tab-card";

export function DesktopConnectivity({ tab }: { tab?: string }) {
  return (
    <TabCard tab={tab} tabs={[
      { value: "m365", label: "Microsoft 365", content: <DesktopM365 /> },
      { value: "email", label: "Email Settings", content: <DesktopEmail /> },
    ]} />
  );
}
