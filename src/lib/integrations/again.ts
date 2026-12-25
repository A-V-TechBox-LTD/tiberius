import { AsyncLocalStorage } from "async_hooks";
import { shared } from "@/lib/shared";

// A connection that fails once usually works a moment later: it is tried again before anyone is told of an error.
// A device out of reach isn't waited for twice: nothing starts again once PATIENCE has passed.
const PAUSES = [300, 1000];
const PATIENCE = 5000;

type Failure = { code?: unknown; syscall?: unknown; message?: unknown; cause?: unknown; errors?: unknown };

// Never connected, so nothing was sent: any request may go again
const NOT_SENT = new Set(["ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"]);
// Connected and then lost, perhaps after it arrived: only what may safely be done twice goes again
const LOST = new Set(["ECONNRESET", "EPIPE", "ETIMEDOUT", "UND_ERR_SOCKET"]);

function kindOf(err: unknown): "not sent" | "lost" | null {
  for (let e = err as Failure | undefined, n = 0; e && typeof e === "object" && n < 5; e = e.cause as Failure | undefined, n++) {
    // Several addresses tried and none connected, or the connecting itself failed
    if (Array.isArray(e.errors) || e.syscall === "connect" || NOT_SENT.has(String(e.code))) return "not sent";
    if (LOST.has(String(e.code))) return "lost";
  }
  return null;
}

// The newest command of each device. One that failed isn't sent again after a newer one: it would undo it
const newest = shared("newest commands", () => new Map<string, symbol>());
const command = shared("command under way", () => new AsyncLocalStorage<{ device: string; id: symbol }>());

export function asCommand<T>(device: string, run: () => Promise<T>): Promise<T> {
  const id = Symbol();
  newest.set(device, id);
  return command.run({ device, id }, run);
}

function overtaken() {
  const now = command.getStore();
  const last = now && newest.get(now.device);
  return !!last && last !== now.id;
}

// repeat: doing it twice is the same as once (reading, setting a value; not next, toggle or a sign-in)
export async function again<T>(ask: () => Promise<T>, { repeat = false } = {}): Promise<T> {
  const began = Date.now();
  for (let n = 0; ; n++) {
    try { return await ask(); } catch (err) {
      const kind = kindOf(err);
      if (n >= PAUSES.length || !kind || (kind === "lost" && !repeat) || Date.now() - began > PATIENCE) throw err;
      await new Promise(r => setTimeout(r, PAUSES[n]));
      if (overtaken()) throw err;
    }
  }
}

// fetch, tried again. wait: how long one try may take
export function fetchAgain(url: string | URL, init: Omit<RequestInit, "signal">, { wait, repeat = init.method === undefined || init.method === "GET" }: { wait: number; repeat?: boolean }): Promise<Response> {
  return again(() => fetch(url, { ...init, signal: AbortSignal.timeout(wait) }), { repeat });
}
