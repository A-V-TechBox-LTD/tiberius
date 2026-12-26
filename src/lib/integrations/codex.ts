import { spawn } from "child_process";
import fs from "fs/promises";
import path from "path";
import { SignInEnded, describeError } from "@/lib/errors";
import { lines, program, programEnv, remove, saveNewSignIn, scratch, withSignIn, type AiEnd, type AiQuestion, type Keeper, type Program, type SignInFiles } from "./ai-program";
import { EFFORTS, type AiModel } from "./types";

// ChatGPT through Codex, OpenAI's own program (open source, Apache-2.0), driven by its app-server
// (learn.chatgpt.com/docs/app-server): it is made to be built into other apps.
// - No app and no key. Signing in is a short code shown here and entered on OpenAI's page (its device-code sign-in, which
//   the account may have to allow once: ChatGPT → Settings → Security). Nothing is pasted back.
// - Usage comes from the account's ChatGPT plan. Codex renews the sign-in by itself.

const TARGETS: Record<string, string> = { x64: "x86_64-unknown-linux-musl", arm64: "aarch64-unknown-linux-musl" };
const CODEX: Program = {
  key: "codex", name: "Codex", version: "0.180.0",
  hashes: {
    x64: "sha512-J4NDVus5omTCK+onN+a8KFUcXmP2ddc3FB/FPikrGQfIU5eJyMZ/5gu5bvp49+9pbbvx2YwO6VDMqmT+arcyQg==",
    arm64: "sha512-8biBqj5XLrjfB1PKB5/WlZjKUGhQ8koRBVi5CIRwg97ZXlcd039vizJ3gOfr/3z/0sUaI+9Rx8GVEtS+fsQ5sA==",
  },
  source: arch => ({ url: `https://registry.npmjs.org/@openai/codex/-/codex-0.180.0-linux-${arch}.tgz`, file: `package/vendor/${TARGETS[arch]}/bin/codex` }),
};
export const codex = () => program(CODEX);

const AUTH = "auth.json";
export const CHATGPT_ENDED = "The ChatGPT sign-in has ended. Sign in again.";
const FILES: SignInFiles = {
  main: AUTH, ended: CHATGPT_ENDED,
  read: async dir => {
    try {
      const auth = await fs.readFile(path.join(dir, AUTH), "utf8");
      return (JSON.parse(auth) as { tokens?: object | null }).tokens ? { [AUTH]: auth } : null;
    } catch { return null; }                               // none, or half written
  },
};

// ---- Its app-server: JSON-RPC over stdin and stdout ----

const SETTINGS = ['cli_auth_credentials_store="file"', "analytics.enabled=false", "features.apps=false", "features.plugins=false", "check_for_update_on_startup=false"].flatMap(s => ["-c", s]);

interface TurnError { message: string; codexErrorInfo?: string | Record<string, unknown> | null }
interface Message {
  id?: number | string; method?: string; result?: unknown; error?: { message?: string };
  params?: { loginId?: string; success?: boolean; error?: string | TurnError | null; willRetry?: boolean; delta?: string; tool?: string; arguments?: unknown; turn?: { status: string; error?: TurnError | null } };
}
interface Session { ask: <T>(method: string, params?: object) => Promise<T>; close: () => void }

