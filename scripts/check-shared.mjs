// A Map or Set that starts empty at the top of a server module is state, and exists once per copy of the module in the
// build: the hub and a page's request would each have their own. It belongs in shared() (src/lib/shared.ts)
import fs from "fs";
import path from "path";

const bad = [];
for (const f of fs.readdirSync("src/lib", { recursive: true })) {
  if (!/\.tsx?$/.test(f)) continue;
  const text = fs.readFileSync(path.join("src/lib", f), "utf8");
  if (text.startsWith('"use client"')) continue;
  text.split("\n").forEach((line, n) => { if (/^(export )?(const|let) \w+(: .+)? = new (Map|Set)(<.*>)?\(\)/.test(line)) bad.push(`src/lib/${f}:${n + 1}: ${line.trim()}`); });
}
if (bad.length) { console.error(`State outside shared() (see src/lib/shared.ts):\n${bad.join("\n")}`); process.exit(1); }
