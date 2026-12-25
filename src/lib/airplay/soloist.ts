import { execFile } from "child_process";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { promisify } from "util";
import { describeError } from "@/lib/errors";

// Spotify Soloist (developer.spotify.com/documentation/soloist): Spotify's own player without a screen. It may not be
// put in our image, so it is downloaded from Spotify when a HomePod uses it. A build works for 90 days: it is
// downloaded again after 30, and at once when Soloist says it has expired

// The temp folder, or the home folder where the temp folder may not run programs (mounted noexec)
const PLACES = [os.tmpdir(), os.homedir()].map(d => path.join(d, "tiberius-soloist"));
const FRESH = 30 * 86_400_000;
const g = (globalThis as { __tiberiusSoloist?: { getting: Promise<string> | null; place: number } }).__tiberiusSoloist ??= { getting: null, place: 0 };
const program = () => path.join(PLACES[g.place], "soloist");

export const soloistAge = async () => { try { return Date.now() - (await fs.stat(program())).mtimeMs; } catch { return Infinity; } };

async function download(): Promise<string> {
  const arch = { x64: "x86_64", arm64: "arm64" }[os.arch() as string];
  if (!arch) throw new Error("Spotify's player doesn't run on this kind of processor");
  const res = await fetch(`https://soloist-builds.spotifycdn.com/soloist_release_${arch}.tar.gz`, { redirect: "error", signal: AbortSignal.timeout(180_000) });
  if (!res.ok) throw new Error(`Spotify's player couldn't be downloaded (HTTP ${res.status})`);
  const archive = Buffer.from(await res.arrayBuffer());
  await unpack(archive);
  const runs = () => promisify(execFile)(LOADER, run(program(), ["--version"]), { timeout: 15_000 });
  await runs().catch(async err => {
    if (g.place || !/failed to map segment/.test(String(err))) return;   // anything else is said when it is used
    await fs.rm(PLACES[0], { recursive: true, force: true });
    g.place = 1;
    await unpack(archive);
  });
  return program();
}

async function unpack(archive: Buffer) {
  const dir = PLACES[g.place];
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const work = await fs.mkdtemp(path.join(dir, "new-"));
  try {
    const file = path.join(work, "soloist.tar.gz");
    await fs.writeFile(file, archive);
    await promisify(execFile)("tar", ["-xzf", file, "-C", work, "soloist"]);
    await fs.chmod(path.join(work, "soloist"), 0o755);
    await fs.utimes(path.join(work, "soloist"), new Date(), new Date());   // the archive's own date says nothing
    await fs.rename(path.join(work, "soloist"), program());                // one still running keeps its own copy
  } finally { await fs.rm(work, { recursive: true, force: true }); }
}

// The program, downloaded when missing or old. An old one that can't be replaced now is still used
export async function soloist(expired = false): Promise<string> {
  const old = await soloistAge() > FRESH;
  if (!old && !(expired && await soloistAge() > 60_000)) return program();
  return g.getting ??= download().catch(async err => {
    if (expired || await soloistAge() === Infinity) throw err;
    console.error(`[homepod] Spotify's player not updated: ${describeError(err)}`);
    return program();
  }).finally(() => { g.getting = null; });
}

// Soloist and the sound server need the usual Linux C library, which Alpine doesn't have: theirs is in the image, and
// its own loader starts them. The loader comes from a table, never from a comparison: the build answers those with its own
// machine's processor (x86), and the image for ARM comes from the same build (scripts/check-arch.mjs)
export const SOUND = process.env.TIBERIUS_SOUND_DIR || "/opt/sound/lib";
export const LOADER = path.join(SOUND, { x64: "ld-linux-x86-64.so.2", arm64: "ld-linux-aarch64.so.1" }[os.arch() as string] ?? "");
export const run = (program: string, args: string[]) => ["--library-path", SOUND, program, ...args];