// hear: what it says by itself; a value it answers with goes back (its requests, such as a tool). over: it stopped
async function session(dir: string, hear: (m: Message) => unknown = () => {}, over: () => void = () => {}): Promise<Session> {
  const child = spawn(await codex(), ["app-server", "--listen", "stdio://", ...SETTINGS], { cwd: dir, env: programEnv(dir, { CODEX_HOME: dir }), stdio: ["pipe", "pipe", "ignore"] });
  const waiting = new Map<number, { done: (v: never) => void; fail: (e: Error) => void }>();
  let last = 0;
  const send = (m: object) => { child.stdin.write(`${JSON.stringify(m)}\n`); };
  child.stdin.on("error", () => {});
  child.once("error", () => child.stdout.destroy());
  (async () => {
    try {
      for await (const m of lines<Message>(child.stdout)) {
        if (!m.method) {
          const w = waiting.get(Number(m.id));
          waiting.delete(Number(m.id));
          if (m.error) w?.fail(new Error(`ChatGPT: ${m.error.message ?? "no answer"}`)); else w?.done(m.result as never);
          continue;
        }
        const answer = await hear(m);
        if (m.id !== undefined) send(answer ? { id: m.id, result: answer } : { id: m.id, error: { code: -32601, message: "Not supported" } });
      }
    } catch { /* closed */ }
    for (const w of waiting.values()) w.fail(new Error("Codex stopped"));
    waiting.clear();
    over();
  })();
  const s: Session = {
    ask: (method, params = {}) => new Promise((done, fail) => {
      const id = ++last, late = setTimeout(() => { waiting.delete(id); fail(new Error("Codex didn't answer")); }, 30_000);
      waiting.set(id, { done: v => { clearTimeout(late); done(v); }, fail: e => { clearTimeout(late); fail(e); } });
      if (child.exitCode === null) send({ id, method, params }); else waiting.get(id)!.fail(new Error("Codex stopped"));
    }),
    close: () => { child.kill("SIGKILL"); },
  };
  try { await s.ask("initialize", { clientInfo: { name: "tiberius", title: "Tiberius", version: "1" }, capabilities: { experimentalApi: true } }); }
  catch (err) { s.close(); throw err; }
  send({ method: "initialized" });
  return s;
}

// ---- Signing in ----

interface Attempt { url: string; code: string; state: "waiting" | "done" | "failed"; error?: string; close: () => void }
const attempts = (globalThis as { __tiberiusCodex?: Map<number, Attempt> }).__tiberiusCodex ??= new Map();

function drop(id: number) {
  attempts.get(id)?.close();
  attempts.delete(id);
}

// Starts a sign-in in a folder of its own, so that the present one works until the new one is complete. Answers with
// OpenAI's page and the code to enter there; `complete` is called once that is done
export async function startCodexSignIn(k: Keeper, complete: () => Promise<void>): Promise<{ url: string; code: string }> {
  drop(k.id);
  const dir = await scratch();
  let s: Session | undefined;
  const a: Attempt = { url: "", code: "", state: "waiting", close: () => { clearTimeout(late); s?.close(); remove(dir).catch(() => {}); } };
  const end = (error?: string) => {
    if (a.state !== "waiting") return;
    a.state = error ? "failed" : "done";
    a.error = error;
    a.close();
  };
  const late = setTimeout(() => end("The code has expired. Sign in again."), 15 * 60_000);
  late.unref();
  try {
    s = await session(dir, m => {
      if (m.method !== "account/login/completed") return;
      const e = m.params?.error;
      if (!m.params?.success) return void end(`ChatGPT didn't complete the sign-in${typeof e === "string" && e ? `: ${e}` : ". Try again."}`);
      saveNewSignIn(k, FILES, dir, "Codex").then(complete).then(() => end(), err => end(describeError(err)));
    }, () => end("Codex stopped. Sign in again."));
    const got = await s.ask<{ verificationUrl: string; userCode: string }>("account/login/start", { type: "chatgptDeviceCode" });
    a.url = got.verificationUrl;
    a.code = got.userCode;
  } catch (err) { a.state = "failed"; a.close(); throw err; }
  attempts.set(k.id, a);
  return { url: a.url, code: a.code };
}

// How far the sign-in is; the end of it is told once
export function codexSignIn(id: number): { state: Attempt["state"]; error?: string } {
  const a = attempts.get(id);
  if (!a) return { state: "failed", error: "This sign-in is over. Sign in again." };
  if (a.state !== "waiting") attempts.delete(id);
  return { state: a.state, error: a.error };
}

export async function endCodexSignIn(k: Keeper) {
  drop(k.id);
  if (!await k.read()) return;
  await withSignIn(k, FILES, async dir => {
    const s = await session(dir);
    try { await s.ask("account/logout"); } finally { s.close(); }
  });
}

