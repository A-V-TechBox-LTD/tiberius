"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

const WAIT_MS = 700, AGAIN_MS = 5_000, ANSWER_MS = 20_000;
const KEEPALIVE_MOST = 60_000;   // characters: browsers refuse a larger request from a page that is closing

export interface Saved { at: string | null; state: "saved" | "saving" | "error" }

// Saves a dashboard or the floorplan a moment after the last change: one save at a time and the newest last, tried again while Tiberius
// can't be reached, and at once when the editor or its window is left. `version` says what was there before: when another
// window saved meanwhile, nothing of it is overwritten. work: what there is now, a new object with every change; body: how it is sent.
export function useAutosave<Work>(url: string, initial: { updatedAt: string | null; version: string }, work: Work, body: (w: Work) => object): Saved {
  const [saved, setSaved] = useState<Saved>({ at: initial.updatedAt, state: "saved" });
  const own = useRef({ version: initial.version, waiting: null as Work | null, lost: null as Work | null, running: false, over: false, told: false, gone: false, timer: undefined as ReturnType<typeof setTimeout> | undefined });
  const first = useRef(true);

  const put = useCallback((w: Work, more: RequestInit, anyVersion = false) => fetch(url, {
    method: "PUT", headers: { "Content-Type": "application/json" }, ...more,
    body: JSON.stringify({ version: anyVersion ? undefined : own.current.version, ...body(w) }),
  }), [url, body]);

  const send = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    send.current = async () => {
      const o = own.current;
      clearTimeout(o.timer);
      if (o.running || o.over || !o.waiting) return;
      // A save whose answer never came may be there all the same: sent again as it was, it is known by what it says. Newer
      // work sent in its place would look like another window's
      const w = o.lost ?? o.waiting;
      if (w === o.waiting) o.waiting = null;
      o.running = true;
      const res = await put(w, { signal: AbortSignal.timeout(ANSWER_MS) }).catch(() => null);
      const j = await res?.json().catch(() => null) as { version?: string; savedAt?: string; error?: string } | null;
      o.running = false;
      if (res?.ok && j?.version) {
        Object.assign(o, { version: j.version, told: false, lost: null });
        if (o.waiting) send.current(); else setSaved({ at: j.savedAt ?? null, state: "saved" });
        return;
      }
      o.waiting ??= w;
      setSaved(s => ({ ...s, state: "error" }));
      if (res?.status === 409) {
        o.over = true;
        toast.error(j?.error ?? "Changed in another window", { duration: Infinity, action: { label: "Open again", onClick: () => location.reload() } });
        return;
      }
      const later = !res || res.ok || res.status >= 500;   // ok: only the start of the answer came
      o.lost = later ? w : null;
      if (!o.told && !(o.gone && res?.status === 404)) toast.error(j?.error ?? (later && !o.gone ? "Not saved yet: Tiberius can't be reached. It is tried again" : "Couldn't save"));
      o.told = true;
      if (later && !o.gone) o.timer = setTimeout(() => send.current(), AGAIN_MS);
    };
  }, [put]);

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const o = own.current;
    o.waiting = work;
    if (o.over) return;
    setSaved(s => ({ ...s, state: "saving" }));
    clearTimeout(o.timer);
    o.timer = setTimeout(() => send.current(), WAIT_MS);
  }, [work]);

  useEffect(() => {
    const o = own.current;
    o.gone = false;
    const leave = () => {
      if (!o.waiting || o.over) return;
      const more = { keepalive: JSON.stringify(o.waiting).length < KEEPALIVE_MOST };
      // While a save is on its way, or its answer got lost, nobody knows which version is there: this one, the newest, is saved whichever it is
      put(o.waiting, more, o.running || !!o.lost).catch(() => {});
    };
    window.addEventListener("pagehide", leave);
    return () => { window.removeEventListener("pagehide", leave); o.gone = true; send.current(); };
  }, [put]);
  return saved;
}
