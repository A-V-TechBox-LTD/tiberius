import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { flowCatalog } from "@/lib/automations/catalog";

export const dynamic = "force-dynamic";

// What the flow editor offers: every device with the values it can watch, check or set; scenes, areas and flows
export async function GET() {
  await requireUser();
  return NextResponse.json(await flowCatalog());
}
