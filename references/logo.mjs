// Draws every file of the Tiberius logo (a Roman column that is a T) from the shapes below: the only place to change it.
//   PLAYWRIGHT=<folder>/node_modules/playwright/index.mjs CHROMIUM=/usr/bin/chromium node references/logo.mjs
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright");
const root = fileURLToPath(new URL("..", import.meta.url));
const GOLD = "#ffc861";

const bar = (x, y, w, h, r, fill = "#fff") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;
const column = top => bar(11, 13, 42, 8.4, 3, top) + bar(18, 24, 28, 4.6, 2.3) + [21.5, 29.3, 37.1].map(x => bar(x, 31.2, 5.4, 20.3, 2.4)).join("");
// The browser tab's own drawing: every edge on a whole pixel at 16 px, where the one above blurs
const small = bar(8, 12, 48, 8, 2, GOLD) + bar(16, 24, 32, 4, 1) + [16, 28, 40].map(x => bar(x, 32, 8, 20, 1.5)).join("");

const svg = inner => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${inner}</svg>\n`;
const tile = (radius, glyph) => svg(`<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#3b63d9"/><stop offset="1" stop-color="#1b2559"/></linearGradient></defs><rect width="64" height="64" rx="${radius}" fill="url(#g)"/>${glyph}`);
const scaled = (k, glyph) => `<g transform="translate(${32 - 32 * k} ${32 - 32 * k}) scale(${k})">${glyph}</g>`;

const logo = tile(14.5, column(GOLD)), tab = tile(14, small);
const square = tile(0, column(GOLD));                    // iOS rounds the corners itself and turns transparency black
const maskable = tile(0, scaled(0.88, column(GOLD)));    // inside the circle Android may crop to
const badge = svg(scaled(1.3, column("#fff")));          // Android's status bar uses only the shape

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
const page = await browser.newPage();
async function png(source, size) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0"><img width="${size}" height="${size}" style="display:block" src="data:image/svg+xml;base64,${Buffer.from(source).toString("base64")}">`);
  return page.screenshot({ omitBackground: true });
}

// An .ico is a small table followed by the PNGs
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(size, at);
    head.writeUInt8(size, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map(i => i.data)]);
}

mkdirSync(`${root}public/icons`, { recursive: true });
const save = (path, data) => writeFileSync(root + path, data);
save("public/logo.svg", logo);
save("docs/src/assets/logo.svg", logo);
save("public/favicon.svg", tab);
save("docs/public/favicon.svg", tab);
const sizes = [];
for (const size of [16, 32, 48]) sizes.push({ size, data: await png(tab, size) });
save("public/favicon.ico", ico(sizes));
save("public/icons/apple-180.png", await png(square, 180));
for (const size of [192, 512]) {
  save(`public/icons/app-${size}.png`, await png(logo, size));
  save(`public/icons/maskable-${size}.png`, await png(maskable, size));
}
// The iPhone app
save("ios/Tiberius/Assets.xcassets/AppIcon.appiconset/icon.png", await png(square, 1024));
save("ios/Tiberius/Assets.xcassets/Logo.imageset/logo.png", await png(logo, 512));
save("public/icons/badge-96.png", await png(badge, 96));
await browser.close();
