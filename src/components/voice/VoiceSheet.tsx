"use client";

import { ArrowUp, Check, Mic, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import type { Voice } from "./use-voice";

const EXAMPLES = "“Turn off the lights in the kitchen” · “Is a window open?” · “What will the weather be tomorrow?”";

// What the microphone button opens: it listens at once. The round button sends what was said (quiet does too), then asks again
export function VoiceSheet({ voice }: { voice: Voice }) {
  const { now, start, close, settle, orb, send } = voice, { phase } = now;
  const listening = phase === "listening" || phase === "starting", working = phase === "working";
  return (
    <Dialog open={phase !== "off"} onOpenChange={o => { if (!o) close(); }}>
      <DialogContent className="max-w-md" onOpenAutoFocus={e => { e.preventDefault(); orb.current?.focus(); }}>
        <DialogHeader>
          <DialogTitle>{phase === "starting" ? "One moment…" : listening ? "Listening…" : now.confirm ? "Shall I do this?" : working ? "On it" : now.error ? "That didn't work" : "Talk to Tiberius"}</DialogTitle>
          <DialogDescription className="sr-only">Say what you want. It is sent when you stop talking.</DialogDescription>
        </DialogHeader>
        <div aria-live="polite" className="flex min-h-24 flex-col justify-center gap-3">
          {listening && <p className="text-sm text-muted-foreground">{EXAMPLES}</p>}
          {now.heard && <p className="text-muted-foreground wrap-anywhere">“{now.heard}”</p>}
          {now.did?.done.map((d, n) => <p key={n} className="flex items-start gap-2 wrap-anywhere"><Check aria-hidden className="mt-1 h-4 w-4 shrink-0 text-success" />{d}</p>)}
          {now.did?.failed.map((d, n) => <p key={n} className="flex items-start gap-2 text-destructive wrap-anywhere"><TriangleAlert aria-hidden className="mt-1 h-4 w-4 shrink-0" />{d}</p>)}
          {now.answer && <p className="text-lg leading-snug wrap-anywhere">{now.answer}</p>}
          {now.confirm && (
            <>
              {now.confirm.what.map((w, n) => <p key={n} className="text-lg leading-snug wrap-anywhere">{w}</p>)}
              {/* The rest of what was said waits with it */}
              {now.confirm.plan.actions.length + now.confirm.plan.scenes.length + now.confirm.plan.flows.length > now.confirm.what.length && <p className="text-sm text-muted-foreground">And everything else you asked for.</p>}
              <div className="flex gap-2"><Button variant="outline" className="flex-1" onClick={() => settle(false)}>No</Button><Button className="flex-1" disabled={working} onClick={() => settle(true)}>Yes, do it</Button></div>
            </>
          )}
          {now.error && <p className="text-destructive wrap-anywhere">{now.error}</p>}
          {now.note && <p className="text-sm text-muted-foreground wrap-anywhere">{now.note}</p>}
          {working && now.status && <p className="flex items-center gap-2 text-muted-foreground"><Spinner className="h-4 w-4" />{now.status}</p>}
        </div>
        <button ref={orb} type="button" onClick={() => { if (phase === "listening") send(); else start(); }} disabled={phase === "starting"}
          aria-label={listening ? "Send" : working ? "Stop, and say something else" : "Speak again"} data-listening={listening || undefined}
          className={cn("voice-orb press mx-auto flex h-20 w-20 items-center justify-center rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40", listening ? "bg-primary text-primary-foreground" : "bg-muted text-foreground hover:bg-accent")}>
          {phase === "listening" ? <ArrowUp className="h-8 w-8" /> : <Mic className="h-8 w-8" />}
        </button>
      </DialogContent>
    </Dialog>
  );
}
