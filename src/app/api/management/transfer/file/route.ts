import { NextRequest } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { exportFile } from "@/lib/transfer/export";
import { KINDS, type Taken } from "@/lib/transfer/file";

// The export, as a file: ?zones=1,2&flows=3…
export async function GET(req: NextRequest) {
  const user = await requireUser();
  const take = Object.fromEntries(KINDS.map(k => [k, (req.nextUrl.searchParams.get(k) ?? "").split(",").map(Number).filter(n => n > 0)])) as Taken;
  const file = await exportFile(take);
  const count = KINDS.map(k => file[k].length && `${file[k].length} ${k}`).filter(Boolean).join(", ");
  await logAudit({ userEmail: user.email, action: "export", resource: "setup", detail: count, ip: getClientIp(req) });
  return new Response(JSON.stringify(file, null, 2), {
    headers: { "Content-Type": "application/json", "Content-Disposition": 'attachment; filename="tiberius.json"', "Cache-Control": "no-store" },
  });
}
