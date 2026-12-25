"use client";

import { Toaster } from "sonner";
import type { Theme } from "@/lib/design-themes";
import { useShownTheme } from "@/lib/theme-client";

// The toasts, in the colours of the page: they follow a theme chosen just now too. `initial` is the server's reading
export function AppToaster({ initial }: { initial: Theme }) {
  return <Toaster richColors position="top-right" theme={useShownTheme(initial)} mobileOffset={{ top: "calc(env(safe-area-inset-top) + 0.5rem)", left: "0.5rem", right: "0.5rem" }} />;
}
