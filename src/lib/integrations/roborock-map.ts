import { deflateSync } from "zlib";

// A Roborock vacuum's map: the RR map file get_map_v1 returns (blocks of an image of 50 mm cells, the charger, the
// vacuum, its path, virtual walls and no-go areas), parsed and drawn as a PNG. The format follows
// vacuum-map-parser-roborock, the parser python-roborock and Home Assistant use.

export interface Point { x: number; y: number; a?: number }   // millimetres (a: the vacuum's heading)
type Quad = [Point, Point, Point, Point];
export interface RRMap {
  image: { top: number; left: number; width: number; height: number; pixels: Buffer } | null;
  charger?: Point;
  vacuum?: Point;
  path: Point[];
  goto?: Point;
  zones: [Point, Point][];        // being cleaned now
  walls: [Point, Point][];        // virtual walls
  noGo: Quad[];
  noMop: Quad[];
  removed: Set<number>;           // cells taken out of the map in the app
}

const BLOCK = { CHARGER: 1, IMAGE: 2, PATH: 3, ZONES: 6, GOTO: 7, ROBOT: 8, NO_GO: 9, WALLS: 10, NO_MOP: 12, SUBMAP: 17 } as const;
const OUTSIDE = 0x00, WALL = 0x01, INSIDE = 0xff, SCAN = 0x07;
const CELL = 50;   // mm per pixel of the map image

const i16 = (b: Buffer, at: number) => b.readUInt16LE(at);
const i32 = (b: Buffer, at: number) => b.readUInt32LE(at);
const point = (b: Buffer, at: number): Point => ({ x: i16(b, at), y: i16(b, at + 2) });

function position(data: Buffer): Point {
  const p: Point = { x: i32(data, 0), y: i32(data, 4) };
  if (data.length > 8) { let a = i32(data, 8); if (a > 0xff) a = (a & 0xff) - 256; p.a = a; }
  return p;
}

function quads(header: Buffer, data: Buffer): Quad[] {
  const out: Quad[] = [];
  for (let at = 0, n = i16(header, 8); n > 0 && at + 16 <= data.length; n--, at += 16) {
    out.push([point(data, at), point(data, at + 4), point(data, at + 8), point(data, at + 12)]);
  }
  return out;
}

function pairs(header: Buffer, data: Buffer): [Point, Point][] {
  const out: [Point, Point][] = [];
  for (let at = 0, n = i16(header, 8); n > 0 && at + 8 <= data.length; n--, at += 8) out.push([point(data, at), point(data, at + 4)]);
  return out;
}

// The map file (already decompressed): "rr", header length, then blocks of [type, header length, data length, …]
export function parseRRMap(raw: Buffer): RRMap {
  if (raw.length < 20 || raw.toString("latin1", 0, 2) !== "rr") throw new Error("not a Roborock map");
  const map: RRMap = { image: null, path: [], zones: [], walls: [], noGo: [], noMop: [], removed: new Set() };
  let at = i16(raw, 2);
  while (at + 8 <= raw.length) {
    const headerLength = i16(raw, at + 2);
    const header = raw.subarray(at, at + headerLength);
    const type = i16(header, 0);
    const length = i32(header, 4);
    const data = raw.subarray(at + headerLength, at + headerLength + length);
    switch (type) {
      case BLOCK.CHARGER: map.charger = position(data); break;
      case BLOCK.ROBOT: map.vacuum = position(data); break;
      case BLOCK.IMAGE:
        map.image = {
          top: i32(header, headerLength - 16), left: i32(header, headerLength - 12),
          height: i32(header, headerLength - 8), width: i32(header, headerLength - 4), pixels: data,
        };
        break;
      case BLOCK.PATH:
        // Points (x, y) of 4 bytes each, right after the block's 20-byte header
        map.path = [];
        for (let p = 0; p + 4 <= length; p += 4) map.path.push(point(raw, at + 0x14 + p));
        break;
      case BLOCK.GOTO: map.goto = point(data, 0); break;
      case BLOCK.ZONES: map.zones = pairs(header, data); break;
      case BLOCK.WALLS: map.walls = pairs(header, data); break;
      case BLOCK.NO_GO: map.noGo = quads(header, data); break;
      case BLOCK.NO_MOP: map.noMop = quads(header, data); break;
      case BLOCK.SUBMAP:
        // 8: a removed border, 16: a removed area (1: carpet, not drawn)
        data.forEach((v, n) => { if (v & 24) map.removed.add(n); });
        break;
    }
    if (headerLength === 0) break;
    at += headerLength + length;
  }
  return map;
}

