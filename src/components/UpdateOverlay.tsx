"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Spinner } from "@/components/ui/spinner";
import { dispatchLive } from "@/lib/live-client";

// "Updating to a new version" screen. Shown only when the server announces it is stopping: on SIGTERM (Docker replacing
// the container) the server sends `stopping` over the live stream (/api/live) before it exits. A failed request, a
// dropped connection, sleep/wake or being offline never show it, because the page cannot tell those from an update.
//
// One live stream per browser: the tabs elect one holder with the Web Locks API and pass its messages to the others
// over a BroadcastChannel (browsers allow only 6 connections per site over HTTP/1.1, so one per tab could stall the app).
// The same stream carries device changes to the pages that show devices (live-client.ts).
// The stream's `hello` says which server process answers; a different `boot` than this page's means the page came from
// an older server (code out of date), so it reloads.
//
// While shown: a health check every second; a different `boot` reloads. After 30 s (updates take about 15) the screen
// goes away, a toast says the page reloads by itself when the server is back, and the check slows to every 5 s.
// public/updating.html is the same screen for pages opened during an update (served by the service worker); keep the
// two in step. The announcement time is kept in the Cache API so that page knows an update is under way.
const SCREEN_MAX_MS = 30_000;
const POLL_MS = 1_000;
const SLOW_POLL_MS = 5_000;
const CHECK_TIMEOUT_MS = 3_000;
const RECONNECT_MS = 3_000;
const LOCK = "webapp-live";
const CHANNEL = "webapp-live";
const UPDATE_SIGNAL_CACHE = "update-signal";
const UPDATE_SIGNAL_KEY = "/__update-announced";

type LiveMessage = { type: "hello"; boot: string } | { type: "stopping" } | { type: "devices" | "samples" | "people" | "theme" | "floorplan"; data: unknown };
type Phase = "idle" | "screen" | "waiting";

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

