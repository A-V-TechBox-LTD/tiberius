import { execFile, spawn, type ChildProcess } from "child_process";
import crypto from "crypto";
import fs from "fs/promises";
import http from "http";
import type { AddressInfo } from "net";
import path from "path";
import { promisify } from "util";
import { SignInEnded } from "@/lib/errors";
import { lines, program, programEnv, remove, saveNewSignIn, scratch, withSignIn, type AiEnd, type AiQuestion, type Keeper, type Program, type SignInFiles } from "./ai-program";
import { EFFORTS, type AiModel } from "./types";

// Claude through Claude Code, Anthropic's own program: the account's owner signs in to it with their Claude plan, and it
// answers what Tiberius asks. No app and no key: its sign-in page shows a code, which is pasted here and handed to it.
// The download, and where the sign-in is kept: ai-program.ts
// A backup token (claude setup-token, good for a year) can be kept beside the sign-in: it is used once the sign-in is over

const CLAUDE: Program = {
  key: "claude", name: "Claude Code", version: "2.1.357",
  hashes: {
    x64: "sha512-Usmx4SJexu9aoA+tccecTJuzkQpfchHfAk+jFY25t6udNjRJ8c/KdUGoysnrvlzD3LthCdrfo20Rr2OxZRy7rw==",
    arm64: "sha512-kFNalfFJDJbd71ACdGErKimAiMFTYO9hWmIT9+75GsPX7EheR26z77aFHq37r+2OOh90KV8+25nEcmU/+J/Ohw==",
  },
  source: arch => ({ url: `https://registry.npmjs.org/@anthropic-ai/claude-code-linux-${arch}-musl/-/claude-code-linux-${arch}-musl-2.1.357.tgz`, file: "package/claude" }),
};
export const claudeCode = () => program(CLAUDE);

// One per integration, and one more for its backup token
type For = "sign-in" | "backup";
interface Attempt { child: ChildProcess; dir: string; said: string; over: Promise<number | null> }
const attempts = (globalThis as { __tiberiusClaude?: Map<string, Attempt> }).__tiberiusClaude ??= new Map();

