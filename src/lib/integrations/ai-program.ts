import { execFile } from "child_process";
import crypto from "crypto";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { promisify } from "util";
import { SignInEnded, describeError } from "@/lib/errors";

// What Claude (claude-code.ts) and ChatGPT (codex.ts) have in common: each is reached through its maker's own program,
// exactly as published, and the account's owner signs in to that program.
// - The sign-in is kept in the database, encrypted with the integration's other settings. The programs work with files, so
//   they get them back in a folder in memory while they run; when one renews its sign-in, the new one is saved at once.
// - A program is downloaded from npm when it is first needed. Its version is fixed, checked by its hash.

export interface Program {
  key: string; name: string; version: string;
  hashes: Record<string, string>;                         // by processor: npm view <package>@<version> dist.integrity
  source: (arch: string) => { url: string; file: string };   // the archive, and the program in it
}

// A sign-in as the program writes it: its files, by name
export type SignIn = Record<string, string>;
// Where the sign-in of one integration is kept
export interface Keeper { id: number; read: () => Promise<SignIn | undefined>; save: (s: SignIn, fresh?: boolean) => Promise<void>; backup: () => Promise<string | undefined> }
// How one program keeps its sign-in; read: what of it is worth keeping, null: there is none
export interface SignInFiles { main: string; ended: string; read: (dir: string) => Promise<SignIn | null> }

// One question to an AI, with Tiberius's own tools and none of the program's: it can't run commands or read files here
export interface AiTool { name: string; description: string; schema: object }
export interface AiDid { text: string; failed?: boolean }
export interface AiQuestion {
  model: string; effort?: string; system: string; prompt: string; rounds: number; signal: AbortSignal;
  pictures?: { type: string; data: Buffer }[];   // shown to it with the question
  tools: AiTool[]; run: (name: string, input: unknown) => AiDid | Promise<AiDid>;
  text: (text: string) => void; busy: () => void;
}
export type AiEnd = "done" | "unfinished" | "declined" | "long";

// The temp folder, or the home folder where the temp folder may not run programs (mounted noexec)
const PLACES = [os.tmpdir(), os.homedir()].map(d => path.join(d, "tiberius-ai"));
const MEMORY = "/dev/shm";

interface Use { dir: Promise<string>; users: number; kept?: string; timer?: NodeJS.Timeout }
interface Shared { getting: Map<string, Promise<string>>; uses: Map<number, Use> }
const g = (globalThis as { __tiberiusAiPrograms?: Shared }).__tiberiusAiPrograms ??= { getting: new Map(), uses: new Map() };

export const remove = (dir: string) => fs.rm(dir, { recursive: true, force: true });
// A folder in memory, for one use (the temp folder where there is no such memory)
export const scratch = () => fs.mkdtemp(path.join(MEMORY, "tiberius-ai-")).catch(() => fs.mkdtemp(path.join(os.tmpdir(), "tiberius-ai-")));

// Nothing of Tiberius's own settings goes to a program
export function programEnv(dir: string, more: Record<string, string>) {
  const kept = Object.fromEntries(["PATH", "TZ", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "NODE_EXTRA_CA_CERTS"].flatMap(k => process.env[k] ? [[k, process.env[k]]] : []));
  return { ...kept, HOME: dir, ...more } as unknown as NodeJS.ProcessEnv;
}

// ---- The programs ----

export async function program(p: Program): Promise<string> {
  for (const place of PLACES) if (await fs.stat(fileOf(p, place)).catch(() => null)) return fileOf(p, place);
  let getting = g.getting.get(p.key);
  if (!getting) g.getting.set(p.key, getting = download(p).finally(() => { g.getting.delete(p.key); }));
  return getting;
}
const fileOf = (p: Program, place: string) => path.join(place, p.key, p.version);