// The answering server's boot, or null if it can't be reached within 3 s
async function serverBoot(): Promise<string | null> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), CHECK_TIMEOUT_MS);
  try {
    const res = await fetch("/api/health", { cache: "no-store", signal: abort.signal });
    if (!res.ok) return null;
    const body = await res.json();
    return typeof body?.boot === "string" ? body.boot : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Holds this browser's live stream. EventSource retries by itself after a network error but gives up for good on an
// HTTP error (a proxy's 502 during the restart, or the stopping server's 503), so it is reopened after 3 s then.
function openStream(onMessage: (m: LiveMessage) => void): () => void {
  let source: EventSource | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  const open = () => {
    source = new EventSource("/api/live");
    source.addEventListener("hello", e => {
      try { onMessage({ type: "hello", boot: JSON.parse((e as MessageEvent).data).boot }); } catch { /* ignore a bad message */ }
    });
    source.addEventListener("stopping", () => onMessage({ type: "stopping" }));
    // Device changes, graph values, where people are and the user's theme: handed to the pages showing them (live-client.ts)
    for (const type of ["devices", "samples", "people", "theme", "floorplan"] as const) {
      source.addEventListener(type, e => {
        try { onMessage({ type, data: JSON.parse((e as MessageEvent).data) }); } catch { /* ignore a bad message */ }
      });
    }
    source.onerror = () => {
      if (!closed && source?.readyState === EventSource.CLOSED) retry = setTimeout(open, RECONNECT_MS);
    };
  };
  open();
  return () => { closed = true; clearTimeout(retry); source?.close(); };
}

// Lets public/updating.html know an update was announced (and when), for pages opened while it runs
async function rememberAnnouncement() {
  try {
    const cache = await caches.open(UPDATE_SIGNAL_CACHE);
    await cache.put(UPDATE_SIGNAL_KEY, new Response(String(Date.now())));
  } catch { /* no Cache API (plain HTTP): that page then shows its neutral text */ }
}

export function UpdateOverlay({ brand, boot }: { brand: string; boot: string }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [since, setSince] = useState(0);
  const [now, setNow] = useState(0);

  // Lets public/updating.html use the brand colour too
  useEffect(() => { try { localStorage.setItem("webapp-brand", brand); } catch {} }, [brand]);

  // The live stream (one tab holds it) and the channel that shares its messages with the other tabs
  useEffect(() => {
    const handle = (m: LiveMessage) => {
      if (m.type === "hello") {
        if (m.boot !== boot) location.reload();
        else dispatchLive("connected", null);
      } else if (m.type === "devices" || m.type === "samples" || m.type === "people" || m.type === "theme" || m.type === "floorplan") {
        dispatchLive(m.type, m.data);
      } else {
        setSince(s => s || Date.now());
        setPhase(p => (p === "idle" ? "screen" : p));
      }
    };
    const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(CHANNEL) : null;
    if (channel) channel.onmessage = e => handle(e.data as LiveMessage);
    const share = (m: LiveMessage) => {
      if (m.type === "stopping") rememberAnnouncement();
      handle(m);
      channel?.postMessage(m);
    };

    let release = () => {};
    const waitForLock = new AbortController();
    if (navigator.locks) {
      navigator.locks
        .request(LOCK, { signal: waitForLock.signal }, () => new Promise<void>(resolve => {
          const close = openStream(share);
          release = () => { close(); resolve(); };
        }))
        .catch(() => { /* aborted while waiting: this tab was closed */ });
    } else {
      release = openStream(share);
    }
    return () => { waitForLock.abort(); release(); channel?.close(); };
  }, [boot]);

  // Screen up: page inert, seconds counter, a check every second, gone after 30 s
  useEffect(() => {
    if (phase !== "screen") return;
    const root = document.getElementById("app-root");
    root?.setAttribute("inert", "");
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const limit = setTimeout(() => setPhase("waiting"), Math.max(0, since + SCREEN_MAX_MS - Date.now()));
    let stopped = false;
    (async () => {
      while (!stopped) {
        await sleep(POLL_MS);
        const answer = await serverBoot();
        if (!stopped && answer && answer !== boot) { location.reload(); return; }   // once: another would cancel this one
      }
    })();
    return () => { stopped = true; clearInterval(tick); clearTimeout(limit); root?.removeAttribute("inert"); };
  }, [phase, since, boot]);

  // Taking longer than usual: the page is usable again, a toast explains, the check slows down
  useEffect(() => {
    if (phase !== "waiting") return;
    const id = toast.loading("The server is still restarting. This page reloads by itself when it's back.", { duration: Infinity });
    let stopped = false;
    (async () => {
      while (!stopped) {
        await sleep(SLOW_POLL_MS);
        const answer = await serverBoot();
        if (!stopped && answer && answer !== boot) { location.reload(); return; }   // once: another would cancel this one
      }
    })();
    return () => { stopped = true; toast.dismiss(id); };
  }, [phase, boot]);

  if (phase !== "screen") return null;
  const secs = Math.max(0, Math.floor((now - since) / 1000));

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="update-title"
      aria-describedby="update-desc"
      className="fixed inset-0 z-[200] grid place-items-center bg-background/40 p-4 backdrop-blur-md animate-fade-in"
    >
      <div className="ui-card w-full max-w-sm rounded-2xl border bg-card px-6 pb-5 pt-7 text-center shadow-xl">
        <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-full bg-primary/15">
          <Spinner className="h-6 w-6 text-primary" />
        </div>
        <h2 id="update-title" className="text-lg font-semibold">Updating to a new version</h2>
        <p className="mt-1 text-sm text-muted-foreground">The platform is being updated right now.</p>
        <p id="update-desc" className="mt-3 text-sm font-medium">You don&apos;t need to do anything. This page comes back by itself in a few seconds.</p>
        <div aria-hidden className="mt-5 h-1.5 overflow-hidden rounded-full bg-muted">
          <div className="update-bar h-full w-2/5 rounded-full bg-primary" />
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Waiting for the update to finish · {secs} s</p>
      </div>
    </div>
  );
}
