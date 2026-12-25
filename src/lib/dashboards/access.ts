// Who may open a dashboard: on the internal network, at a local address, anyone; at a public address, or from outside, only
// who is signed in
import { getRawSetting, setRawSetting } from "@/lib/encryption";
import { internalAddress, isLocalAddress, visitor } from "@/lib/internal-network";
import { currentUser } from "@/lib/auth";
import { getBaseUrl } from "@/lib/base-url";
import { linkNumbers, listDashboards } from "./store";

type Headers = { get(name: string): string | null };

// Without signing in. Both must be local: where the visitor is, and the address they opened
export const opensFreely = (headers: Headers) => visitor(headers).internal && isLocalAddress(headers);
export const mayOpen = async (headers: Headers) => opensFreely(headers) || !!await currentUser();

// The dashboards this visitor may open without signing in; null: they have to sign in
export async function openDashboards(headers: Headers): Promise<{ name: string; href: string }[] | null> {
  if (!opensFreely(headers)) return null;
  const all = await listDashboards();
  const numbers = await linkNumbers();
  return all.length ? all.map(d => ({ name: d.name, href: `/kiosk/${numbers[d.id]}` })) : null;
}

// Tiberius's two addresses, for the links of the dashboards. The public one is learned: the last one a signed-in person used
export interface Addresses { local: string | null; public: string | null }
const KEY = "public_address";

export async function learnAddress(headers: Headers) {
  if (isLocalAddress(headers)) return;
  const address = getBaseUrl({ headers });
  if (await getRawSetting(KEY) !== address) await setRawSetting(KEY, address);
}

export async function getAddresses(headers: Headers): Promise<Addresses> {
  const here = getBaseUrl({ headers }), local = isLocalAddress(headers);
  return {
    local: local && !/\/\/(localhost|127\.|\[::1)/.test(here) ? here : internalAddress() ?? (local ? here : null),
    public: local ? await getRawSetting(KEY) || null : here,
  };
}
