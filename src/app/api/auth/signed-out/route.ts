import { NextRequest, NextResponse } from "next/server";
import { getBaseUrl } from "@/lib/base-url";

// Where an API route without a session leads (src/lib/api-auth.ts): the browser follows it with the same method, so what
// asked gets a 401 with a reason instead of the login page, which would look like a success. A link opened in the
// browser itself goes to the login page.
function answer(req: NextRequest) {
  if (req.method === "GET" && req.headers.get("accept")?.includes("text/html")) return NextResponse.redirect(`${getBaseUrl(req)}/login`);
  return NextResponse.json({ error: "You're signed out. Sign in again" }, { status: 401 });
}
export { answer as GET, answer as POST, answer as PUT, answer as PATCH, answer as DELETE };
