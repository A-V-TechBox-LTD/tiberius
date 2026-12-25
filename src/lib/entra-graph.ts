import { ConfidentialClientApplication } from "@azure/msal-node";
import { getSetting } from "./encryption";
import { describeHttpFailure } from "./errors";

// Microsoft Graph as the app itself (no person signed in). Application permissions: User.Read.All for people, and
// GroupMember.Read.All for groups and who is in them (the Setup Guide names both)

export interface DirectoryUser { id: string; mail: string | null; userPrincipalName: string; displayName: string | null }
export interface DirectoryGroup { id: string; displayName: string; description: string | null }

const GRAPH = "https://graph.microsoft.com/v1.0";
const USER_FIELDS = "$select=id,mail,userPrincipalName,displayName";
export const emailOf = (u: DirectoryUser) => u.mail ?? u.userPrincipalName;

// Throws when Microsoft 365 isn't set up or Microsoft refuses the app's credentials
export async function getGraphToken(): Promise<string> {
  const [clientId, clientSecret, tenantId] = await Promise.all([getSetting("m365_clientId"), getSetting("m365_clientSecret"), getSetting("m365_tenantId")]);
  if (!clientId || !clientSecret || !tenantId) throw new Error("Set up Microsoft 365 first (Configuration → Connectivity)");
  const app = new ConfidentialClientApplication({ auth: { clientId, clientSecret, authority: `https://login.microsoftonline.com/${tenantId}` } });
  const token = await app.acquireTokenByClientCredential({ scopes: ["https://graph.microsoft.com/.default"] });
  if (!token?.accessToken) throw new Error("Microsoft gave no access token");
  return token.accessToken;
}

export class GraphError extends Error { constructor(message: string, readonly status: number) { super(message); } }

async function graph<T>(token: string, url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url.startsWith("https:") ? url : GRAPH + url, { ...init, cache: "no-store", signal: AbortSignal.timeout(30_000), headers: { Authorization: `Bearer ${token}`, ...init.headers } });
  if (!res.ok) {
    if (res.status === 403 && /\/groups|checkMemberGroups/.test(url)) throw new GraphError("The app registration needs the permission GroupMember.Read.All, with admin consent (see the Setup Guide)", 403);
    throw new GraphError(await describeHttpFailure(res), res.status);
  }
  return res.json() as Promise<T>;
}

// Follows @odata.nextLink so directories larger than one page are returned in full
async function all<T>(token: string, first: string, headers?: Record<string, string>): Promise<T[]> {
  const items: T[] = [];
  for (let url: string | undefined = first; url; ) {
    const page: { value?: T[]; "@odata.nextLink"?: string } = await graph(token, url, { headers });
    items.push(...(page.value ?? []));
    url = page["@odata.nextLink"];
  }
  return items;
}

export const listDirectoryUsers = (token: string) => all<DirectoryUser>(token, `/users?${USER_FIELDS}&$top=999`);
export const listDirectoryGroups = (token: string) => all<DirectoryGroup>(token, "/groups?$select=id,displayName,description&$top=999");
export const getDirectoryUser = (token: string, oid: string) => graph<DirectoryUser>(token, `/users/${encodeURIComponent(oid)}?${USER_FIELDS}`);
export const getDirectoryGroup = (token: string, oid: string) => graph<DirectoryGroup>(token, `/groups/${encodeURIComponent(oid)}?$select=id,displayName,description`);

// The people in a group, those of the groups inside it included (a cast needs $count and ConsistencyLevel)
export const listGroupMembers = (token: string, oid: string) =>
  all<DirectoryUser>(token, `/groups/${encodeURIComponent(oid)}/transitiveMembers/microsoft.graph.user?$count=true&${USER_FIELDS}&$top=999`, { ConsistencyLevel: "eventual" });

// Which of these groups a person is in, through other groups too (Graph takes 20 at a time)
export async function memberOf(token: string, userOid: string, groupOids: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (let i = 0; i < groupOids.length; i += 20) {
    const { value } = await graph<{ value: string[] }>(token, `/users/${encodeURIComponent(userOid)}/checkMemberGroups`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ groupIds: groupOids.slice(i, i + 20) }) });
    for (const id of value) found.add(id);
  }
  return found;
}
