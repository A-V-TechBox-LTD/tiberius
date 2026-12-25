import { getSetting, getEnvOverride, getEnvVarName } from "./encryption";

// Settings → Email (SMTP) as the pages and the API see it; `env` names the environment variable that locks a field, if any
export interface EmailSettings {
  enabled: boolean; host: string; port: string; ssl: boolean; user: string; fromName: string; fromEmail: string; passwordSet: boolean;
  env: Partial<Record<"enabled" | "host" | "port" | "ssl" | "user" | "password" | "fromName" | "fromEmail", string>>;
}

const FIELDS = ["enabled", "host", "port", "ssl", "user", "password", "fromName", "fromEmail"] as const;

export async function getEmailSettings(): Promise<EmailSettings> {
  const [enabled, host, port, ssl, user, password, fromName, fromEmail] = await Promise.all(FIELDS.map(f => getSetting(`smtp_${f}`)));
  const env: EmailSettings["env"] = {};
  for (const f of FIELDS) { const v = getEnvOverride(`smtp_${f}`); if (v !== undefined && v !== "") env[f] = getEnvVarName(`smtp_${f}`)!; }
  return {
    enabled: enabled !== "false", host: host ?? "", port: port ?? "587", ssl: ssl === "true", user: user ?? "",
    fromName: fromName ?? "", fromEmail: fromEmail ?? "", passwordSet: !!password, env,
  };
}
