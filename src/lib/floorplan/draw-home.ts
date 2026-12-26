// Draws a home (home.ts) in 3D, in the browser, once each time it changes: the page keeps the pictures, so that wall screens and
// phones show them like any other. One picture of the home with every lamp off, and one per lamp of the light it adds.
// Every picture is the average of many quick ones, each with the sun, the sky and the lamp a little elsewhere: soft shadows,
// dark corners and smooth edges without a slow renderer. The same home always gives the same picture.
import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { WALL, inside, onWall, view, wallOf, type Home, type Point } from "./home";

const LONG = 1920;
const HOME = { most: 64, least: 16, ms: 6000 }, LIGHT = { most: 40, least: 10, ms: 2500 };   // how many pictures make one: a slow computer takes fewer
const CEILING = 2.5, LAMP = 2;   // walls are drawn cut, but stop a lamp's light up to the ceiling

// The same "random" numbers every time
const seeded = (n: number) => () => { n = n + 0x6d2b79f5 | 0; let t = Math.imul(n ^ n >>> 15, 1 | n); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
// Numbers that fill 0–1 evenly however many are taken
const even = (i: number, base: number) => { let f = 1, r = 0; for (i++; i > 0; i = Math.floor(i / base)) { f /= base; r += f * (i % base); } return r; };

// ---- What things are made of ----

const canvas = (draw: (x: CanvasRenderingContext2D, rnd: (a: number, b: number) => number) => void, metres: number) => {
  const c = document.createElement("canvas"), next = seeded(7);
  c.width = c.height = 1024;
  draw(c.getContext("2d")!, (a, b) => a + next() * (b - a));
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(1 / metres, 1 / metres); t.anisotropy = 8;
  return t;
};
type Pen = Parameters<typeof canvas>[0];
const planks = (hue: number, colour: number, dark: number, light: number, wide = 8, gap = "rgba(20,12,6,.55)"): Pen => (x, rnd) => {
  const w = 1024 / wide;
  for (let i = 0; i < wide; i++) for (let y = -rnd(0, 900); y < 1024;) {
    const long = rnd(560, 960);
    x.fillStyle = `hsl(${hue + rnd(-3, 3)} ${colour}% ${rnd(dark, light)}%)`; x.fillRect(i * w, y, w, long);
    for (let n = 0; n < 34; n++) { x.fillStyle = `rgba(${rnd(0, 1) > .4 ? "45,22,6" : "255,235,205"},${rnd(.02, .08)})`; x.fillRect(i * w + rnd(0, w), y, rnd(.6, 3), long); }
    x.fillStyle = gap; x.fillRect(i * w, y, 1.6, long); x.fillRect(i * w, y, w, 1.6);
    y += long;
  }
};
const tiles = (across: number, hue: number, colour: number, dark: number, light: number, joint: string): Pen => (x, rnd) => {
  const w = 1024 / across;
  x.fillStyle = joint; x.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < across; i++) for (let j = 0; j < across; j++) { x.fillStyle = `hsl(${hue} ${colour}% ${rnd(dark, light)}%)`; x.fillRect(i * w + 2, j * w + 2, w - 4, w - 4); }
};
const grains = (base: string, n: number, size: number, strength: number): Pen => (x, rnd) => {
  x.fillStyle = base; x.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < n; i++) { x.fillStyle = `rgba(${rnd(0, 1) > .5 ? "255,255,255" : "0,0,0"},${strength})`; x.fillRect(rnd(0, 1024), rnd(0, 1024), size, size); }
};
const blades: Pen = (x, rnd) => {
  x.fillStyle = "hsl(98 32% 33%)"; x.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 26000; i++) { x.strokeStyle = `hsl(${rnd(80, 112)} ${rnd(28, 46)}% ${rnd(24, 44)}% / .6)`; const a = rnd(0, 1024), b = rnd(0, 1024); x.beginPath(); x.moveTo(a, b); x.lineTo(a + rnd(-5, 5), b + rnd(-9, 9)); x.stroke(); }
};
const marble: Pen = (x, rnd) => {
  tiles(2, 40, 8, 86, 90, "#c9c5bd")(x, rnd);
  for (let i = 0; i < 26; i++) { let a = rnd(0, 1024), b = rnd(0, 1024); x.strokeStyle = `rgba(110,105,100,${rnd(.06, .2)})`; x.lineWidth = rnd(1, 4); x.beginPath(); x.moveTo(a, b); for (let n = 0; n < 9; n++) { a += rnd(-20, 90); b += rnd(-50, 80); x.lineTo(a, b); } x.stroke(); }
};
const paving: Pen = (x, rnd) => { grains("#77756f", 9000, 3, .05)(x, rnd); tiles(3, 40, 6, 52, 64, "#5d5a54")(x, rnd); for (let i = 0; i < 14000; i++) { x.fillStyle = `rgba(0,0,0,${rnd(.02, .07)})`; x.fillRect(rnd(0, 1024), rnd(0, 1024), 3, 3); } };
// A pool's water: small tiles under it, and the net of light the sun draws through it
const ripples: Pen = x => {
  const all = x.createImageData(1024, 1024), turn = 2 * Math.PI, one = 1024 / 16;
  for (let y = 0, at = 0; y < 1024; y++) for (let c = 0; c < 1024; c++, at += 4) {
    const px = c / 1024 * turn - 250, py = y / 1024 * turn - 250;
    let ix = px, iy = py, sum = 1;
    for (let n = 1; n <= 5; n++) {
      const t = 9 * (1 - 3.5 / n), was = ix;
      ix = px + Math.cos(t - ix) + Math.sin(t + iy); iy = py + Math.sin(t - iy) + Math.cos(t + was);
      sum += 1 / Math.hypot(px / (Math.sin(ix + t) / .005), py / (Math.cos(iy + t) / .005));
    }
    const light = Math.min(1, Math.abs(1.17 - (sum / 5) ** 1.4) ** 8), joint = c % one < 2 || y % one < 2 ? .9 : 1;
    all.data[at] = (52 + 190 * light) * joint; all.data[at + 1] = (150 + 100 * light) * joint; all.data[at + 2] = (178 + 72 * light) * joint; all.data[at + 3] = 255;
  }
  x.putImageData(all, 0, 0);
};
const FLOOR: Record<Home["rooms"][number]["floor"], [Pen, number, number]> = {   // how it is drawn, how many metres that is, how dull it is
  wood: [planks(31, 34, 52, 61, 14), 2, .5], light_wood: [planks(36, 30, 67, 75, 14), 2, .55], dark_wood: [planks(25, 28, 25, 33, 14), 2, .45],
  tile: [tiles(2, 210, 6, 80, 85, "#a7abae"), 1.2, .35], dark_tile: [tiles(2, 215, 8, 27, 32, "#1d2024"), 1.2, .35], marble: [marble, 1.8, .2],
  carpet: [grains("#b3aa9c", 60000, 3, .05), 1.2, 1], concrete: [grains("#9b9c9c", 9000, 5, .025), 3, .8], stone: [paving, 1.8, .85],
  decking: [planks(27, 34, 40, 48, 9, "rgba(15,8,4,.8)"), 1.3, .75], grass: [blades, 2.2, 1], gravel: [grains("#a39c90", 40000, 5, .14), 1.4, 1],
};

