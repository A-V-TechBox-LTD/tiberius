"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import { ArrowUp, Check, ChevronDown, ExternalLink, FileText, ImageIcon, Paperclip, Square, Undo2, X } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Markdown } from "@/components/ui/markdown";
import { MAX_MESSAGE, joined, type ChatEvent, type Said } from "@/lib/ai-chat/types";
import { PICTURES, isSvg } from "@/lib/floorplan/pictures";
import type { AiChoice } from "@/lib/integrations/types";
import { menuContent, menuItem } from "@/lib/ui-conventions";
import { cn } from "@/lib/utils";

type Message<T> = Said & { before?: T };   // before: what this answer replaced

// Which AI answers: one choice for everyone, kept by the server (which gives the one that answers first)
interface Answering { ais: AiChoice[]; ai?: AiChoice; choose: (id: number) => void }
const OLD_KEY = "flow-ai";   // until v0.1.194 each browser had its own: the first one that comes sets it for everyone
function useAnswering(ais: AiChoice[]): Answering {
  const [id, setId] = useState<number>();
  const choose = useCallback(async (next: number) => {
    setId(next);
    const res = await fetch("/api/management/ai-chat", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: next }) }).catch(() => null);
    if (res?.ok) return;
    setId(undefined);
    toast.error((await res?.json().catch(() => null))?.error ?? "Couldn't change who answers");
  }, []);
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const old = Number(localStorage.getItem(OLD_KEY));
        localStorage.removeItem(OLD_KEY);
        if (old && !ais.some(a => a.chosen) && ais.some(a => a.id === old)) choose(old);
      } catch { /* storage off */ }
    }, 0);
    return () => clearTimeout(t);
  }, [ais, choose]);
  return { ais, ai: ais.find(a => a.id === id) ?? ais[0], choose };
}

// The talk about one flow, scene, dashboard or floorplan (url: its API), going on from what was said before (`said`). `now`: what it is at this
// moment, sent with the question; `onResult` puts what the AI built (or, on Undo, what was there before) on the page
// prepare: what else goes with a question, such as the picture that was attached once it is uploaded (see AiChat's pictures)
export function useAiChat<T extends object>({ url, said, ais, now, onResult, prepare }: { url: string; said: Said[]; ais: AiChoice[]; now: () => T; onResult: (r: T) => void; prepare?: (picture?: File) => Promise<object> }) {
  const [messages, setMessages] = useState<Message<T>[]>(said);
  const [status, setStatus] = useState<string | null>(null);   // what the AI is doing; null: nothing
  const answering = useAnswering(ais);
  const running = useRef<AbortController | null>(null);
  const page = useRef({ now, onResult, prepare, ai: answering.ai });
  useEffect(() => { page.current = { now, onResult, prepare, ai: answering.ai }; });

  const ask = useCallback(async (text: string, picture?: File) => {
    const question = text.trim();
    if (!question || running.current) return;
    const mine = running.current = new AbortController();
    setMessages(list => [...list, { role: "user", text: question }, { role: "assistant", text: "" }]);
    setStatus("Thinking…");
    const update = (f: (m: Message<T>) => Message<T>) => setMessages(list => list.map((m, n) => n === list.length - 1 ? f(m) : m));
    const take = (e: ChatEvent<T>) => {
      if (e.type === "status") setStatus(e.text);
      else if (e.type === "text") update(m => ({ ...m, text: joined(m.text, e.text) }));
      else if (e.type === "error") update(m => ({ ...m, error: e.error }));
      else { const before = page.current.now(); page.current.onResult(e.result); update(m => ({ ...m, before: m.before ?? before })); }
    };
    try {
      const more = await page.current.prepare?.(picture);
      const res = await fetch(`${url}/assistant`, {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: mine.signal,
        body: JSON.stringify({ ...page.current.now(), ...more, ai: page.current.ai?.id, text: question }),
      });
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => null))?.error ?? "The AI didn't answer");
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = "";
      for (;;) {
        const { value, done } = await reader.read();
        const lines = (rest + (value ?? "")).split("\n");
        rest = lines.pop() ?? "";
        for (const line of lines) if (line) take(JSON.parse(line) as ChatEvent<T>);
        if (done) break;
      }
    } catch (err) {
      const message = mine.signal.aborted ? "Stopped" : err instanceof Error && !/fetch|network/i.test(err.message) ? err.message : "The connection was lost. Send it again";
      update(m => ({ ...m, error: message }));
    }
    running.current = null;
    setStatus(null);
  }, [url]);

  useEffect(() => () => running.current?.abort(), [url]);

  const undo = (n: number) => {
    const before = messages[n]?.before;
    if (!before) return;
    onResult(before);
    setMessages(list => list.map((m, i) => i === n ? { ...m, before: undefined } : m));
  };
  const clear = async () => {
    const res = await fetch(`${url}/assistant`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) setMessages([]); else toast.error("Couldn't clear the chat");
  };
  return { messages, status, ask, undo, clear, stop: () => running.current?.abort(), answering };
}
export interface Chat { messages: Message<unknown>[]; status: string | null; ask: (text: string, picture?: File) => void; undo: (n: number) => void; clear: () => void; stop: () => void; answering: Answering }