// The room a cell of the image belongs to (segment number), if any
function roomOf(v: number) {
  return v !== INSIDE && v !== SCAN && (v & 7) === 7 ? v >> 3 : null;
}

// The vacuum's room now
export function vacuumRoom(m: RRMap): number | null {
  if (!m.image || !m.vacuum) return null;
  const x = Math.round(m.vacuum.x / CELL - m.image.left), y = Math.round(m.vacuum.y / CELL - m.image.top);
  if (x < 0 || y < 0 || x >= m.image.width || y >= m.image.height) return null;
  return roomOf(m.image.pixels[x + m.image.width * y]);
}

// Rooms by segment number: one colour each, readable on light and dark pages
const ROOM_COLORS = ["#8ec5ff", "#ffc98e", "#a6e3a1", "#f5a3c7", "#c6b5ff", "#8fe0d8", "#f9e07f", "#ffb0a0", "#b5d78e", "#9fb8ff", "#e6b3ff", "#9ed9f5"];
export const roomColor = (segment: number) => ROOM_COLORS[segment % ROOM_COLORS.length];
const hex = (c: string) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16), 255];
const COLORS = { wall: hex("#5b6676"), wall2: hex("#5b6676"), grey: hex("#8b95a3"), floor: hex("#cfd8e3"), scan: hex("#dfe6ee") };

export interface RenderedMap { svg: string; rooms: number[]; width: number; height: number }