const PLAIN = {   // colour, dullness, metal
  wall: ["#f1eee8", .92, 0], cap: ["#4a5262", .8, 0], slab: ["#39414f", .9, 0], door: ["#9a7554", .55, 0], frame: ["#e9e7e2", .6, 0], garage: ["#c9ccd0", .6, .1],
  white: ["#f6f5f2", .38, 0], wood: ["#b28d68", .55, 0], dark: ["#23272e", .38, 0], screen: ["#0c0e12", .12, .2], linen: ["#ece7dd", .95, 0], steel: ["#bcc1c7", .28, .75], stone: ["#dcd8d0", .28, 0],
  water: ["#8fc6dc", .06, 0], leaf: ["#4a8a4e", .9, 0], leaf2: ["#356f3e", .95, 0], pot: ["#b9704a", .8, 0], trunk: ["#6b4a30", .95, 0], fire: ["#ff8a3a", .8, 0], rubber: ["#17191d", .9, 0], tarmac: ["#30343b", .9, 0],
} as const satisfies Record<string, readonly [string, number, number]>;
type Plain = keyof typeof PLAIN;

// ---- The home, as few shapes as there are materials ----

type Stuff = Plain | "glass" | "pool" | `floor:${string}` | `#${string}`;
function build(h: Home) {
  const parts = new Map<Stuff, T.BufferGeometry[]>(), tall: T.BufferGeometry[] = [];
  const add = (stuff: Stuff, g: T.BufferGeometry, m?: T.Matrix4) => {
    const one = g.index ? g.toNonIndexed() : g;
    if (m) one.applyMatrix4(m);
    for (const name of Object.keys(one.attributes)) if (!["position", "normal", "uv"].includes(name)) one.deleteAttribute(name);
    parts.set(stuff, [...parts.get(stuff) ?? [], one]);
  };
  const boxed = (w: number, y: number, d: number, round = 0) => { const r = Math.min(round, w / 2.1, y / 2.1, d / 2.1); return r > .004 ? new RoundedBoxGeometry(w, y, d, 3, r) : new T.BoxGeometry(w, y, d); };

  // Floors on a plate that follows the home's outline
  const flat = (polygon: Point[]) => new T.Shape(polygon.map(([x, y]) => new T.Vector2(x, y)));
  h.rooms.forEach((r, n) => {
    const down = new T.Matrix4().makeRotationX(Math.PI / 2);
    add("slab", new T.ExtrudeGeometry(flat(r.polygon), { depth: .2, bevelEnabled: false }), down);
    const g = new T.ShapeGeometry(flat(r.polygon)), at = g.getAttribute("normal");
    for (let i = 0; i < at.count; i++) at.setZ(i, -1);   // seen from above once it lies down
    g.setIndex([...g.index!.array].reverse());
    add(`floor:${r.floor}`, g, down.clone().setPosition(0, .004 + n * .0004, 0));
  });

  // Walls, with a gap or a lower wall for each opening
  const holes = new Map<number, Home["openings"]>();
  for (const o of h.openings) { const n = wallOf(h, o); if (n >= 0) holes.set(n, [...holes.get(n) ?? [], o]); }
  h.walls.forEach((w, n) => {
    const long = Math.hypot(w.to[0] - w.from[0], w.to[1] - w.from[1]), thick = w.outer ? .24 : .12, turn = -Math.atan2(w.to[1] - w.from[1], w.to[0] - w.from[0]);
    const base = new T.Matrix4().makeRotationY(turn).setPosition(w.from[0], 0, w.from[1]);
    const piece = (stuff: Stuff, a: number, b: number, low: number, high: number, d = thick, beside = 0) => { if (b - a > .005 && high > low) add(stuff, new T.BoxGeometry(b - a, high - low, d), base.clone().multiply(new T.Matrix4().makeTranslation((a + b) / 2, (low + high) / 2, beside))); };
    const block = (a: number, b: number, low: number, high: number) => { if (b - a > .005) { const g = new T.BoxGeometry(b - a, high - low, thick).toNonIndexed(); g.applyMatrix4(base.clone().multiply(new T.Matrix4().makeTranslation((a + b) / 2, (low + high) / 2, 0))); tall.push(g); } };
    const solid = (a: number, b: number) => { piece("wall", a, b, 0, WALL); piece("cap", a, b, WALL, WALL + .025); block(a, b, 0, CEILING); };
    if (w.outer) piece("slab", -.25, long + .25, -.2, -.002, .5);
    let at = -thick / 2 + .001;
    for (const o of (holes.get(n) ?? []).map(o => ({ ...o, along: onWall(w, o.at).along })).sort((a, b) => a.along - b.along)) {
      const a = Math.max(at, o.along - o.width / 2), b = Math.min(long, o.along + o.width / 2);
      solid(at, a);
      block(a, b, 2.05, CEILING);
      if (o.type === "window") {
        piece("wall", a, b, 0, .45); block(a, b, 0, .8);
        piece("frame", a, b, .45, .49, thick * 1.12); piece("frame", a, b, WALL - .05, WALL + .025, .07);
        for (const x of [a + .025, (a + b) / 2, b - .025]) piece("frame", x - .025, x + .025, .45, WALL, .07);
        piece("glass", a, b, .49, WALL - .05, .02);
      } else if (o.type === "sliding_door") {
        const half = (a + b) / 2;
        for (const [x, y, side] of [[a, half + .04, .03], [half - .04, b, -.03]]) { piece("glass", x, y, .05, WALL - .05, .02, side); piece("frame", x, y, .005, .05, .05, side); piece("frame", x, y, WALL - .05, WALL, .05, side); piece("frame", x, x + .05, 0, WALL, .05, side); piece("frame", y - .05, y, 0, WALL, .05, side); }
      } else if (o.type === "garage_door") {
        for (let i = 0; i < 5; i++) piece("garage", a, b, i * WALL / 5 + .01, (i + 1) * WALL / 5 - .008, .06);
        block(a, b, 0, 2.05);
      } else if (o.type === "door") {
        // Its leaf stands open where there is room for it: in a room, away from the furniture
        const leaf = b - a - .06, open = 72 * Math.PI / 180;
        const ways = [1, -1].flatMap(hinge => [1, -1].map(side => {
          const x = hinge > 0 ? a + .03 : b - .03, spin = side * hinge * -open;
          const m = base.clone().multiply(new T.Matrix4().makeTranslation(x, 0, 0)).multiply(new T.Matrix4().makeRotationY(spin));
          let bad = 0;
          for (const part of [.35, .7, 1]) {
            const p = new T.Vector3(hinge * leaf * part, 0, 0).applyMatrix4(m), spot: Point = [p.x, p.z];
            if (!h.rooms.some(r => inside(spot, r.polygon))) bad += 3;
            if (h.furniture.some(f => f.type !== "rug" && Math.abs(f.at[0] - p.x) < f.size[0] / 2 + .05 && Math.abs(f.at[1] - p.z) < f.size[1] / 2 + .05)) bad += 2;
            if (h.walls.some((other, i) => i !== n && onWall(other, spot).beside < .1 && onWall(other, spot).along > 0 && onWall(other, spot).along < Math.hypot(other.to[0] - other.from[0], other.to[1] - other.from[1]))) bad += 2;
          }
          return { m, hinge, bad };
        })).sort((p, q) => p.bad - q.bad)[0];
        add("door", boxed(leaf, WALL - .03, .045, .008), ways.m.clone().multiply(new T.Matrix4().makeTranslation(ways.hinge * leaf / 2, WALL / 2, 0)));
        for (const s of [.04, -.04]) add("steel", boxed(.11, .02, .02, .008), ways.m.clone().multiply(new T.Matrix4().makeTranslation(ways.hinge * (leaf - .1), .98, s)));
      }
      at = b;
    }
    solid(at, long + thick / 2 - .001);
  });

  h.furniture.forEach((f, n) => furnish(f, seeded(n + 11), boxed, add));
  return { parts, tall };
}

