import { DEFAULT_PRIMARY_COLOR } from "./webapp-shared";

// The Settings icon as SVG markup in the given colour, from Iconify (cached for a day). null if unavailable.
export async function fetchIconSvg(icon: string, color: string = DEFAULT_PRIMARY_COLOR): Promise<{ svg: string | null; status: number }> {
  if (!/^[a-z0-9-]+:[a-z0-9-]+$/.test(icon) || !/^#?[0-9a-z]{3,20}$/i.test(color)) return { svg: null, status: 400 };
  try {
    const r = await fetch(`https://api.iconify.design/${icon.replace(":", "/")}.svg`, { next: { revalidate: 86400 } });
    return r.ok ? { svg: (await r.text()).replace(/currentColor/g, color), status: 200 } : { svg: null, status: r.status };
  } catch {
    return { svg: null, status: 502 };
  }
}

// The browser tab's icon: the icon in white, three quarters of a rounded square of `fill`
export async function fetchTabIconSvg(icon: string, fill: string): Promise<{ svg: string | null; status: number }> {
  const { svg, status } = await fetchIconSvg(icon, "#ffffff");
  if (!svg) return { svg, status };
  const inner = svg.replace(/^<svg[^>]*>/, tag => tag.replace(/ (?:width|height|x|y)="[^"]*"/g, "").replace("<svg", '<svg x="4" y="4" width="24" height="24"'));
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${fill}"/>${inner}</svg>`, status };
}