// A PNG from RGBA pixels: signature, IHDR, one zlib IDAT (each row with filter 0), IEND. Written here so the map needs no
// native image library (sharp ships one binary per platform and isn't in the multi-arch image)
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(b: Buffer) { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
export function encodePng(rgba: Buffer, width: number, height: number) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6;   // 8 bits per channel, RGBA; compression, filter and interlace 0
  const rows = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) rgba.copy(rows, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(rows, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

// The map as an SVG: the floor (rooms coloured, walls) as a PNG one pixel per cell, scaled up without smoothing, and
// over it no-go and no-mop areas, virtual walls, the cleaned zones, the path, the charger and the vacuum; cropped to
// what was mapped, the outside transparent
export function renderRRMap(m: RRMap, maxSize = 1000): RenderedMap {
  const img = m.image;
  if (!img || !img.width || !img.height || img.pixels.length < img.width * img.height) throw new Error("The vacuum has no map loaded");
  const { width: w, height: h, pixels } = img;
  const rgba = Buffer.alloc(w * h * 4);
  const rooms = new Set<number>();
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const n = x + w * y;
      const v = pixels[n];
      if (v === OUTSIDE || m.removed.has(n)) continue;
      let c: number[];
      if (v === WALL) c = COLORS.wall;
      else if (v === INSIDE) c = COLORS.floor;
      else if (v === SCAN) c = COLORS.scan;
      else if ((v & 7) === 0) c = COLORS.grey;
      else if ((v & 7) === 1) c = COLORS.wall2;
      else if ((v & 7) === 7) { const r = v >> 3; rooms.add(r); c = hex(roomColor(r)); }
      else c = COLORS.floor;
      // The image's rows go up (y grows northwards): drawn top-down
      const row = h - 1 - y;
      rgba.set(c, (x + w * row) * 4);
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (row < y0) y0 = row; if (row > y1) y1 = row;
    }
  }
  if (x1 < 0) throw new Error("The vacuum has no map loaded");
  // Image cell of a point in millimetres
  const cell = (p: Point) => ({ x: p.x / CELL - img.left, y: h - 1 - (p.y / CELL - img.top) });
  for (const p of [m.charger, m.vacuum].filter((p): p is Point => !!p)) {
    const c = cell(p);
    if (c.x >= 0 && c.y >= 0 && c.x < w && c.y < h) { x0 = Math.min(x0, Math.floor(c.x)); x1 = Math.max(x1, Math.ceil(c.x)); y0 = Math.min(y0, Math.floor(c.y)); y1 = Math.max(y1, Math.ceil(c.y)); }
  }
  const margin = 3;
  x0 = Math.max(0, x0 - margin); y0 = Math.max(0, y0 - margin); x1 = Math.min(w - 1, x1 + margin); y1 = Math.min(h - 1, y1 + margin);
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const scale = Math.max(1, Math.min(8, Math.floor(maxSize / Math.max(cw, ch))));
  const W = cw * scale, H = ch * scale;
  const xy = (p: Point) => { const c = cell(p); return [((c.x - x0 + 0.5) * scale).toFixed(1), ((c.y - y0 + 0.5) * scale).toFixed(1)]; };
  const at = (p: Point) => xy(p).join(",");
  const s = (k: number) => (k * scale).toFixed(1);

  const svg: string[] = [];
  const polygon = (q: Point[], fill: string, stroke: string) => svg.push(`<polygon points="${q.map(at).join(" ")}" fill="${fill}" stroke="${stroke}" stroke-width="${s(0.4)}"/>`);
  for (const [a, b] of m.zones) polygon([a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }], "rgba(37,99,235,0.18)", "rgba(37,99,235,0.7)");
  for (const q of m.noGo) polygon(q, "rgba(239,68,68,0.22)", "rgba(220,38,38,0.85)");
  for (const q of m.noMop) polygon(q, "rgba(168,85,247,0.2)", "rgba(147,51,234,0.85)");
  for (const [a, b] of m.walls) svg.push(`<line x1="${xy(a)[0]}" y1="${xy(a)[1]}" x2="${xy(b)[0]}" y2="${xy(b)[1]}" stroke="rgb(220,38,38)" stroke-width="${s(0.6)}" stroke-linecap="round"/>`);
  if (m.path.length > 1) svg.push(`<polyline points="${m.path.map(at).join(" ")}" fill="none" stroke="rgba(30,41,59,0.55)" stroke-width="${s(0.35)}" stroke-linejoin="round" stroke-linecap="round"/>`);
  if (m.goto) svg.push(`<circle cx="${xy(m.goto)[0]}" cy="${xy(m.goto)[1]}" r="${s(1.2)}" fill="rgb(234,88,12)" stroke="white" stroke-width="${s(0.4)}"/>`);
  if (m.charger) {
    const [cx, cy] = xy(m.charger);
    svg.push(`<circle cx="${cx}" cy="${cy}" r="${s(2.4)}" fill="rgb(22,163,74)" stroke="white" stroke-width="${s(0.6)}"/>`);
  }
  if (m.vacuum) {
    const [cx, cy] = xy(m.vacuum);
    svg.push(`<circle cx="${cx}" cy="${cy}" r="${s(3)}" fill="rgb(37,99,235)" stroke="white" stroke-width="${s(0.7)}"/>`);
  }
  // The cropped floor, one pixel per cell
  const crop = Buffer.alloc(cw * ch * 4);
  for (let y = 0; y < ch; y++) rgba.copy(crop, y * cw * 4, ((y0 + y) * w + x0) * 4, ((y0 + y) * w + x1 + 1) * 4);
  const floor = encodePng(crop, cw, ch).toString("base64");
  const svgText = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`
    + `<image href="data:image/png;base64,${floor}" width="${W}" height="${H}" preserveAspectRatio="none" style="image-rendering:pixelated"/>${svg.join("")}</svg>`;
  return { svg: svgText, rooms: [...rooms].sort((a, b) => a - b), width: W, height: H };
}