const FACE = { up: Math.PI, down: 0, left: -Math.PI / 2, right: Math.PI / 2 };
type Boxed = (w: number, y: number, d: number, round?: number) => T.BufferGeometry;
// One piece of furniture, its front towards +z, its size as it is given: w wide, d deep
function furnish(f: Home["furniture"][number], rnd: () => number, boxed: Boxed, add: (s: Stuff, g: T.BufferGeometry, m?: T.Matrix4) => void) {
  const aside = f.face === "left" || f.face === "right", [w, d] = aside ? [f.size[1], f.size[0]] : f.size;
  const base = new T.Matrix4().makeRotationY(FACE[f.face]).setPosition(f.at[0], 0, f.at[1]);
  const put = (s: Stuff, g: T.BufferGeometry, x: number, y: number, z: number, turn?: T.Euler) => add(s, g, base.clone().multiply(new T.Matrix4().makeRotationFromEuler(turn ?? new T.Euler()).setPosition(x, y, z)));
  // A box standing at y
  const box = (s: Stuff, bw: number, by: number, bd: number, x: number, y: number, z: number, round = 0) => put(s, boxed(bw, by, bd, round), x, y + by / 2, z);
  const pipe = (s: Stuff, top: number, low: number, high: number, x: number, y: number, z: number, sides = 28) => put(s, new T.CylinderGeometry(top, low, high, sides), x, y + high / 2, z);
  const ball = (s: Stuff, r: number, x: number, y: number, z: number, tall = 1) => { const g = new T.SphereGeometry(r, 14, 10); g.scale(1, tall, 1); put(s, g, x, y, z); };
  const shade = (hex: string, by: number) => { const c = new T.Color(hex), l = { h: 0, s: 0, l: 0 }; c.getHSL(l); return `#${c.setHSL(l.h, l.s, Math.min(1, Math.max(0, l.l + by))).getHexString()}` as const; };
  const cloth = (f.color ?? "#5f7189") as Stuff, soft = shade(f.color ?? "#5f7189", .06), body: Stuff = (f.color as Stuff | undefined) ?? "wood";
  const legs = (s: Stuff, high: number, x: number, z: number, r = .025) => { for (const i of [-1, 1]) for (const j of [-1, 1]) pipe(s, r, r * .8, high, i * x, 0, j * z, 12); };
  const seatRow = (from: number, to: number, z: number, deep: number, y: number) => { const n = Math.max(1, Math.round((to - from) / .8)), one = (to - from) / n; for (let i = 0; i < n; i++) box(soft, one - .015, .17, deep, from + one * (i + .5), y, z, .06); };
  const plant = (r: number, high: number, n: number, y: number) => { for (let i = 0; i < n; i++) { const a = i * 2.4, out = r * Math.sqrt(i / n); ball(i % 3 ? "leaf" : "leaf2", r * (.3 + rnd() * .16), Math.cos(a) * out, y + high * (1 - i / n) * .8 + rnd() * high * .2, Math.sin(a) * out, 1.2); } };
  const back = -d / 2;

  switch (f.type) {
    case "sofa": case "armchair": {
      const arm = Math.min(.2, w / 6), deep = Math.min(.24, d / 3);
      box(cloth, w, .24, d, 0, .08, 0, .06); box(cloth, w, .62, deep, 0, .1, back + deep / 2, .09);
      for (const s of [-1, 1]) box(cloth, arm, .48, d, s * (w / 2 - arm / 2), .08, 0, .07);
      seatRow(-w / 2 + arm, w / 2 - arm, deep / 2, d - deep - .03, .3); seatRow(-w / 2 + arm + .02, w / 2 - arm - .02, back + deep + .07, .15, .46);
      if (w > 1.3) for (const s of [-1, 1]) put("linen", boxed(.42, .4, .13, .06), s * (w / 2 - arm - .25), .64, back + deep + .16, new T.Euler(-.35, s * -.25, 0));
      break;
    }
    case "coffee_table": box(body, w, .05, d, 0, .36, 0, .02); box(body, w * .86, .03, d * .8, 0, .14, 0, .01); legs("dark", .37, w / 2 - .06, d / 2 - .06); pipe("linen", .07, .05, .09, w * .18, .41, 0); break;
    case "tv": box(body, w, .38, Math.min(d, .5), 0, .06, 0, .02); box("dark", w * .8, .05, .16, 0, .44, 0, .01); box("dark", w * .86, w * .86 * .5, .045, 0, .48, 0, .012); box("screen", w * .84, w * .84 * .49, .01, 0, .49, .025); break;
    case "bookshelf": {
      box(body, w, 1.2, .025, 0, 0, back + .013); for (const s of [-1, 1]) box(body, .03, 1.2, d, s * (w / 2 - .015), 0, 0);
      const colours = ["#b5533f", "#3f6a8c", "#d9b45b", "#4c7a5a", "#e7e0d2", "#7a5a86", "#2f3743"] as const;
      for (let y = 0; y <= 4; y++) { box(body, w, .025, d, 0, y * .294, 0); if (y < 4) for (let x = -w / 2 + .06; x < w / 2 - .08;) { const t = .025 + rnd() * .035; if (rnd() > .18) box(colours[Math.floor(rnd() * 7)], t, .17 + rnd() * .06, d * .65, x + t / 2, y * .294 + .025, 0); x += t + .003; } }
      break;
    }
    case "fireplace": box("stone", w, 1.05, d * .8, 0, 0, back + d * .4, .02); box("wood", w + .1, .07, d, 0, 1.05, 0, .015); box("dark", w * .55, .6, .06, 0, .1, back + d * .8); for (let i = 0; i < 5; i++) ball("fire", .06, (i - 2) * w * .09, .2 + (i % 2) * .06, back + d * .8 + .03, 1.6); break;
    case "piano": box("dark", w, .95, d * .5, 0, 0, back + d * .25, .02); box("dark", w, .1, d * .5, 0, .62, d * .2, .02); box("white", w * .9, .02, .14, 0, .72, d * .33); box("dark", w * .5, .42, .3, 0, 0, d / 2 + .25, .03); break;
    case "rug": box((f.color as Stuff | undefined) ?? "#c8b59a", w, .018, d, 0, .008, 0, .006); box(shade(f.color ?? "#c8b59a", .07), w - .24, .02, d - .24, 0, .008, 0, .004); box((f.color as Stuff | undefined) ?? "#c8b59a", w - .36, .022, d - .36, 0, .008, 0, .004); break;
    case "plant": { const r = Math.min(w, d) / 2; pipe("pot", r * .55, r * .42, .32, 0, 0, 0); plant(r, .6, 26, .36); break; }
    case "table": case "desk":
      box(body, w, .045, d, 0, .71, 0, .015); legs(body, .71, w / 2 - .07, d / 2 - .07, .03);
      if (f.type === "desk") { const s = Math.min(.62, w * .5); box("dark", s, s * .56, .03, 0, .86, back + .16, .01); box("screen", s - .03, s * .53, .006, 0, .868, back + .178); box("dark", .2, .01, .14, 0, .756, back + .16); box("dark", .03, .12, .03, 0, .756, back + .15); box("dark", .4, .015, .13, 0, .757, d * .16, .005); if (w > 1) box(body, .38, .62, d - .1, w / 2 - .23, .06, 0, .01); }
      else if (w * d > 1.1) { pipe("linen", .09, .06, .16, 0, .755, 0); for (let i = 0; i < 7; i++) ball("leaf", .055, Math.cos(i * 2.4) * .07, .97 + (i % 3) * .05, Math.sin(i * 2.4) * .07); }
      break;
    case "round_table": { const g = new T.CylinderGeometry(Math.min(w, d) / 2, Math.min(w, d) / 2, .045, 48); put(body, g, 0, .735, 0); } pipe(body, .045, .06, .7, 0, 0, 0); pipe(body, .22, .26, .03, 0, 0, 0); break;
    case "chair": box(cloth, w * .92, .06, d * .92, 0, .43, .01, .025); legs("wood", .43, w * .38, d * .38, .018); for (const y of [.62, .78]) box("wood", w * .9, .09, .03, 0, y, back + .05, .01); for (const s of [-1, 1]) box("wood", .03, .46, .03, s * w * .42, .42, back + .05); break;
    case "stool": pipe(cloth, Math.min(w, d) / 2, Math.min(w, d) / 2.2, .07, 0, .6, 0); legs("dark", .6, w * .28, d * .28, .014); break;
    case "office_chair": box("dark", w * .8, .08, d * .75, 0, .44, .03, .035); put("dark", boxed(w * .75, .55, .07, .03), 0, .82, back + .08, new T.Euler(-.12, 0, 0)); pipe("steel", .025, .025, .36, 0, .08, 0, 12); for (let i = 0; i < 5; i++) { const a = i * Math.PI * .4; put("dark", boxed(w * .45, .03, .04, .01), Math.cos(a) * w * .22, .07, Math.sin(a) * w * .22, new T.Euler(0, -a, 0)); } break;
    case "counter": case "kitchen_sink": case "hob": case "island": {
      const front = (f.color as Stuff | undefined) ?? (f.type === "island" ? "#34434f" : "white");
      box("dark", w - .02, .09, d - .08, 0, 0, -.03); box(front, w, .78, d - .03, 0, .09, -.01, .006); box("stone", w + (f.type === "island" ? .06 : 0), .045, d + (f.type === "island" ? .06 : .02), 0, .87, 0, .008);
      const n = Math.max(1, Math.round(w / .6)); for (let i = 0; i < n; i++) { if (i) box("dark", .005, .76, .004, -w / 2 + w / n * i, .1, d / 2 - .024); box("steel", Math.min(.2, w / n * .5), .014, .018, -w / 2 + w / n * (i + .5), .78, d / 2 - .016); }
      if (f.type === "kitchen_sink") { const s = Math.min(.62, w * .8); box("steel", s, .012, d * .62, 0, .912, .02, .005); box("dark", s * .84, .006, d * .48, 0, .921, .02, .003); pipe("steel", .014, .014, .28, 0, .91, back + .09, 12); put("steel", boxed(.026, .026, .2, .01), 0, 1.18, back + .18); }
      if (f.type === "hob") { const s = Math.min(.6, w * .9); box("screen", s, .012, d * .8, 0, .914, .01, .004); for (const i of [-1, 1]) for (const j of [-1, 1]) put("cap", new T.TorusGeometry(i * j > 0 ? .085 : .065, .004, 8, 32), i * s * .25, .928, .01 + j * d * .2, new T.Euler(Math.PI / 2, 0, 0)); }
      break;
    }
    case "fridge": box((f.color as Stuff | undefined) ?? "steel", w, 1.24, d - .03, 0, .02, -.01, .02); box("dark", w - .03, .008, .006, 0, .78, d / 2 - .022); for (const [y, l] of [[.84, .32], [.4, .3]]) box("steel", .02, l, .03, w / 2 - .07, y, d / 2, .008); break;
    case "bed": {
      const cover = (f.color as Stuff | undefined) ?? "#6b7f99", lit = shade(f.color ?? "#6b7f99", .09), two = w > 1.25;
      box("wood", w, .24, d, 0, .08, 0, .03); box("wood", w + .04, .92, .07, 0, 0, back + .035, .02); box("white", w - .06, .2, d - .12, 0, .3, .04, .07);
      box(cover, w - .01, .13, d * .62, 0, .41, d * .18, .055); box(lit, w, .145, d * .13, 0, .41, d * .18 - d * .27, .05);
      for (const x of two ? [-w * .24, w * .24] : [0]) { put("linen", boxed(two ? w * .43 : w * .75, .15, .4, .07), x, .57, back + .32, new T.Euler(-.22, 0, 0)); put(cover, boxed(two ? w * .3 : w * .5, .13, .28, .06), x, .62, back + .55, new T.Euler(-.45, 0, 0)); }
      break;
    }
    case "nightstand": box(body, w, .46, d, 0, .04, 0, .015); box("dark", w * .4, .012, .012, 0, .32, d / 2 + .004); pipe("linen", .07, .1, .16, 0, .66, 0); pipe("steel", .012, .03, .17, 0, .5, 0, 12); break;
    case "wardrobe": case "dresser": {
      const high = f.type === "wardrobe" ? 1.24 : .8, n = Math.max(1, Math.round(w / .55)), front = (f.color as Stuff | undefined) ?? "#e4dfd5";
      box(front, w, high, d, 0, .02, 0, .012);
      if (f.type === "wardrobe") for (let i = 0; i < n; i++) { if (i) box("dark", .006, high - .04, .004, -w / 2 + w / n * i, .04, d / 2); box("steel", .014, .24, .02, -w / 2 + w / n * (i + (i % 2 ? .1 : .9)), .55, d / 2 + .008); }
      else { for (let y = 1; y < 4; y++) box("dark", w - .04, .006, .004, 0, .02 + y * high / 4, d / 2); for (let y = 0; y < 4; y++) for (const s of w > .8 ? [-1, 1] : [0]) box("steel", .12, .014, .02, s * w * .24, .02 + (y + .5) * high / 4, d / 2 + .008); }
      break;
    }
    case "toilet": box("white", w * .95, .4, .17, 0, .38, back + .09, .03); box("white", w * .6, .36, d * .55, 0, 0, back + d * .4, .06); { const g = new T.CylinderGeometry(w * .48, w * .36, .14, 32); g.scale(1, 1, 1.25); put("white", g, 0, .34, d / 2 - w * .6); const lid = new T.CylinderGeometry(w * .49, w * .49, .03, 32); lid.scale(1, 1, 1.25); put("linen", lid, 0, .425, d / 2 - w * .6); } break;
    case "sink": box(body, w, .62, d * .92, 0, .14, -d * .04, .015); box("white", w, .13, d, 0, .76, 0, .03); { const g = new T.CylinderGeometry(.5, .5, .01, 36); g.scale(Math.min(w * .7, .5), 1, d * .55); put("steel", g, 0, .892, d * .06); } pipe("steel", .013, .013, .16, 0, .88, back + .07, 12); put("steel", boxed(.024, .022, .13, .008), 0, 1.03, back + .13); break;
    case "bath": box("white", w, .54, d, 0, 0, 0, .1); box("water", w - .2, .012, d - .2, 0, .532, 0, .005); { const wide = w > d; pipe("steel", .016, .016, .18, wide ? -w / 2 + .1 : 0, .54, wide ? 0 : back + .1, 12); } break;
    case "shower": box("white", w, .07, d, 0, 0, 0, .015); box("steel", .1, .004, .1, 0, .071, 0); box("glass", w, 1.12, .015, 0, .07, d / 2 - .01); box("glass", .015, 1.12, d, w / 2 - .01, .07, 0); pipe("steel", .012, .012, 1.15, -w / 2 + .1, .07, back + .1, 12); pipe("steel", .1, .1, .02, -w / 2 + .22, 1.2, back + .22); break;
    case "washer": box("white", w, .85, d - .02, 0, 0, 0, .02); { const ring = new T.TorusGeometry(Math.min(w * .3, .19), .03, 10, 32); put("steel", ring, 0, .42, d / 2 - .01); put("screen", new T.CylinderGeometry(Math.min(w * .28, .17), Math.min(w * .28, .17), .02, 32), 0, .42, d / 2 - .01, new T.Euler(Math.PI / 2, 0, 0)); } box("dark", w * .3, .05, .006, w * .18, .74, d / 2 - .008); break;
    case "stairs": { const n = Math.max(3, Math.round(d / .27)); for (let i = 0; i < n; i++) box(i % 2 ? body : shade(f.color ?? "#b28d68", .04), w, Math.min(1.24, (i + 1) * .17), d / n, 0, 0, d / 2 - d / n * (i + .5), .006); break; }
    case "car": {
      const paint = (f.color as Stuff | undefined) ?? "#a8322d";
      for (const i of [-1, 1]) for (const j of [-1, 1]) { put("rubber", new T.CylinderGeometry(.32, .32, .2, 28), i * (w / 2 - .12), .32, j * d * .31, new T.Euler(0, 0, Math.PI / 2)); put("steel", new T.CylinderGeometry(.18, .18, .21, 20), i * (w / 2 - .12), .32, j * d * .31, new T.Euler(0, 0, Math.PI / 2)); }
      box(paint, w * .96, .5, d, 0, .28, 0, .18); box("screen", w * .82, .46, d * .5, 0, .72, -d * .04, .2); box(paint, w * .76, .06, d * .36, 0, 1.15, -d * .05, .025);
      for (const s of [-1, 1]) { box("linen", .34, .1, .05, s * w * .3, .56, d / 2 - .03, .02); box("#a01c1c", .3, .1, .05, s * w * .32, .58, back + .03, .02); }
      break;
    }
    case "tree": { const r = Math.min(w, d) / 2; pipe("trunk", .08, .13, .9, 0, 0, 0, 12); plant(r, .9, 44, .8); break; }
    case "hedge": { box("leaf2", w, .7, d, 0, 0, 0, .1); const n = Math.min(220, Math.round(w * d * 60)); for (let i = 0; i < n; i++) ball(i % 2 ? "leaf" : "leaf2", .07 + rnd() * .05, (rnd() - .5) * w * .95, .62 + rnd() * .1, (rnd() - .5) * d * .95); break; }
    case "pool": {
      const rim = Math.min(.25, w / 5, d / 5), a = w - 2 * rim, b = d - 2 * rim, g = new T.PlaneGeometry(a, b), uv = g.getAttribute("uv");
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * a, uv.getY(i) * b);   // in metres, as the floors have it
      put("pool", g, 0, .02, 0, new T.Euler(-Math.PI / 2, 0, 0));
      for (const s of [-1, 1]) { box("stone", w, .13, rim, 0, .006, s * (d - rim) / 2, .02); box("stone", rim, .13, b + .02, s * (w - rim) / 2, .006, 0, .02); }
      break;
    }
    case "sunbed": box("wood", w, .06, d * .7, 0, .26, d * .15, .02); put("wood", boxed(w, .06, d * .38, .02), 0, .4, back + d * .17, new T.Euler(.65, 0, 0)); box((f.color as Stuff | undefined) ?? "linen", w * .92, .08, d * .68, 0, .31, d * .15, .035); put((f.color as Stuff | undefined) ?? "linen", boxed(w * .92, .08, d * .36, .035), 0, .46, back + d * .19, new T.Euler(.65, 0, 0)); legs("wood", .27, w / 2 - .06, d / 2 - .12); break;
    case "parasol": { pipe("steel", .02, .02, 1.5, 0, 0, 0, 12); pipe("dark", .22, .24, .06, 0, 0, 0); put((f.color as Stuff | undefined) ?? "#e8ddc6", new T.ConeGeometry(Math.min(w, d) / 2, .35, 8), 0, 1.6, 0); break; }
    case "grill": box("dark", w, .5, d * .8, 0, .35, 0, .04); put("steel", new T.CylinderGeometry(d * .38, d * .38, w * .98, 28, 1, false, 0, Math.PI), 0, .85, 0, new T.Euler(0, 0, Math.PI / 2)); legs("dark", .36, w / 2 - .06, d * .3); break;
  }
}

