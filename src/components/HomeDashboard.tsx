"use client";

import Link from "next/link";
import { Pencil } from "lucide-react";
import { buttonVariants } from "@/components/ui/button-variants";
import { Kiosk, type KioskState } from "@/components/dashboards/Kiosk";
import { HomePicker, type HomeChoice } from "@/components/HomePicker";
import { pageTitle } from "@/lib/ui-conventions";
import { cn } from "@/lib/utils";

// Home as one of the dashboards, live and working as on a wall screen
export function HomeDashboard({ choice, token, initial }: { choice: HomeChoice; token: string; initial: KioskState }) {
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className={cn(pageTitle, "mr-auto")}>Home</h1>
        <Link href={`/user/management/dashboards/${choice.current!.number}`} className={buttonVariants({ variant: "outline" })}><Pencil className="mr-1.5 h-4 w-4" />Edit</Link>
        <HomePicker {...choice} />
      </div>
      <Kiosk key={token} token={token} initial={initial} embedded />
    </>
  );
}
