import { getSetting, getEnvOverride, getEnvVarName } from "./encryption";

// Settings → Microsoft 365 as the pages and the API see it. expiryDate is in the storage format (dd-mm-yyyy); `env` names
// the environment variable that locks a field, if any.
export interface M365Settings {
  enabled: boolean; clientId: string; tenantId: string; expiryDate: string; reminderDays: string; reminderEmail: string; clientSecretSet: boolean;
  env: Partial<Record<"enabled" | "clientId" | "clientSecret" | "tenantId" | "expiryDate" | "reminderDays" | "reminderEmail", string>>;
}

const FIELDS = ["enabled", "clientId", "clientSecret", "tenantId", "expiryDate", "reminderDays", "reminderEmail"] as const;

export async function getM365Settings(): Promise<M365Settings> {
  const [enabled, clientId, clientSecret, tenantId, expiryDate, reminderDays, reminderEmail] = await Promise.all(FIELDS.map(f => getSetting(`m365_${f}`)));
  const env: M365Settings["env"] = {};
  for (const f of FIELDS) { const v = getEnvOverride(`m365_${f}`); if (v !== undefined && v !== "") env[f] = getEnvVarName(`m365_${f}`)!; }
  return {
    enabled: enabled !== "false", clientId: clientId ?? "", tenantId: tenantId ?? "", expiryDate: expiryDate ?? "",
    reminderDays: reminderDays ?? "30", reminderEmail: reminderEmail ?? "", clientSecretSet: !!clientSecret, env,
  };
}
