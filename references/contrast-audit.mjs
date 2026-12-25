// WCAG contrast audit for the design tokens (run against a running app; see references/steps.md).
// Usage: npm i playwright (in a scratch dir), start the app on :8028, then: node contrast-audit.mjs
import { readFileSync } from "fs";
import { chromium } from "playwright";
import { COLOUR_PAIRS, DEFAULT_PAIR, brandCssVars } from "../src/lib/webapp-shared.ts";   // Node 22.18 or later reads it as it is
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
const p = await (await b.newContext({ serviceWorkers: "block" })).newPage();
await p.goto("http://127.0.0.1:8028/login", { waitUntil: "networkidle" });
const themes = ["liquid", "spatial", "expressive"];
const glassThemes = ["liquid", "spatial", "expressive"];
// Each glass theme's wallpaper colours, read from GLASS_PALETTES in src/lib/design-themes.ts (the layout sets them as --g-p1…p5)
const source = readFileSync(new URL("../src/lib/design-themes.ts", import.meta.url), "utf8");
const palettes = Object.fromEntries(glassThemes.map(t => [t, source.match(new RegExp(`\\b${t}:\\s*\\[([^\\]]+)\\]`))[1].match(/#[0-9a-fA-F]{6}/g)]));
const pairs = [
  ["foreground", "background"], ["foreground", "card"], ["foreground", "sidebar"],
  ["muted-foreground", "background"], ["muted-foreground", "card"], ["muted-foreground", "muted"], ["muted-foreground", "sidebar"],
  ["brand", "sidebar"], ["destructive", "sidebar"], ["success", "sidebar"], ["warning", "sidebar"],
  ["secondary-foreground", "secondary"], ["brand", "background"], ["brand", "card"], ["brand", "NAVACTIVE"],
  ["primary-foreground", "primary"], ["destructive", "card"], ["destructive-foreground", "destructive"],
  ["success", "card"], ["success", "SUCCESSTINT"], ["warning", "card"], ["warning", "WARNINGTINT"],
];
// Accent lines are non-text UI (WCAG 1.4.11): ≥ 3:1 against every surface they sit on
const lines = [["highlight", "background"], ["highlight", "card"], ["highlight", "sidebar"], ["highlight", "muted"], ["highlight", "NAVACTIVE"]];
let fails = 0, minAll = 99, minLine = 99;
// The colours in use with each theme's own glow, then every ready-made pair of Settings → Themes, whose glow it also is
const colours = [{ name: "Own glow", ...DEFAULT_PAIR }, { name: "Yours", glow: true, ...DEFAULT_PAIR }, ...COLOUR_PAIRS.map(c => ({ ...c, glow: true }))];
for (const c of colours) for (const mode of ["light", "dark"]) for (const t of themes) {
  const vars = { ...brandCssVars(c.primary, c.accent), "--g-c1": c.glow ? c.primary : "", "--g-c2": c.glow ? c.accent : "" };
  const res = await p.evaluate(({ mode, t, glass, palette, pairs, vars }) => {
    const html = document.documentElement;
    for (const [k, v] of Object.entries(vars)) html.style.setProperty(k, v);
    html.setAttribute("data-theme", mode);
    html.setAttribute("data-design-theme", t);
    // Glass themes at their worst case: the clearest glass over the strongest glow (Mode: Automatic: each mode is tested)
    html.removeAttribute("data-glass-dark");
    if (glass) {
      html.setAttribute("data-glass", "");
      for (const [k, v] of Object.entries({ "--g-tint": "0", "--g-blur": "50", "--g-glow": "100", "--g-grain": "0", "--g-round": "50", "--g-motion": "paused" })) html.style.setProperty(k, v);
      palette.forEach((c, n) => html.style.setProperty(`--g-p${n + 1}`, c));
    }
    else html.removeAttribute("data-glass");
    const probe = document.createElement("div"); document.body.appendChild(probe);
    const cv = document.createElement("canvas"); cv.width = cv.height = 1; const ctx = cv.getContext("2d", { willReadFrequently: true });
    const rgb = (cssColor, under) => {           // render the colour (over `under` if translucent) and read the pixel
      ctx.clearRect(0, 0, 1, 1);
      if (under) { ctx.fillStyle = under; ctx.fillRect(0, 0, 1, 1); }
      ctx.fillStyle = "#000"; ctx.fillStyle = cssColor; ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data; return `rgb(${d[0]},${d[1]},${d[2]})`;
    };
    const resolve = name => { probe.style.color = name.startsWith("--") ? `var(${name})` : `var(--color-${name})`; return getComputedStyle(probe).color; };
    const lum = c => { const [r, g, b] = c.match(/\d+/g).map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const cr = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
    // Translucent surfaces are measured over what is behind them: the page background and, in a glass theme, each of
    // the five orbs at full strength (half opacity) over it. The lowest ratio counts.
    const page = rgb(resolve("background"));
    const orbs = [1, 2, 3, 4, 5].map(n => rgb(`color-mix(in srgb, ${resolve(`--g-o${n}`)} 50%, transparent)`, page));
    const unders = glass ? [page, ...orbs] : [page];
    const out = pairs.map(([fg, bg]) => [fg, bg, Math.min(...unders.map(under => {
      const sidebar = rgb(resolve("sidebar"), under), card = rgb(resolve("card"), under);
      const tint = (name, pct, below) => rgb(`color-mix(in oklab, ${resolve(name)} ${pct}%, transparent)`, below);
      const bgc = bg === "NAVACTIVE" ? tint("primary", 14, sidebar) : bg === "SUCCESSTINT" ? tint("success", 12, card) : bg === "WARNINGTINT" ? tint("warning", 12, card)
        : bg === "sidebar" ? sidebar : bg === "card" ? card : rgb(resolve(bg), ["muted", "secondary"].includes(bg) ? card : under);
      return cr(rgb(resolve(fg), bgc), bgc);
    }))]);
    probe.remove(); return out;
  }, { mode, t, glass: glassThemes.includes(t), palette: palettes[t] ?? [], pairs: [...pairs, ...lines], vars });
  const text = res.slice(0, pairs.length), line = res.slice(pairs.length);
  const worst = text.reduce((m, r) => (r[2] < m[2] ? r : m));
  const bad = [...text.filter(r => r[2] < 4.5), ...line.filter(r => r[2] < 3)];
  minLine = Math.min(minLine, ...line.map(r => r[2]));
  fails += bad.length; minAll = Math.min(minAll, worst[2]);
  console.log(`${c.name.padEnd(9)} ${mode.padEnd(5)} ${t.padEnd(10)} min ${worst[2].toFixed(2)} (${worst[0]} on ${worst[1]})${bad.length ? "  FAIL: " + bad.map(r => `${r[0]}/${r[1]} ${r[2].toFixed(2)}`).join(", ") : ""}`);
}
console.log(`failing pairs (text < 4.5:1, accent lines < 3:1) = ${fails}; lowest text = ${minAll.toFixed(2)}; lowest accent line = ${minLine.toFixed(2)}`);
await b.close();
