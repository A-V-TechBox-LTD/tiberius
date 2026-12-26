import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { rememberOrigin } from "@/lib/notifications/push";
import { getBaseUrl } from "@/lib/base-url";
import { getClientIp } from "@/lib/client-ip";
import { describeError } from "@/lib/errors";
import { importFile, preview, readFile } from "@/lib/transfer/import";

const MOST = 100 * 1024 * 1024;
const ids = z.array(z.number().int().positive()).max(2000);
const body = z.object({ file: z.unknown(), take: z.object({ zones: ids, areas: ids, scenes: ids, flows: ids, dashboards: ids, floorplans: ids }).optional() });

// An exported file: what is in it and what is here already; with `take`, imports those
export async function POST(req: NextRequest) {
  const user = await requireUser();
  if (Number(req.headers.get("content-length") ?? 0) > MOST) return NextResponse.json({ error: "The file is larger than 100 MB" }, { status: 413 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const file = readFile(parsed.data.file);
  if (typeof file === "string") return NextResponse.json({ error: file }, { status: 400 });
  if (!parsed.data.take) return NextResponse.json(await preview(file));
  try {
    const done = await importFile(file, parsed.data.take);
    await rememberOrigin(getBaseUrl(req)).catch(err => console.error(`[transfer] address not kept: ${describeError(err)}`));
    await logAudit({ userEmail: user.email, action: "import", resource: "setup", detail: `${done.imported} imported${done.replaced ? `, ${done.replaced} of them replaced` : ""}`, ip: getClientIp(req) });
    return NextResponse.json(done);
  } catch (err) {
    console.error(`[transfer] import: ${describeError(err)}`);
    return NextResponse.json({ error: `Nothing was imported: ${describeError(err)}` }, { status: 500 });
  }
}
