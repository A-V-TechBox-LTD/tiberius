import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { loadAllDevices } from "@/lib/integrations";

export const dynamic = "force-dynamic";

// Every integration's devices, read live and in parallel
export async function GET() {
  await requireUser();
  return NextResponse.json({ groups: await loadAllDevices() });
}