// ---- The light ----

const QUAD = "varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0., 1.); }";
// From light to a picture's colours (the ACES film curve, then sRGB)
const FILM = `
  vec3 film(vec3 c) { c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, .86) * exposure; c = mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777) * c; c = (c * (c + .0245786) - .000090537) / (c * (.983729 * c + .432951) + .238081);
    c = clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602) * c, 0., 1.); return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c)); }`;

export interface Drawn { blob: Blob; ratio: number }
export interface HomeDrawing { picture: () => Promise<Drawn>; lamp: (at: { x: number; y: number }) => Promise<Drawn>; close: () => void }

const clear = (h: Home, q: Point, by: number) => h.walls.every(w => { const o = onWall(w, q), long = Math.hypot(w.to[0] - w.from[0], w.to[1] - w.from[1]); return o.beside > by || o.along < -by || o.along > long + by; });
// Where the lamp hangs: in the room its icon is in, not inside a wall (a wall lamp stands in front of it)
function hangs(h: Home, p: Point): Point {
  const room = h.rooms.find(r => inside(p, r.polygon));
  if (clear(h, p, .3)) return p;
  for (let r = .15; r < 1; r += .15) for (let a = 0; a < 12; a++) {
    const q: Point = [p[0] + Math.cos(a * Math.PI / 6) * r, p[1] + Math.sin(a * Math.PI / 6) * r];
    if (clear(h, q, .3) && (room ? inside(q, room.polygon) : h.rooms.some(x => inside(q, x.polygon)))) return q;
  }
  return p;
}

