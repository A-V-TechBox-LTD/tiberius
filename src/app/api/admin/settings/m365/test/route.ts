import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { getGraphToken } from "@/lib/entra-graph";
import { describeError } from "@/lib/errors";

export async function POST() {
  await requireAdmin();
  try {
    await getGraphToken();
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = describeError(err);
    console.error(`[m365-test] ${message}`);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