const kb = (characters: number) => `${Math.ceil(characters / 1000)} KB`;

type Attachment = { name: string; text: string };

// Pasted text that is a file's content rather than something said: JSON, or several lines mostly indented or ending like code
function looksLikeFile(text: string) {
  const t = text.trim();
  if (/^[[{]/.test(t)) { try { JSON.parse(t); return true; } catch { /* maybe only a part of it */ } }
  const lines = t.split("\n").filter(l => l.trim());
  return lines.length > 4 && lines.filter(l => /^\s{2,}|^\t|[{}[\],:;]\s*$/.test(l)).length > lines.length / 2;
}

// A file goes into the message as a fenced block, so it is shown (and read by the AI) as one
function asBlock({ name, text }: Attachment) {
  const fence = "`".repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(m => m[0].length + 1)));
  const lang = /^\s*[[{]/.test(text) ? "json" : /\.(\w+)$/.exec(name)?.[1].toLowerCase() ?? "text";
  return `${fence}${lang} ${name.replace(/[`\s]+/g, " ")}\n${text.replace(/\s+$/, "")}\n${fence}`;
}

// Always a panel on the left from lg, in a flow as in a scene or a dashboard (below lg: a sheet)
export const CHAT_SIDE = "ui-panel w-80 shrink-0 p-3 2xl:w-96 max-lg:hidden";
// The chat and the page beside it
export const CHAT_AND_PAGE = "flex gap-2.5 md:h-full";

// Where a message is written, one box: the text, and under it Add a file, who answers (children) and Send. Pasted, dropped
// or picked text files are kept as files. pictures: what a message with only a picture says; without it none can be attached
function MessageBox({ ask, stop, busy, pictures, children }: { ask: (text: string, picture?: File) => void; pictures?: string; stop: () => void; busy: boolean; children: React.ReactNode }) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [picture, setPicture] = useState<File | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const empty = !text.trim() && !files.length && !picture;
  const send = () => {
    if (empty || busy) return;
    const message = [text.trim() || (picture && pictures), ...files.map(asBlock), picture && `*${picture.name.replace(/[*_`[\]\s]+/g, " ")}*`].filter(Boolean).join("\n\n");
    if (message.length > MAX_MESSAGE) { toast.error(`Too long for one message: ${kb(message.length)}, up to ${kb(MAX_MESSAGE)}`); return; }
    ask(message, picture ?? undefined);
    setText("");
    setFiles([]);
    setPicture(null);
  };
  const attach = (f: Attachment) => {
    if (f.text.includes("\0")) { toast.error(`${f.name} isn't a text file`); return; }
    if (f.text.length > MAX_MESSAGE) { toast.error(`${f.name} is too long: up to ${kb(MAX_MESSAGE)}`); return; }
    if (f.text.trim()) setFiles(all => [...all, f]);
  };
  const read = async (picked: FileList) => { for (const f of [...picked]) if (pictures && (f.type.startsWith("image/") || isSvg(f))) setPicture(f); else attach({ name: f.name, text: f.size > 4 * MAX_MESSAGE ? " ".repeat(MAX_MESSAGE + 1) : await f.text() }); };
  const round = "h-8 w-8 rounded-full max-md:h-8 max-md:w-8";

  return (
    <form onSubmit={e => { e.preventDefault(); send(); }} className="shrink-0 rounded-xl border border-input bg-card p-1.5 transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/25"
      onDragOver={e => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }} onDrop={e => { if (e.dataTransfer.files.length) { e.preventDefault(); read(e.dataTransfer.files); } }}>
      {(files.length > 0 || picture) && (
        <div className="mb-1.5 flex flex-wrap gap-1.5">
          {picture && <Attached icon={ImageIcon} name={picture.name} onRemove={() => setPicture(null)} />}
          {files.map((f, n) => (
            <Attached key={n} icon={FileText} name={f.name} size={kb(f.text.length)} onRemove={() => setFiles(all => all.filter((_, i) => i !== n))} />
          ))}
        </div>
      )}
      <textarea value={text} maxLength={MAX_MESSAGE} rows={2}
        onPaste={e => {
          if (e.clipboardData.files.length) { e.preventDefault(); read(e.clipboardData.files); return; }
          const pasted = e.clipboardData.getData("text/plain");
          if (looksLikeFile(pasted)) { e.preventDefault(); attach({ name: /^\s*[[{]/.test(pasted) ? "Pasted JSON" : "Pasted text", text: pasted }); return; }
          // The box would cut it at its limit without a word
          if (text.length + pasted.length > MAX_MESSAGE) { e.preventDefault(); toast.error(`Too long for one message: ${kb(text.length + pasted.length)}, up to ${kb(MAX_MESSAGE)}`); }
        }}
        onChange={e => setText(e.target.value)} aria-label="Message to the AI" enterKeyHint="send"
        onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
        className="block max-h-40 min-h-[calc(2lh+0.5rem)] w-full resize-none bg-transparent px-1.5 py-1 text-sm outline-none [field-sizing:content]" />
      <input ref={picker} type="file" multiple hidden accept={`${pictures ? `${PICTURES},` : ""}text/*,.json,.yaml,.yml,.md,.xml,.csv,.log`} onChange={e => { if (e.target.files) read(e.target.files); e.target.value = ""; }} />
      <div className="flex items-center gap-1">
        <Button type="button" size="icon" variant="ghost" onClick={() => picker.current?.click()} aria-label={pictures ? "Add a picture or a file" : "Add a file"} title={pictures ? "Add a picture or a file" : "Add a file"} className={round}><Paperclip className="h-4 w-4" /></Button>
        <div className="min-w-0 flex-1">{children}</div>
        {busy
          ? <Button type="button" size="icon" variant="outline" onClick={stop} aria-label="Stop" className={round}><Square className="h-3.5 w-3.5" /></Button>
          : <Button type="submit" size="icon" disabled={empty} aria-label="Send" className={round}><ArrowUp className="h-4 w-4" /></Button>}
      </div>
    </form>
  );
}

function Attached({ icon: Icon, name, size, onRemove }: { icon: React.ElementType; name: string; size?: string; onRemove: () => void }) {
  return (
    <span className="flex min-w-0 max-w-full items-center gap-1.5 rounded-lg border border-edge bg-muted/50 py-1 pl-2 pr-1 text-xs">
      <Icon className="h-3.5 w-3.5 shrink-0 text-brand" />
      <span className="min-w-0 wrap-anywhere">{name}</span>{size && <span className="shrink-0 text-muted-foreground">{size}</span>}
      <button type="button" onClick={onRemove} aria-label={`Remove ${name}`} className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"><X className="h-3.5 w-3.5" /></button>
    </span>
  );
}

// The chat; messages are formatted. intro: what can be asked, until something was
export function AiChat({ chat, intro, pictures, className }: { chat: Chat; intro?: string; pictures?: string; className?: string }) {
  const { messages, status, ask, undo, clear, stop, answering } = chat;
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [messages, status]);
  const lastBuilt = messages.findLastIndex(m => m.before);

  return (
    <div className={cn("flex min-h-0 min-w-0 flex-col gap-2", className)}>
      <div ref={list} aria-live="polite" className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto text-sm">
        {intro && !messages.length && <p className="text-muted-foreground">{intro}</p>}
        {messages.map((m, n) => m.role === "user"
          ? <Markdown key={n} text={m.text} className="ml-6 max-w-[calc(100%-1.5rem)] self-end rounded-2xl rounded-br-md bg-primary px-3 py-1.5 text-primary-foreground" />
          : (
            <div key={n} className="mr-2 flex flex-col items-start gap-1">
              {m.text.trim() && <Markdown text={m.text} className="w-full" />}
              {m.error && <p className="text-destructive wrap-anywhere">{m.error}</p>}
              {n === lastBuilt && !status && <button type="button" onClick={() => undo(n)} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><Undo2 className="h-3.5 w-3.5" />Undo this change</button>}
            </div>
          ))}
        {status && <p className="flex items-center gap-2 text-muted-foreground"><Spinner className="h-3.5 w-3.5" />{status}</p>}
      </div>
      <MessageBox ask={ask} stop={stop} busy={!!status} pictures={pictures}>
        <AiMenu {...answering} clear={messages.length > 0 && !status ? clear : undefined} />
      </MessageBox>
    </div>
  );
}