export function drawHome(h: Home): HomeDrawing {
  const seen = view(h), W = Math.round(seen.ratio >= 1 ? LONG : LONG * seen.ratio), H = Math.round(W / seen.ratio), evening = h.light === "evening";
  const surface = document.createElement("canvas");
  let gl: T.WebGLRenderer;
  try { gl = new T.WebGLRenderer({ canvas: surface, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" }); }
  catch { throw new Error("This browser can't draw in 3D. Try another one, or a computer"); }
  gl.setPixelRatio(1); gl.setSize(W, H, false);
  gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene(), { parts, tall } = build(h);
  scene.background = new T.Color(0);

  const textures: T.Texture[] = [];
  const material = (s: Stuff): T.Material => {
    if (s === "glass") return new T.MeshStandardMaterial({ color: "#cfe8f6", transparent: true, opacity: .28, roughness: .05, depthWrite: false });
    if (s === "pool") { const map = canvas(ripples, 3); textures.push(map); return new T.MeshStandardMaterial({ map, roughness: .12 }); }
    if (s.startsWith("floor:")) { const [pen, metres, dull] = FLOOR[s.slice(6) as keyof typeof FLOOR], map = canvas(pen, metres); textures.push(map); return new T.MeshStandardMaterial({ map, roughness: dull }); }
    if (s.startsWith("#")) return new T.MeshStandardMaterial({ color: s, roughness: .85 });
    const [color, roughness, metalness] = PLAIN[s as Plain].map(String) as [string, string, string];
    return new T.MeshStandardMaterial({ color: s === "wall" && h.wallColor ? h.wallColor : color, roughness: +roughness, metalness: +metalness * .6, ...(s === "fire" ? { emissive: "#ff6a1a", emissiveIntensity: evening ? 1.4 : .6 } : {}) });
  };
  for (const [s, all] of parts) {
    const m = new T.Mesh(mergeGeometries(all), material(s));
    m.castShadow = s !== "glass"; m.receiveShadow = true;
    scene.add(m);
  }
  // Not seen, only in the way of a lamp's light
  const upper = new T.Mesh(tall.length ? mergeGeometries(tall) : new T.BufferGeometry(), new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  upper.castShadow = true;
  scene.add(upper);
  scene.traverse(o => { if (o instanceof T.Mesh) o.material.shadowSide = T.DoubleSide; });

  const camera = new T.PerspectiveCamera(), near = seen.away * .2, far = seen.away * 2;
  camera.position.set(...seen.eye); camera.lookAt(...seen.at); camera.near = near; camera.far = far;
  const aim = (dx: number, dy: number) => {   // moved by part of a pixel, for smooth edges
    const { left, right, low, high } = seen.frame, x = dx * (right - left) / W, y = dy * (high - low) / H;
    camera.projectionMatrix.makePerspective((left + x) * near, (right + x) * near, (high + y) * near, (low + y) * near, near, far, camera.coordinateSystem);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  };

  const reach = seen.away / 2.3 * .75 + 2, middle = new T.Vector3(...seen.at);
  const far_light = (color: string, strength: number, soft: number) => {
    const l = new T.DirectionalLight(color, strength), c = l.shadow.camera;
    l.castShadow = true; l.shadow.mapSize.set(2048, 2048); l.shadow.radius = soft; l.shadow.bias = -.0006; l.shadow.normalBias = .02;
    Object.assign(c, { left: -reach, right: reach, top: reach, bottom: -reach, near: .5, far: reach * 6 });
    l.target.position.copy(middle);
    scene.add(l, l.target);
    return l;
  };
  const sun = far_light(evening ? "#b3c0ea" : "#fff0d8", evening ? .7 : 2.7, 2), sky = far_light(evening ? "#b4bfde" : "#dbe8ff", evening ? 1.35 : 2.1, 3);
  const fill = new T.AmbientLight(evening ? "#b0bad8" : "#e8eefc", evening ? .42 : .5);
  scene.add(fill);
  const bulb = (strength: number) => { const l = new T.PointLight("#ffcd94", strength, 0, 2); l.castShadow = true; l.shadow.mapSize.set(512, 512); l.shadow.bias = -.001; l.shadow.normalBias = .02; l.shadow.radius = 3; l.shadow.camera.near = .05; l.shadow.camera.far = 30; scene.add(l); return l; };
  const lamp = bulb(evening ? 15 : 9), bounce = bulb(evening ? 5 : 3);

  const store = () => new T.WebGLRenderTarget(W, H, { type: T.HalfFloatType, depthBuffer: false });
  const one = new T.WebGLRenderTarget(W, H, { type: T.HalfFloatType }), dark = store(), more = store();
  const quad = new FullScreenQuad();
  const mix = new T.ShaderMaterial({ vertexShader: QUAD, fragmentShader: "uniform sampler2D one; uniform float share; varying vec2 at; void main() { gl_FragColor = vec4(min(texture2D(one, at).rgb, vec3(24.)), share); }", uniforms: { one: { value: one.texture }, share: { value: 1 } }, transparent: true, depthTest: false, depthWrite: false, blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor });
  // Around the home is one dark blue, #12151b, which a card wider than the picture has too. A lamp's picture is what "screen" (1 - (1-a)(1-b)) must add to the dark one
  const develop = new T.ShaderMaterial({
    vertexShader: QUAD, depthTest: false, depthWrite: false,
    fragmentShader: `uniform sampler2D dark; uniform sampler2D more; uniform float exposure; uniform bool light; varying vec2 at; ${FILM}
      float noise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
      void main() {
        vec3 a = film(texture2D(dark, at).rgb), c = a;
        if (light) { vec3 b = film(texture2D(dark, at).rgb + texture2D(more, at).rgb); c = 1. - (1. - b) / max(1. - a, vec3(.02)); }
        else c += (1. - smoothstep(0., .012, max(max(a.r, a.g), a.b))) * vec3(18., 21., 27.) / 255.;
        gl_FragColor = vec4(clamp(c, 0., 1.) + (noise(gl_FragCoord.xy) - .5) / 255., 1.);
      }`,
    uniforms: { dark: { value: dark.texture }, more: { value: more.texture }, exposure: { value: evening ? 1.45 : 1 }, light: { value: false } },
  });

  let closed = false;
  const lit = (night: boolean) => { sun.visible = sky.visible = fill.visible = !night; lamp.visible = bounce.visible = upper.visible = night; };
  // Many quick pictures into one
  async function average(into: T.WebGLRenderTarget, of: typeof HOME, set: (i: number) => void) {
    const start = performance.now();
    for (let i = 0; i < of.most && (i < of.least || performance.now() - start < of.ms); i++) {
      if (closed) throw new Error("Closed");
      aim(even(i, 2) - .5, even(i, 3) - .5);
      set(i);
      gl.setRenderTarget(one); gl.render(scene, camera);
      gl.setRenderTarget(into); gl.autoClear = false; mix.uniforms.share.value = 1 / (i + 1); quad.material = mix; quad.render(gl); gl.autoClear = true;
      gl.getContext().finish(); await new Promise(done => setTimeout(done, 0));   // the page stays alive
    }
  }
  async function print(light: boolean): Promise<Drawn> {
    develop.uniforms.light.value = light;
    gl.setRenderTarget(null); quad.material = develop; quad.render(gl);
    if (gl.getContext().isContextLost()) throw new Error("The home couldn't be drawn. Try again");
    const as = (type: string, quality: number) => new Promise<Blob | null>(done => surface.toBlob(done, type, quality));
    // Safari writes no WebP: it answers with a PNG
    const webp = await as("image/webp", light ? .8 : .92), blob = webp?.type === "image/webp" ? webp : await as("image/jpeg", light ? .82 : .92);
    if (!blob) throw new Error("The home couldn't be drawn. Try again");
    return { blob, ratio: W / H };
  }

  let ready: Promise<void> | undefined;
  const base = () => ready ??= (async () => {
    lit(false);
    await average(dark, HOME, i => {
      // The sun as wide as it needs to be for soft edges, the sky from everywhere above
      sun.position.set(middle.x - reach * 1.3 + (even(i, 5) - .5) * reach * .35, reach * 2.3, middle.z - reach * .9 + (even(i, 7) - .5) * reach * .35);
      const r = Math.sqrt(even(i, 11)) * .97, a = even(i, 13) * 2 * Math.PI;
      sky.position.set(middle.x + r * Math.cos(a) * reach * 2.4, Math.sqrt(1 - r * r) * reach * 2.4, middle.z + r * Math.sin(a) * reach * 2.4);
    });
  })();
  // One at a time: they share the renderer
  let last: Promise<unknown> = Promise.resolve();
  const turn = <R>(work: () => Promise<R>) => { const mine = last.then(work, work); last = mine.catch(() => {}); return mine; };

  return {
    picture: () => turn(async () => { await base(); return print(false); }),
    lamp: at => turn(async () => {
      await base();
      const [x, z] = hangs(h, seen.toHome(at)), room = h.rooms.find(r => inside([x, z], r.polygon)), next = seeded(3);
      lit(true);
      await average(more, LIGHT, i => {
        const a = even(i, 5) * 2 * Math.PI, r = Math.sqrt(even(i, 7)) * .16;
        lamp.position.set(x + Math.cos(a) * r, LAMP + (even(i, 11) - .5) * .2, z + Math.sin(a) * r);
        // What the room gives back: a weaker light from anywhere in it
        let p: Point = [x, z];
        for (let n = 0; n < 24; n++) { const q: Point = [x + (next() - .5) * 7, z + (next() - .5) * 7]; if (room ? inside(q, room.polygon) && clear(h, q, .2) : n > 4) { p = q; break; } }
        bounce.position.set(p[0], .5 + next() * 1.6, p[1]);
      });
      return print(true);
    }),
    close: () => {
      closed = true;
      void last.then(() => {
        scene.traverse(o => { if (o instanceof T.Mesh) { o.geometry.dispose(); (o.material as T.Material).dispose(); } });
        for (const x of [...textures, one, dark, more, mix, develop, quad]) x.dispose();
        gl.dispose(); gl.forceContextLoss();
      });
    },
  };
}
