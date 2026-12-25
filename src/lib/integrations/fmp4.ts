// Fragmented MP4, as FFmpeg writes it (one fragment a picture): cut into its parts, so that one stream can be given to
// several viewers and one who comes later starts at the last whole picture.

export interface Part { kind: "init" | "fragment"; data: Buffer; key: boolean }   // key: a whole picture, not a change to the one before

// The boxes in part of a buffer: name, and where its content begins and ends
function* boxes(b: Buffer, from: number, to: number) {
  for (let at = from; at + 8 <= to;) {
    const size = b.readUInt32BE(at);
    if (size < 8 || at + size > to) return;
    yield { name: b.toString("latin1", at + 4, at + 8), start: at + 8, end: at + size };
    at += size;
  }
}
const child = (b: Buffer, name: string, from: number, to: number) => { for (const x of boxes(b, from, to)) if (x.name === name) return x; };

const NOT_KEY = 0x10000;   // sample_is_non_sync_sample
function isKey(b: Buffer, start: number, end: number): boolean {
  const traf = child(b, "traf", start, end), tfhd = traf && child(b, "tfhd", traf.start, traf.end), trun = traf && child(b, "trun", traf.start, traf.end);
  if (!tfhd || !trun) return false;
  const run = b.readUInt32BE(trun.start) & 0xffffff;
  let at = trun.start + 8 + (run & 0x1 ? 4 : 0);
  if (run & 0x4) return !(b.readUInt32BE(at) & NOT_KEY);
  if (run & 0x400) { at += (run & 0x100 ? 4 : 0) + (run & 0x200 ? 4 : 0); return !(b.readUInt32BE(at) & NOT_KEY); }
  const head = b.readUInt32BE(tfhd.start) & 0xffffff;
  if (!(head & 0x20)) return false;
  at = tfhd.start + 8 + (head & 0x1 ? 8 : 0) + (head & 0x2 ? 4 : 0) + (head & 0x8 ? 4 : 0) + (head & 0x10 ? 4 : 0);
  return !(b.readUInt32BE(at) & NOT_KEY);
}

// Takes the bytes as they come and gives back the whole parts in them
export function splitter() {
  let kept: Buffer[] = [], size = 0, head: Buffer[] = [], key = false;
  return (chunk: Buffer): Part[] => {
    kept.push(chunk);
    size += chunk.length;
    const first = kept[0].length >= 8 ? kept[0] : Buffer.concat(kept);
    if (first.length < 8 || size < first.readUInt32BE(0)) return [];   // joined only once a whole box is there
    const b = Buffer.concat(kept), parts: Part[] = [];
    let at = 0;
    while (at + 8 <= b.length) {
      const n = b.readUInt32BE(at), name = b.toString("latin1", at + 4, at + 8);
      if (n < 8) throw new Error("the video couldn't be read");
      if (at + n > b.length) break;
      const box = Buffer.from(b.subarray(at, at + n));
      if (name === "ftyp" || name === "moof") { head = [box]; key = name === "moof" && isKey(box, 8, box.length); }
      else if (name === "moov") parts.push({ kind: "init", data: Buffer.concat([...head, box]), key: false });
      else if (name === "mdat") parts.push({ kind: "fragment", data: Buffer.concat([...head, box]), key });
      at += n;
    }
    kept = at < b.length ? [Buffer.from(b.subarray(at))] : [];
    size = b.length - at;
    return parts;
  };
}

const hex = (n: number) => n.toString(16).padStart(2, "0").toUpperCase();

// The type a browser asks for, with the exact codec the stream says it is
export function typeOf(init: Buffer): string {
  const avc = init.indexOf("avcC", 0, "latin1");
  if (avc > 0) return `video/mp4; codecs="avc1.${hex(init[avc + 5])}${hex(init[avc + 6])}${hex(init[avc + 7])}"`;
  const c = init.indexOf("hvcC", 0, "latin1") + 4;
  if (c < 4) throw new Error("the video has no codec a browser knows");
  const profile = init[c + 1], compatible = init.readUInt32BE(c + 2);
  let reversed = 0;
  for (let i = 0; i < 32; i++) if (compatible >>> i & 1) reversed = (reversed | 1 << 31 - i) >>> 0;
  const limits = [...init.subarray(c + 6, c + 12)];
  while (limits.length && !limits.at(-1)) limits.pop();
  return `video/mp4; codecs="${[`hvc1.${["", "A", "B", "C"][profile >> 6]}${profile & 31}`, reversed.toString(16).toUpperCase(), `${profile & 32 ? "H" : "L"}${init[c + 12]}`, ...limits.map(x => x.toString(16).toUpperCase())].join(".")}"`;
}
