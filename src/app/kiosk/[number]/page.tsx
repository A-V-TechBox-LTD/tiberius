import { cache } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { mayOpen, opensFreely } from "@/lib/dashboards/access";
import { dashboardByNumber, listDashboards } from "@/lib/dashboards/store";
import { kioskState } from "@/lib/dashboards/kiosk";
import { Kiosk } from "@/components/dashboards/Kiosk";
import { WaitingScreen } from "@/components/dashboards/WaitingScreen";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ number: string }> };

// Read once for the title and the page
const find = cache(async (number: string) => await mayOpen(await headers()) ? dashboardByNumber(number) : null);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const d = await find((await params).number);
  return { title: d?.name ?? "Dashboard", robots: { index: false, follow: false } };
}

// A dashboard on a wall screen, by its number (/kiosk/1): without signing in at a local address on the internal network,
// after signing in anywhere else
export default async function KioskPage({ params }: Props) {
  const { number } = await params;
  if (!/^[1-9]\d{0,5}$/.test(number)) notFound();
  if (!await mayOpen(await headers())) redirect(`/login?dashboard=${number}`);
  const d = await find(number);
  if (d) return <Kiosk key={d.token} token={d.token} initial={await kioskState(d)} />;
  // Tiberius was just set up again: the screen waits for its dashboard. Else the login page lists the dashboards there are
  if (opensFreely(await headers()) && !(await listDashboards()).length) return <WaitingScreen />;
  redirect("/login");
}