// ---- Asking it ----

const signedOut = (message: string) => /sign in again|log out|not logged in|\b401\b/i.test(message);

// Who is signed in, and the models the account has, in OpenAI's own order
export function codexAccount(k: Keeper): Promise<{ account?: string; models: AiModel[] }> {
  return withSignIn(k, FILES, async dir => {
    const s = await session(dir);
    try {
      const who = await s.ask<{ account: { type: string; email?: string | null } | null }>("account/read").catch(err => { throw signedOut(describeError(err)) ? new SignInEnded(CHATGPT_ENDED) : err; });
      if (who.account?.type !== "chatgpt") throw new SignInEnded(CHATGPT_ENDED);
      const { data } = await s.ask<{ data: { model: string; displayName: string; supportedReasoningEfforts?: { reasoningEffort: string }[] }[] }>("model/list", { limit: 50 });
      return {
        account: who.account.email ?? undefined,
        // Its "ultra" and "persistent" hand work to other agents, which a question here doesn't have
        models: data.map(m => ({ value: m.model, label: m.displayName, efforts: m.supportedReasoningEfforts?.map(e => e.reasoningEffort).filter(e => e in EFFORTS) })),
      };
    } finally { s.close(); }
  });
}

export function askCodex(k: Keeper, q: AiQuestion): Promise<AiEnd> {
  return withSignIn(k, FILES, async dir => {
    let finish!: (end: AiEnd) => void, fail!: (err: Error) => void, calls = 0;
    const over = new Promise<AiEnd>((d, f) => { finish = d; fail = f; });
    over.catch(() => {});
    const stop = () => fail(q.signal.reason instanceof Error ? q.signal.reason : new Error("Stopped"));
    q.signal.throwIfAborted();
    q.signal.addEventListener("abort", stop);
    let s: Session | undefined;
    try {
      s = await session(dir, async m => {
        const p = m.params;
        if (m.method === "item/agentMessage/delta") q.text(p?.delta ?? "");
        else if (m.method === "error" && p?.willRetry) q.busy();
        else if (m.method === "item/tool/call") {
          if (++calls > q.rounds) { finish("unfinished"); return; }
          const r = await q.run(p?.tool ?? "", p?.arguments);
          q.text("\n");                                    // what follows is a new paragraph
          return { contentItems: [{ type: "inputText", text: r.text }], success: !r.failed };
        }
        else if (m.method === "turn/completed") {
          const e = p?.turn?.error, why = typeof e?.codexErrorInfo === "string" ? e.codexErrorInfo : "";
          if (p?.turn?.status === "completed") finish("done");
          else if (why === "unauthorized") fail(new SignInEnded(CHATGPT_ENDED));
          else if (why === "contextWindowExceeded") finish("long");
          else if (/Policy(Violation)?$/.test(why)) finish("declined");
          else fail(new Error(`ChatGPT: ${e?.message ?? "the answer was cut off. Send it again"}`));
        }
      }, () => fail(new Error("ChatGPT's answer was cut off. Send it again")));
      // A thread of its own with nothing but these instructions and tools
      const { thread } = await s.ask<{ thread: { id: string } }>("thread/start", {
        model: q.model, cwd: dir, ephemeral: true, approvalPolicy: "never", sandbox: "read-only", environments: [], isolatedDynamicTools: true,
        baseInstructions: q.system, developerInstructions: "Use only the tools you are given.",
        dynamicTools: q.tools.map(t => ({ type: "function", name: t.name, description: t.description, inputSchema: t.schema })),
      });
      await s.ask("turn/start", { threadId: thread.id, input: [...(q.pictures ?? []).map(p => ({ type: "image", url: `data:${p.type};base64,${p.data.toString("base64")}` })), { type: "text", text: q.prompt }], ...(q.effort ? { effort: q.effort } : {}) });
      return await over;
    } finally {
      q.signal.removeEventListener("abort", stop);
      s?.close();
    }
  });
}
