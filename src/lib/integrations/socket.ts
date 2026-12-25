import WebSocket from "ws";

// A WebSocket kept open for a platform's pushes (Shelly Cloud, a Shelly Gen2+ device, Frigate): opened again after a
// drop (5 s, doubling up to 5 min), and pinged every 30 s so a connection that died without closing (a router
// restart, a device losing power) is noticed and replaced. ws is used for what Node's own WebSocket can't do: request
// headers (a session cookie) and a self-signed certificate.

export interface KeptSocket { close(): void; send(data: unknown): void; readonly open: boolean }

interface Options {
  name: string;                                   // for the log
  url: () => Promise<string | null>;              // each time it opens (a fresh token); null: not now, try later
  headers?: () => Promise<Record<string, string>>;
  insecure?: boolean;                             // accept a self-signed certificate
  onOpen?: (s: KeptSocket) => void;
  onMessage: (data: string, s: KeptSocket) => void;
  onClose?: () => void;
  quiet?: boolean;                                // don't log drops (a local device that is often unreachable)
}

const PING = 30_000;
const FIRST_RETRY = 5_000;
const MAX_RETRY = 5 * 60_000;

export function keepSocket(o: Options): KeptSocket {
  let ws: WebSocket | null = null;
  let stopped = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let ping: ReturnType<typeof setInterval> | undefined;
  let wait = FIRST_RETRY;
  let alive = false;
  let isOpen = false;
  let said = "";   // a problem that stays is logged once, until it opens again
  const complain = (err: unknown) => { const why = err instanceof Error ? err.message : String(err); if (!o.quiet && why !== said) console.error(`[push] ${o.name}: ${why}`); said = why; };

  const handle: KeptSocket = {
    close() {
      stopped = true;
      clearTimeout(retry);
      clearInterval(ping);
      ws?.terminate();
    },
    send(data) { if (ws?.readyState === WebSocket.OPEN) ws.send(typeof data === "string" ? data : JSON.stringify(data)); },
    get open() { return isOpen; },
  };

  const again = () => {
    if (stopped) return;
    clearTimeout(retry);
    retry = setTimeout(connect, wait);
    wait = Math.min(wait * 2, MAX_RETRY);
  };

  async function connect() {
    if (stopped) return;
    let url: string | null = null;
    let headers: Record<string, string> = {};
    try {
      url = await o.url();
      headers = (await o.headers?.()) ?? {};
    } catch (err) {
      url = null;   // without its sign-in it would only be refused
      complain(err);
    }
    if (stopped) return;
    if (!url) return again();
    let s: WebSocket;
    try { s = new WebSocket(url, { headers, handshakeTimeout: 10_000, rejectUnauthorized: !o.insecure }); }
    catch (err) { complain(err); return again(); }   // not an address
    ws = s;
    s.on("open", () => {
      wait = FIRST_RETRY;
      said = "";
      alive = true;
      isOpen = true;
      clearInterval(ping);
      ping = setInterval(() => {
        if (!alive) { s.terminate(); return; }
        alive = false;
        s.ping();
      }, PING);
      o.onOpen?.(handle);
    });
    s.on("pong", () => { alive = true; });
    s.on("message", data => { alive = true; o.onMessage(data.toString(), handle); });
    s.on("error", complain);
    s.on("close", () => {
      clearInterval(ping);
      const was = isOpen;
      isOpen = false;
      if (ws === s) ws = null;
      if (was) o.onClose?.();
      again();
    });
  }

  connect();
  return handle;
}