// Who answers, with ChatGPT that its plan is used. Its menu: another AI when several are connected, ChatGPT's usage, Clear chat
function AiMenu({ ais, ai, choose, clear }: Answering & { clear?: () => void }) {
  if (!ai) return null;
  const openai = ai.provider === "openai";
  const label = <span className="min-w-0 wrap-break-word">{ai.model} · {openai ? "ChatGPT plan" : ai.name}</span>;
  const line = "flex min-h-8 max-w-full items-center gap-1 rounded-lg px-1.5 text-left text-xs text-muted-foreground";
  if (ais.length < 2 && !openai && !clear) return <span className={line}>{label}</span>;
  return (
    <DropdownMenuPrimitive.Root modal={false}>
      <DropdownMenuPrimitive.Trigger aria-label={`Who answers: ${ai.name} · ${ai.model}`} className={cn(line, "outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/40 data-[state=open]:bg-accent")}>
        {label}<ChevronDown className="h-3.5 w-3.5 shrink-0" />
      </DropdownMenuPrimitive.Trigger>
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content side="top" align="start" sideOffset={6} collisionPadding={16} className={cn(menuContent, "min-w-60 max-w-[calc(100vw-2rem)]")}>
          {ais.length > 1 && (
            <DropdownMenuPrimitive.RadioGroup value={String(ai.id)} onValueChange={v => choose(Number(v))}>
              {ais.map(a => (
                <DropdownMenuPrimitive.RadioItem key={a.id} value={String(a.id)} className={cn(menuItem, "justify-between")}>
                  <span className="min-w-0 wrap-break-word">{a.name} · {a.model}</span>
                  <DropdownMenuPrimitive.ItemIndicator><Check className="h-4 w-4 text-brand" /></DropdownMenuPrimitive.ItemIndicator>
                </DropdownMenuPrimitive.RadioItem>
              ))}
            </DropdownMenuPrimitive.RadioGroup>
          )}
          {ais.length > 1 && (openai || clear) && <DropdownMenuPrimitive.Separator className="my-1 h-px bg-border" />}
          {openai && <DropdownMenuPrimitive.Item asChild className={cn(menuItem, "justify-between")}><a href="https://chatgpt.com/settings/usage" target="_blank" rel="noopener noreferrer">Manage ChatGPT usage<ExternalLink className="h-4 w-4 text-muted-foreground" /></a></DropdownMenuPrimitive.Item>}
          {clear && <DropdownMenuPrimitive.Item onSelect={clear} className={menuItem}>Clear chat</DropdownMenuPrimitive.Item>}
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}

// The chat as a sheet, on phones and narrow windows
export function ChatSheet({ open, onOpenChange, hint, ...chat }: { open: boolean; onOpenChange: (open: boolean) => void; hint: string } & Omit<React.ComponentProps<typeof AiChat>, "className">) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>AI</DialogTitle><DialogDescription className="sr-only">{hint}</DialogDescription></DialogHeader>
        <AiChat {...chat} className="max-h-[50dvh]" />
      </DialogContent>
    </Dialog>
  );
}
