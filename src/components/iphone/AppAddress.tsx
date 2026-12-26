"use client";

import { Button } from "@/components/ui/button";
import { tellApp, useInApp } from "@/lib/iphone-app";

// On the sign-in page, in the iPhone app only: the way back from a wrong address
export function AppAddress() {
  if (!useInApp()) return null;
  return <Button variant="ghost" className="mt-2 w-full" onClick={() => tellApp("settings")}>Change the address</Button>;
}
