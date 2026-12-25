import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { getSetting } from "@/lib/encryption";
import nodemailer from "nodemailer";
import { describeError } from "@/lib/errors";

// Connects and signs in to the saved server; no email is sent
export async function POST() {
  await requireAdmin();
  const host = await getSetting("smtp_host");
  const port = await getSetting("smtp_port");
  const ssl = await getSetting("smtp_ssl");
  const user = await getSetting("smtp_user");
  const password = await getSetting("smtp_password");
  const fromEmail = await getSetting("smtp_fromEmail");

  if (!host || !fromEmail) return NextResponse.json({ error: "SMTP not configured" }, { status: 400 });

  const transporter = nodemailer.createTransport({
    host,
    port: Number(port ?? 587),
    secure: ssl === "true",
    auth: user && password ? { user, pass: password } : undefined,
  });

  try {
    await transporter.verify();
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = describeError(err);
    console.error(`[smtp-test] ${message}`);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
