// Build-time guard: Spinner is the only loading indicator. With reduced motion turned on, any other endless spin runs at
// 1 ms and jumps to a random angle every frame (globals.css).
import { readdirSync, readFileSync } from "fs";
import { join } from "path";

const src = new URL("../src", import.meta.url).pathname;
const problems = readdirSync(src, { recursive: true }).filter(f => /\.tsx?$/.test(f)).flatMap(f =>
  readFileSync(join(src, f), "utf8").split("\n").flatMap((line, n) => /\banimate-spin\b|\bLoader2\b/.test(line) ? [`src/${f}:${n + 1}`] : []));
if (problems.length) {
  console.error(`Use Spinner (src/components/ui/spinner.tsx), not Loader2 or animate-spin:\n${problems.join("\n")}`);
  process.exit(1);
}
