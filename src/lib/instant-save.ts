"use client";

// Phone pages save every change the moment it is made (iOS style): these send it and go back up after a final choice
import { useRef, useState } from "react";
import { toast } from "sonner";
import type { useRouter } from "next/navigation";

// Sends one change; only a failure says anything, as on iOS
export async function save(url: string, body: unknown, method = "POST"): Promise<{ id?: number } | null> {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const d = await r?.json().catch(() => null) ?? {};
  if (!r?.ok) { toast.error(d.error ?? "Couldn't save the change"); return null; }
  return d;
}

// Back to the page above after a choice that ends the page (a picked time zone, a removed item), with fresh data
export function goUp(router: ReturnType<typeof useRouter>, href: string) {
  router.refresh();
  if (window.history.length > 1) router.back();
  else router.replace(href);
}

// A page of fields saved one at a time: `draft` is what's typed, `saved` what the server has. commit(key) sends every
// saved value with that one changed (the settings APIs take the whole form) and puts the field back if that fails.
// Changes go one after the other, each with what the one before it saved.
export function useInstantFields<T extends Record<string, string | boolean>>(initial: T, send: (values: T) => Promise<boolean>) {
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const server = useRef(initial);
  const last = useRef<Promise<void>>(Promise.resolve());
  const set = <K extends keyof T>(key: K, value: T[K]) => setDraft(d => ({ ...d, [key]: value }));
  async function commit<K extends keyof T>(key: K, value: T[K] = draft[key]) {
    const v = (typeof value === "string" ? value.trim() : value) as T[K];
    set(key, v);
    last.current = last.current.then(async () => {
      if (v === server.current[key]) return;
      const next = { ...server.current, [key]: v };
      if (await send(next).catch(() => false)) { server.current = next; setSaved(next); }
      else setDraft(d => d[key] === v ? { ...d, [key]: server.current[key] } : d);   // typed on meanwhile: left as it is
    });
    await last.current;
  }
  return { saved, draft, set, commit };
}