const env = (dir: string) => programEnv(dir, { CLAUDE_CONFIG_DIR: dir, CLAUDE_CODE_TMPDIR: dir, BROWSER: "true", DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", ENABLE_TOOL_SEARCH: "false" });

// ---- The sign-in ----

const LOGIN = ".credentials.json", WHO = ".claude.json";
export const CLAUDE_ENDED = "The Claude sign-in has ended. Sign in again.";
const FILES: SignInFiles = {
  main: LOGIN, ended: CLAUDE_ENDED,
  read: async dir => {
    try {
      const login = await fs.readFile(path.join(dir, LOGIN), "utf8");
      JSON.parse(login);                                  // whole, not half written
      const who = JSON.parse(await fs.readFile(path.join(dir, WHO), "utf8").catch(() => "{}")) as { oauthAccount?: object };
      return { [LOGIN]: login, [WHO]: JSON.stringify({ oauthAccount: who.oauthAccount }) };
    } catch { return null; }
  },
};

function drop(key: string) {
  const a = attempts.get(key);
  if (!a) return;
  attempts.delete(key);
  stop(a).then(() => remove(a.dir)).catch(() => {});
}

// For the token Claude Code runs in script's terminal. It is ended first, so that script collects it and ends by itself:
// a program left without its parent would stay behind as a dead process
async function stop({ child, over }: Attempt) {
  const inside = child.pid && child.spawnfile === "script" ? await childrenOf(child.pid) : [];
  for (const pid of inside) try { process.kill(pid, "SIGKILL"); } catch { /* over already */ }
  if (inside.length) await Promise.race([over, new Promise(r => setTimeout(r, 2000))]);
  child.kill("SIGKILL");
  await over;
}
async function childrenOf(parent: number) {
  const pids = (await fs.readdir("/proc")).filter(p => /^\d+$/.test(p));
  const parents = await Promise.all(pids.map(p => fs.readFile(`/proc/${p}/stat`, "utf8").then(s => Number(s.slice(s.lastIndexOf(")") + 2).split(" ")[1]), () => 0)));
  return pids.filter((_, n) => parents[n] === parent).map(Number);
}

// Starts Claude Code's sign-in, in a folder of its own so that the present one works until the new one is complete.
// Answers with Claude's page; the program then waits for its code
export async function startClaudeSignIn(id: number, what: For = "sign-in"): Promise<string> {
  const claude = await claudeCode(), key = `${id} ${what}`;
  drop(key);
  const dir = await scratch();
  // The token is only given in a terminal (script, util-linux), wide enough to keep its lines whole
  const child = what === "sign-in" ? spawn(claude, ["auth", "login", "--claudeai"], { cwd: dir, env: env(dir), stdio: "pipe" })
    : spawn("script", ["-qfec", `stty cols 4000 rows 50; exec "${claude}" setup-token`, "/dev/null"], { cwd: dir, env: { ...env(dir), SHELL: "/bin/sh", TERM: "xterm-256color" }, stdio: "pipe" });
  const a: Attempt = { child, dir, said: "", over: new Promise(done => { child.once("exit", done); child.once("error", () => done(null)); }) };
  attempts.set(key, a);
  child.stdin!.on("error", () => {});
  for (const s of [child.stdout!, child.stderr!]) s.on("data", d => { a.said += d; });
  setTimeout(() => { if (attempts.get(key) === a) drop(key); }, 15 * 60_000).unref();
  for (let n = 0; n < 300 && child.exitCode === null; n++) {
    const url = /https:\/\/(?:claude\.ai|claude\.com|platform\.claude\.com)\/[^\s\x07\x1b]+(?=[\s\x07\x1b])/.exec(a.said)?.[0];
    if (url) return url;
    await new Promise(r => setTimeout(r, 100));
  }
  const said = plain(a.said).trim().split("\n").at(-1);
  drop(key);
  throw new Error(`Claude's sign-in didn't start${said ? `: ${said}` : ""}`);
}

// What was said in the terminal, without its colours and moves
const plain = (said: string) => said.replace(/\x1b\[\d*G/g, " ").replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "").replace(/\x1b\[[0-9;?<>=]*[ -/]*[@-~]/g, "").replace(/\x1b[@-_]/g, "").replace(/\r/g, "");

const YEAR = 365 * 86_400_000;

// The code for the backup token, typed into the terminal, which then shows the token
export async function finishClaudeBackup(id: number, code: string): Promise<{ token: string; ends: number }> {
  const key = `${id} backup`, a = attempts.get(key);
  if (!a || a.child.exitCode !== null) throw new Error("This took too long. Press Add again.");
  a.said = "";
  a.child.stdin!.write(code);
  await new Promise(r => setTimeout(r, 300));             // Enter counts only on its own
  a.child.stdin!.write("\r");
  try {
    for (let n = 0; n < 600; n++) {
      const token = /sk-ant-oat\d*-[\w-]{20,}(?=[^\w-])/.exec(a.said)?.[0];
      if (token) return { token, ends: Date.now() + YEAR };
      const problem = /OAuth error: *(.+)/.exec(plain(a.said))?.[1];
      if (problem) throw new Error(problem.replace(/ +/g, " ").trim());
      if (a.child.exitCode !== null) break;
      await new Promise(r => setTimeout(r, 100));
    }
    throw new Error("Claude didn't give a token. Try again.");
  } finally { drop(key); }
}

export async function finishClaudeSignIn(k: Keeper, code: string) {
  const id = `${k.id} sign-in`;
  const a = attempts.get(id);
  if (!a || a.child.exitCode !== null) throw new Error("This sign-in is over. Press Sign in with Claude again.");
  a.said = "";
  a.child.stdin!.write(`${code}\n`);
  const late = setTimeout(() => a.child.kill("SIGKILL"), 60_000);
  const exit = await a.over;
  clearTimeout(late);
  if (exit !== 0) {
    const said = a.said.trim().split("\n").at(-1)?.replace(/^.*Couldn't log in: /, "");
    drop(id);
    throw new Error(said || "Claude didn't complete the sign-in. Try again.");
  }
  try { await saveNewSignIn(k, FILES, a.dir, "Claude Code"); } finally { drop(id); }
}

export async function endClaudeSignIn(k: Keeper) {
  drop(`${k.id} sign-in`);
  drop(`${k.id} backup`);
  if (!await k.read()) return;
  const claude = await claudeCode();
  await withSignIn(k, FILES, dir => promisify(execFile)(claude, ["auth", "logout"], { cwd: dir, env: env(dir), timeout: 20_000 }));
}

// ---- Asking it ----

export const BACKUP_ENDED = "The Claude sign-in and its backup token have ended. Sign in again.";

// Runs something as the account's owner: with the sign-in, or once that is over with the backup token, never both
async function asOwner<T>(k: Keeper, work: (dir: string, env: NodeJS.ProcessEnv) => Promise<T>): Promise<T> {
  const token = await k.read() ? undefined : await k.backup();
  if (!token) return withSignIn(k, FILES, dir => work(dir, env(dir)));
  const dir = await scratch();
  try { return await work(dir, { ...env(dir), CLAUDE_CODE_OAUTH_TOKEN: token }); }
  catch (err) { throw err instanceof SignInEnded ? new SignInEnded(BACKUP_ENDED, true) : err; }
  finally { await remove(dir); }
}

export interface ClaudeAccount { account?: string; signInEnds?: number }

// Who is signed in, as Claude Code itself says; null: nobody
export async function claudeAccount(k: Keeper): Promise<ClaudeAccount | null> {
  const claude = await claudeCode();
  // It ends with 1 when nobody is signed in, and says the same in its answer
  const said = await withSignIn(k, FILES, dir => new Promise<string>(done => execFile(claude, ["auth", "status"], { cwd: dir, env: env(dir), timeout: 20_000 }, (_err, out) => done(out))));
  let s: { loggedIn?: boolean; email?: string | null; loginExpiresAt?: string | number | null };
  try { s = JSON.parse(said); } catch { throw new Error("Claude Code didn't answer"); }
  if (!s.loggedIn) return null;
  const ends = s.loginExpiresAt ? new Date(s.loginExpiresAt).getTime() : NaN;
  return { account: s.email ?? undefined, ...(Number.isFinite(ends) ? { signInEnds: ends } : {}) };
}

const COMMON = ["-p", "--output-format", "stream-json", "--verbose", "--tools", "", "--setting-sources", "", "--strict-mcp-config", "--no-session-persistence"];

// The models the plan has: names that follow the newest of each kind ("opus"), labelled with the present one
export async function claudeModels(k: Keeper): Promise<AiModel[]> {
  const claude = await claudeCode();
  return asOwner(k, (dir, env) => readModels(claude, dir, env));
}

async function readModels(claude: string, dir: string, env: NodeJS.ProcessEnv): Promise<AiModel[]> {
  const child = spawn(claude, [...COMMON, "--input-format", "stream-json"], { cwd: dir, env, stdio: ["pipe", "pipe", "ignore"], timeout: 30_000 });
  child.once("error", () => child.stdout.destroy());
  child.stdin.on("error", () => {});
  child.stdin.write(`${JSON.stringify({ type: "control_request", request_id: "models", request: { subtype: "initialize" } })}\n`);
  try {
    for await (const e of lines<{ type: string; response?: { response?: { models?: { value: string; displayName: string; description?: string; supportedEffortLevels?: string[] }[] } } }>(child.stdout)) {
      if (e.type !== "control_response") continue;
      return (e.response?.response?.models ?? []).filter(m => m.value !== "default").map(m => {
        const now = m.description?.split(" · ")[0];
        return { value: m.value, label: now?.startsWith(m.displayName) && /\d/.test(now) ? now : m.displayName, efforts: m.supportedEffortLevels?.filter(l => l in EFFORTS) };
      });
    }
  } finally { child.kill("SIGKILL"); }
  throw new Error("Claude Code didn't answer");
}

interface ClaudeEvent {
  type: string; subtype?: string; error?: string; is_error?: boolean; result?: string; stop_reason?: string | null;
  event?: { type: string; delta?: { type: string; text?: string } };
}

// One question, with Tiberius's own tools and none of Claude Code's: it can't run commands or read files here.
// Answers how it ended
export async function askClaude(k: Keeper, q: AiQuestion): Promise<AiEnd> {
  const claude = await claudeCode();
  return asOwner(k, (_dir, env) => ask(claude, env, q));
}

async function ask(claude: string, env: NodeJS.ProcessEnv, q: AiQuestion): Promise<AiEnd> {
  const work = await scratch(), pictures = q.pictures ?? [];
  const server = await serveTools(q);
  let child: ChildProcess | undefined;
  const stop = () => { child?.kill("SIGKILL"); };
  q.signal.addEventListener("abort", stop);
  try {
    await fs.writeFile(path.join(work, "system.txt"), q.system, { mode: 0o600 });
    await fs.writeFile(path.join(work, "tools.json"), JSON.stringify({ mcpServers: { flow: { type: "http", url: server.url, headers: { Authorization: `Bearer ${server.key}` }, alwaysLoad: true } } }), { mode: 0o600 });
    q.signal.throwIfAborted();
    const running = child = spawn(claude, [...COMMON, "--include-partial-messages", "--disable-slash-commands", "--permission-mode", "dontAsk",
      "--mcp-config", path.join(work, "tools.json"), "--allowedTools", q.tools.map(t => `mcp__flow__${t.name}`).join(","),
      "--system-prompt-file", path.join(work, "system.txt"), "--model", q.model, ...(q.effort ? ["--effort", q.effort] : []), "--max-turns", String(q.rounds), ...(pictures.length ? ["--input-format", "stream-json"] : [])], { cwd: work, env, stdio: ["pipe", "pipe", "ignore"] });
    running.once("error", () => running.stdout.destroy());
    running.stdin.on("error", () => {});
    // Pictures only go with a message in the API's own form
    running.stdin.end(pictures.length ? `${JSON.stringify({ type: "user", message: { role: "user", content: [
      ...pictures.map(p => ({ type: "image", source: { type: "base64", media_type: p.type, data: p.data.toString("base64") } })), { type: "text", text: q.prompt },
    ] } })}\n` : q.prompt);
    let problem: string | undefined;
    for await (const e of lines<ClaudeEvent>(running.stdout)) {
      if (e.type === "stream_event" && e.event?.type === "content_block_delta" && e.event.delta?.type === "text_delta") q.text(e.event.delta.text ?? "");
      else if (e.type === "user") q.text("\n");             // a tool answered: what follows is a new paragraph
      else if (e.type === "system" && e.subtype === "api_retry") q.busy();
      else if (e.type === "assistant" && e.error) problem = e.error;
      else if (e.type === "result") {
        if (e.subtype === "error_max_turns") return "unfinished";
        if (problem === "authentication_failed" || problem === "oauth_org_not_allowed") throw new SignInEnded(CLAUDE_ENDED);
        if (e.stop_reason === "refusal") return "declined";
        if (problem === "max_output_tokens" || e.stop_reason === "max_tokens") return "long";
        if (e.is_error || problem) throw new Error(`Claude: ${e.result || problem || "no answer"}`);
        return "done";
      }
    }
    q.signal.throwIfAborted();
    throw new Error("Claude's answer was cut off. Send it again");
  } finally {
    q.signal.removeEventListener("abort", stop);
    stop();
    server.close();
    await remove(work);
  }
}

// Tiberius's tools for one question (Model Context Protocol over HTTP), on this machine only and with a key of its own
async function serveTools({ tools, run }: AiQuestion) {
  const key = crypto.randomBytes(24).toString("base64url");
  const server = http.createServer(async (req, res) => {
    const end = (status: number, body?: object) => { res.writeHead(status, body && { "Content-Type": "application/json" }).end(body && JSON.stringify(body)); };
    if (req.headers.authorization !== `Bearer ${key}`) return end(401);
    if (req.method !== "POST") return end(405);
    try {
      let body = "";
      req.setEncoding("utf8");
      for await (const part of req) body += part;
      const m = JSON.parse(body) as { id?: number | string; method: string; params?: { protocolVersion?: string; name?: string; arguments?: unknown } };
      if (m.id === undefined) return end(202);
      const answer = (result: object) => end(200, { jsonrpc: "2.0", id: m.id, result });
      if (m.method === "initialize") return answer({ protocolVersion: m.params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "tiberius", version: "1" } });
      if (m.method === "tools/list") return answer({ tools: tools.map(t => ({ name: t.name, description: t.description, inputSchema: t.schema })) });
      if (m.method === "tools/call") { const r = await run(m.params?.name ?? "", m.params?.arguments); return answer({ content: [{ type: "text", text: r.text }], isError: !!r.failed }); }
      if (m.method === "ping") return answer({});
      end(200, { jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Not supported" } });
    } catch { if (!res.headersSent) end(400); }
  });
  await new Promise<void>((done, fail) => { server.once("error", fail); server.listen(0, "127.0.0.1", done); });
  return { key, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, close: () => { server.close(); server.closeAllConnections(); } };
}
