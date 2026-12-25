import { and, eq } from "drizzle-orm";
import { db } from "./db";
import { entra_groups, users } from "./db/schema";
import { getSetting } from "./encryption";

// Off in Configuration → Connectivity → Microsoft 365: nobody signs in with it, groups aren't read, no reminder is sent
export const isMicrosoftOn = async () => await getSetting("m365_enabled") !== "false";

// "Sign in with Microsoft" is offered once M365 is configured and enabled and at least one active Entra ID user, or an Entra ID group (it lets its
// members in), exists
export async function isMicrosoftLoginAvailable(): Promise<boolean> {
  const [on, clientId, clientSecret, tenantId] = await Promise.all([
    isMicrosoftOn(),
    getSetting("m365_clientId"),
    getSetting("m365_clientSecret"),
    getSetting("m365_tenantId"),
  ]);
  if (!on || !clientId || !clientSecret || !tenantId) return false;
  const [azureUser] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.source, "azure"), eq(users.disabled, false)))
    .limit(1);
  return !!azureUser || (await db.select({ oid: entra_groups.oid }).from(entra_groups).limit(1)).length > 0;
}

// The username/password form is shown only while at least one enabled local account exists. With none, the login page
// offers just Sign in with Microsoft. If Microsoft isn't available either, the form stays so the page is never empty.
export async function isLocalLoginAvailable(): Promise<boolean> {
  const [localUser] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.source, "local"), eq(users.disabled, false)))
    .limit(1);
  return !!localUser;
}