async function download(p: Program): Promise<string> {
  const hash = p.hashes[os.arch()];
  if (!hash) throw new Error(`${p.name} doesn't run on this kind of processor`);
  const { url, file } = p.source(os.arch());
  const res = await fetch(url, { signal: AbortSignal.timeout(300_000) });
  if (!res.ok) throw new Error(`${p.name} couldn't be downloaded (HTTP ${res.status})`);
  const archive = Buffer.from(await res.arrayBuffer());
  if (`sha512-${crypto.createHash("sha512").update(archive).digest("base64")}` !== hash) throw new Error(`The download of ${p.name} is damaged. Try again.`);
  let problem: unknown;
  for (const place of PLACES) {
    const dir = path.join(place, p.key), packed = path.join(dir, "archive.tgz"), unpacked = path.join(dir, file);
    await remove(dir);
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    try {
      await fs.writeFile(packed, archive);
      await promisify(execFile)("tar", ["-xzf", packed, "-C", dir, file]);
      await fs.rm(packed);
      await fs.chmod(unpacked, 0o755);
      await promisify(execFile)(unpacked, ["--version"], { env: programEnv(dir, {}), timeout: 60_000 });
      await fs.rename(unpacked, fileOf(p, place));
      await remove(path.join(dir, file.split("/")[0]));
      return fileOf(p, place);
    } catch (err) {
      problem = err;
      await remove(dir);
      if ((err as NodeJS.ErrnoException).code !== "EACCES") break;
    }
  }
  throw problem;
}

// ---- The sign-ins ----

// Runs something with the sign-in. What runs at the same time shares one folder: a renewed sign-in ends the one before, so
// two copies would sign each other out
export async function withSignIn<T>(k: Keeper, files: SignInFiles, work: (dir: string) => Promise<T>): Promise<T> {
  let use = g.uses.get(k.id);
  if (!use) {
    const mine: Use = use = { users: 0, dir: open() };
    g.uses.set(k.id, mine);
    async function open() {
      const saved = await k.read();
      if (!saved) throw new SignInEnded(files.ended);
      const dir = await scratch();
      for (const [name, text] of Object.entries(saved)) await fs.writeFile(path.join(dir, path.basename(name)), text, { mode: 0o600 });
      mine.kept = saved[files.main];
      mine.timer = setInterval(() => { keep(k, files, mine); }, 1000);
      return dir;
    }
  }
  use.users++;
  try { return await work(await use.dir); }
  finally {
    await keep(k, files, use);
    if (!--use.users) {
      clearInterval(use.timer);
      if (g.uses.get(k.id) === use) g.uses.delete(k.id);
      await use.dir.then(remove, () => {});
    }
  }
}

async function keep(k: Keeper, files: SignInFiles, use: Use) {
  const dir = await use.dir.catch(() => null), now = dir && await files.read(dir);
  if (!now || now[files.main] === use.kept || g.uses.get(k.id) !== use) return;   // the same, or signed in again meanwhile
  const before = use.kept;
  use.kept = now[files.main];
  await k.save(now).catch(err => { use.kept = before; console.error(`[ai] The renewed sign-in wasn't saved: ${describeError(err)}`); });
}

// A new sign-in in place of the one before: what still runs with that one doesn't save it again
export async function saveNewSignIn(k: Keeper, files: SignInFiles, dir: string, name: string) {
  const signIn = await files.read(dir);
  if (!signIn) throw new Error(`${name} didn't keep the sign-in. Try again.`);
  g.uses.delete(k.id);
  await k.save(signIn, true);
}

// A program's output, one JSON object on each line
export async function* lines<T>(out: NodeJS.ReadableStream): AsyncGenerator<T> {
  let rest = "";
  out.setEncoding("utf8");
  for await (const chunk of out as AsyncIterable<string>) {
    const parts = (rest + chunk).split("\n");
    rest = parts.pop() ?? "";
    for (const part of parts) if (part.startsWith("{")) yield JSON.parse(part) as T;
  }
}
