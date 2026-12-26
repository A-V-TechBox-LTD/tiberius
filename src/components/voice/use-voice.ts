"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Said } from "@/lib/ai-chat/types";
import type { VoiceEvent, VoicePlan } from "@/lib/voice/types";
import { chime, micProblem, play, record, soundOver, type Recording } from "./record";

export interface VoiceNow {
  phase: "off" | "starting" | "listening" | "working" | "over";
  heard?: string; status?: string; answer?: string; note?: string; error?: string;
  did?: { done: string[]; failed: string[] };
  confirm?: { what: string[]; plan: VoicePlan };
}
const REMEMBERED = 5 * 60_000;   // "and the other one too": what was said before counts for this long

// Pressing the button listens at once: a browser gives sound and the microphone only to a press
export function useVoice() {
  const [now, setNow] = useState<VoiceNow>({ phase: "off" });
  const context = useRef<AudioContext | null>(null), recording = useRef<Recording | null>(null), asking = useRef<AbortController | null>(null), silence = useRef<(() => void) | null>(null);
  const round = useRef(0);                              // each press is a new one: what comes from the one before is dropped
  const said = useRef<{ talk: Said[]; at: number }>({ talk: [], at: 0 });
  const orb = useRef<HTMLButtonElement | null>(null);   // the loudness goes straight to it, without drawing the page again

  const quit = useCallback(() => {
    round.current++;
    recording.current?.cancel();
    asking.current?.abort();
    silence.current?.();
    recording.current = asking.current = silence.current = null;
  }, []);

  const start = useCallback(async () => {
    quit();
    const mine = round.current, current = () => mine === round.current;
    const set = (f: Partial<VoiceNow>) => { if (current()) setNow(n => ({ ...n, ...f })); };
    setNow({ phase: "starting" });
    const sound = context.current ??= new AudioContext();
    sound.resume().catch(() => {});
    let blob: Blob | null;
    try {
      const r = await record(sound, level => orb.current?.style.setProperty("--level", level.toFixed(2)));
      if (!current()) { r.cancel(); return; }
      recording.current = r;
      set({ phase: "listening" });
      blob = await r.sound;
    } catch (err) { set({ phase: "over", error: err instanceof DOMException || !(err instanceof Error) ? micProblem(err) : err.message }); return; }
    if (!current()) return;
    recording.current = null;
    if (!blob) { set({ phase: "over", error: "I didn't hear anything" }); return; }

    set({ phase: "working", status: "Writing down what you said…" });
    const mineOnly = asking.current = new AbortController();
    if (Date.now() - said.current.at > REMEMBERED) said.current.talk = [];
    let heard = "", reply = "";
    const take = async (e: VoiceEvent) => {
      if (e.type === "heard") { heard = e.text; set({ heard, status: "Thinking…" }); }
      else if (e.type === "status") set({ status: e.text });
      else if (e.type === "confirm") { reply = `Asked to confirm: ${e.what.join(", ")}`; set({ confirm: e }); chime(sound, "ask"); }
      else if (e.type === "did") { reply = [...e.done, ...e.failed].join(". "); set({ did: e }); chime(sound, e.failed.length ? "failed" : "done"); }
      else if (e.type === "answer") { reply = [reply, e.text].filter(Boolean).join(". "); set({ answer: e.text, status: undefined }); }
      else if (e.type === "sound") { const stop = await play(sound, e.mp3).catch(() => null); if (current()) silence.current = stop; else stop?.(); }
      else if (e.type === "note") set({ note: e.text });
      else { set({ error: e.error }); chime(sound, "failed"); }
    };
    try {
      const form = new FormData();
      form.set("sound", blob);
      form.set("before", JSON.stringify(said.current.talk));
      const res = await fetch("/api/voice", { method: "POST", body: form, signal: mineOnly.signal });
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => null))?.error ?? "Tiberius didn't answer");
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = "";
      for (;;) {
        const { value, done } = await reader.read(), lines = (rest + (value ?? "")).split("\n");
        rest = lines.pop() ?? "";
        for (const line of lines) if (line && current()) await take(JSON.parse(line) as VoiceEvent);
        if (done) break;
      }
    } catch (err) {
      if (current()) { set({ error: err instanceof Error && !/fetch|network|load failed/i.test(err.message) ? err.message : "The connection was lost. Say it again" }); chime(sound, "failed"); }
    }
    if (!current()) return;
    asking.current = null;
    if (heard && reply) said.current = { talk: [...said.current.talk, { role: "user", text: heard } as Said, { role: "assistant", text: reply.slice(0, 2000) } as Said].slice(-6), at: Date.now() };
    set({ phase: "over", status: undefined });
  }, [quit]);

  // Yes or no to what lets someone in
  const settle = useCallback(async (yes: boolean) => {
    const plan = now.confirm?.plan, mine = round.current;
    if (!plan) return;
    if (!yes) { setNow(n => ({ ...n, confirm: undefined, note: "Nothing was done" })); return; }
    setNow(n => ({ ...n, phase: "working", status: "Doing it…", confirm: undefined }));
    const res = await fetch("/api/voice/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(plan) }).catch(() => null);
    const did = await res?.json().catch(() => null) as { done: string[]; failed: string[]; error?: string } | null;
    if (context.current) chime(context.current, res?.ok && !did?.failed.length ? "done" : "failed");
    if (mine === round.current) setNow(n => ({ ...n, phase: "over", status: undefined, ...(res?.ok && did ? { did } : { error: did?.error ?? "It isn't known whether that was done. Look at the device" }) }));
  }, [now.confirm]);

  const close = useCallback(() => { quit(); setNow(n => ({ ...n, phase: "off" })); context.current?.suspend().catch(() => {}); soundOver(); }, [quit]);

  useEffect(() => {
    // Never listening unseen
    const hidden = () => { if (document.hidden && recording.current) close(); };
    document.addEventListener("visibilitychange", hidden);
    return () => { document.removeEventListener("visibilitychange", hidden); quit(); context.current?.close().catch(() => {}); context.current = null; };
  }, [close, quit]);

  return { now, start, close, settle, orb, send: () => recording.current?.stop() };
}
export type Voice = ReturnType<typeof useVoice>;
