// A floorplan's pictures on their way from the page to the server

export const PICTURES = "image/png,image/jpeg,image/webp,image/svg+xml,.svg";
const WRONG = "Use a PNG, JPEG, WebP or SVG picture";
export const isSvg = (f: File) => f.type === "image/svg+xml" || /\.svg$/i.test(f.name);

const SHARP = 2560;
// The picture to upload. An SVG is drawn here, large and on white: as a file it can hold scripts, so it never leaves the page
export async function asPicture(f: File): Promise<Blob> {
  if (!isSvg(f)) return f;
  const page = new DOMParser().parseFromString(await f.text(), "image/svg+xml"), svg = page.documentElement as unknown as SVGSVGElement;
  if (svg.localName !== "svg" || page.querySelector("parsererror")) throw new Error(WRONG);
  const box = svg.viewBox?.baseVal, own = (side: "width" | "height") => /%$/.test(svg.getAttribute(side) ?? "%") ? 0 : svg[side].baseVal.value;
  const w = box?.width || own("width") || 300, h = box?.height || own("height") || 150, by = SHARP / Math.max(w, h);
  if (!box?.width) svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * by)); c.height = Math.max(1, Math.round(h * by));
  svg.setAttribute("width", String(c.width)); svg.setAttribute("height", String(c.height));
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(page))}`;
  await image.decode().catch(() => { throw new Error(WRONG); });
  const pen = c.getContext("2d")!;
  pen.fillStyle = "white"; pen.fillRect(0, 0, c.width, c.height); pen.drawImage(image, 0, 0, c.width, c.height);
  const drawn = await new Promise<Blob | null>(done => c.toBlob(done, "image/webp", 0.95));
  if (!drawn) throw new Error("The picture couldn't be read. Try another one");
  return drawn;
}

// for: what it is, when it isn't the floorplan's own picture. Answers its number
export async function sendPicture(url: string, picture: Blob, what?: "light" | "ai"): Promise<number> {
  const form = new FormData();
  form.set("file", picture, "picture");
  const res = await fetch(`${url}/images${what ? `?for=${what}` : ""}`, { method: "POST", body: form }).catch(() => null);
  const j = await res?.json().catch(() => null) as { id?: number; error?: string } | null;
  if (!res?.ok || !j?.id) throw new Error(j?.error ?? "Couldn't upload the picture");
  return j.id;
}

const LONG = 1568;   // Claude makes larger pictures smaller itself
// A picture as an AI takes it: not larger than it looks at, on white
export async function forAi(picture: Blob): Promise<Blob> {
  const image = await createImageBitmap(picture).catch(() => null);
  if (!image) throw new Error(WRONG);
  const by = Math.min(1, LONG / Math.max(image.width, image.height)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(image.width * by)); c.height = Math.max(1, Math.round(image.height * by));
  const pen = c.getContext("2d")!;
  pen.fillStyle = "white"; pen.fillRect(0, 0, c.width, c.height); pen.drawImage(image, 0, 0, c.width, c.height);
  image.close();
  const small = await new Promise<Blob | null>(done => c.toBlob(done, "image/jpeg", 0.9));
  if (!small) throw new Error("The picture couldn't be read. Try another one");
  return small;
}
