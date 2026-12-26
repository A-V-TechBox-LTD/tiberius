"use client";

import { Smartphone } from "lucide-react";
import { ListRow, ListSection, ListTile } from "@/components/ui/inset-list";
import { tellApp, useInApp } from "@/lib/iphone-app";

// On the Account page, in the iPhone app only: its addresses, Face ID, arriving and leaving
export function AppSettingsRow() {
  if (!useInApp()) return null;
  return <ListSection><ListRow label="App settings" chevron onClick={() => tellApp("settings")} media={<ListTile icon={Smartphone} />} /></ListSection>;
}
