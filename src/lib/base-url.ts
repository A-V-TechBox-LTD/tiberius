// The site's own origin as the browser sees it (behind a proxy too). Takes a request, or { headers: await headers() } in a page.
export function getBaseUrl(request: { headers: { get(name: string): string | null } }): string {
  const proto = request.headers.get("x-forwarded-proto") ?? "http";
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "localhost";
  return `${proto}://${host}`;
}
