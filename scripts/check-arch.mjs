// Build-time guard: one build on x86 makes the ARM image too, and Turbopack answers process.arch, process.platform and any
// comparison with os.arch() or os.platform() with the build machine's own values. Only a table keeps the question for
// where the app runs: { x64: …, arm64: … }[os.arch()].
import { readdirSync, readFileSync } from "fs";
import { join } from "path";

const src = new URL("../src", import.meta.url).pathname;
const problems = readdirSync(src, { recursive: true }).filter(f => /\.tsx?$/.test(f)).flatMap(f =>
  readFileSync(join(src, f), "utf8").split("\n").flatMap((line, n) => /\bprocess\.(arch|platform)\b|[=!]==?\s*os\.(arch|platform)\(|os\.(arch|platform)\(\)\s*[=!]=/.test(line.replace(/\/\/.*/, "")) ? [`src/${f}:${n + 1}`] : []));
if (problems.length) {
  console.error(`Use a table, { x64: …, arm64: … }[os.arch()], not process.arch or a comparison:\n${problems.join("\n")}`);
  process.exit(1);
}
