import { getSetting } from "@/lib/encryption";
import { APP_NAME } from "@/lib/webapp-shared";

// An email through the server in Email Settings; false: none is set up, or it is turned off there
export async function sendMail(to: string, subject: string, lines: string[]): Promise<boolean> {
  const [enabled, host, port, ssl, user, pass, fromName, fromEmail] = await Promise.all(["enabled", "host", "port", "ssl", "user", "password", "fromName", "fromEmail"].map(k => getSetting(`smtp_${k}`)));
  if (enabled === "false" || !host || !fromEmail) return false;
  const nodemailer = await import("nodemailer");
  const transporter = nodemailer.default.createTransport({ host, port: Number(port || 587), secure: ssl === "true", auth: user && pass ? { user, pass } : undefined });
  await transporter.sendMail({ from: { name: fromName || APP_NAME, address: fromEmail }, to, subject, text: lines.join("\n") });
  return true;
}
