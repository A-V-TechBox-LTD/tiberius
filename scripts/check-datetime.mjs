// Build-time guard (runs before every `npm run build`, locally and in CI): every date and time shown to people,
// or typed by them, must follow Settings → Timezone. So all formatting, parsing and timezone reads live in
// src/lib/datetime.ts; anything below elsewhere in src/ fails the build with the file, line and fix.
import { readdirSync, readFileSync, statSync } from "fs";
import { join, relative } from "path";

const ROOT = new URL("..", import.meta.url).pathname;
const ALLOWED = new Set(["src/lib/datetime.ts"]);
const RULES = [
  [/\.toLocale(Date|Time)?String\s*\(/, "toLocale*String follows the browser/server locale; use formatDate / formatTime / formatDateTime"],
  [/\bIntl\.DateTimeFormat\b/, "Intl.DateTimeFormat bypasses the configured format; add a helper to src/lib/datetime.ts"],
  [/\.get(Hours|Minutes|Seconds|Date|Day|Month|FullYear)\s*\(/, "local-time getters use the server/browser timezone; use clockIn / calendarDateIn"],
  [/\.toISOString\(\)\s*\.(slice|substring|split)\s*\(/, "a UTC day is not the configured day; use calendarDateIn(date, prefs.timezone)"],
  [/type\s*=\s*["'](date|time|datetime-local|month|week)["']/, "native date/time inputs show the browser's format; use a text input with parseCalendarDate"],
  [/from\s+["'](date-fns|dayjs|moment|luxon)/, "date libraries bypass the configured settings; use src/lib/datetime.ts"],
];

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(name)) yield path;
  }
}

const problems = [];
for (const path of files(join(ROOT, "src"))) {
  const file = relative(ROOT, path);
  if (ALLOWED.has(file)) continue;
  readFileSync(path, "utf8").split("\n").forEach((line, i) => {
    for (const [re, why] of RULES) if (re.test(line)) problems.push(`${file}:${i + 1}  ${why}\n    ${line.trim()}`);
  });
}

if (problems.length) {
  console.error(`Dates and times must follow Settings → Timezone (see references/conventions.md → Dates and Times):\n\n${problems.join("\n")}\n`);
  process.exit(1);
}
console.log("check-datetime: ok");
