"use client";

import { Fragment, useMemo, useState } from "react";
import { lexer, type Token, type Tokens } from "marked";
import { Check, ChevronDown, Copy } from "lucide-react";
import { toast } from "sonner";
import { copyText } from "@/lib/copy";
import { cn } from "@/lib/utils";

// Formatted text (GitHub-flavoured Markdown) as React elements: HTML inside it is shown as text, never run
export function Markdown({ text, className }: { text: string; className?: string }) {
  const tokens = useMemo(() => lexer(text, { gfm: true, breaks: true }), [text]);
  return <div className={cn("flex min-w-0 flex-col gap-2 wrap-anywhere", className)}><Blocks tokens={tokens} /></div>;
}

const Blocks = ({ tokens }: { tokens: Token[] }) => tokens.map((t, n) => <Block key={n} token={t} />);

function Block({ token }: { token: Token }) {
  switch (token.type) {
    case "space": case "def": return null;
    case "heading": return <p className="font-semibold"><Inline tokens={token.tokens} /></p>;
    case "paragraph": return <p><Inline tokens={token.tokens} /></p>;
    case "code": return <CodeBlock code={token.text} label={token.lang ?? ""} />;
    case "blockquote": return <blockquote className="flex flex-col gap-2 border-l-2 border-edge pl-3"><Blocks tokens={token.tokens ?? []} /></blockquote>;
    case "hr": return <hr className="border-edge" />;
    case "list": {
      const { ordered, start, items } = token as Tokens.List;
      const List = ordered ? "ol" : "ul";
      return (
        <List start={ordered && start !== "" ? start : undefined} className={cn("flex flex-col gap-1 pl-5", ordered ? "list-decimal" : "list-disc")}>
          {items.map((item, n) => <li key={n}><Blocks tokens={item.tokens} /></li>)}
        </List>
      );
    }
    case "table": {
      const { header, rows } = token as Tokens.Table;
      return (
        <div className="overflow-x-auto">
          <table className="text-left text-xs [&_td]:border-t [&_td]:border-edge [&_td]:py-1 [&_td]:pr-3 [&_th]:py-1 [&_th]:pr-3">
            <thead><tr>{header.map((c, n) => <th key={n}><Inline tokens={c.tokens} /></th>)}</tr></thead>
            <tbody>{rows.map((r, n) => <tr key={n}>{r.map((c, i) => <td key={i}><Inline tokens={c.tokens} /></td>)}</tr>)}</tbody>
          </table>
        </div>
      );
    }
    // A list item's own line, or anything else (HTML): as text
    default: return "tokens" in token && token.tokens ? <Inline tokens={token.tokens} /> : <>{token.raw}</>;
  }
}

const Inline = ({ tokens = [] }: { tokens?: Token[] }) => tokens.map((t, n) => {
  switch (t.type) {
    case "strong": return <strong key={n} className="font-semibold"><Inline tokens={t.tokens} /></strong>;
    case "em": return <em key={n}><Inline tokens={t.tokens} /></em>;
    case "del": return <del key={n}><Inline tokens={t.tokens} /></del>;
    case "codespan": return <code key={n} className="rounded bg-foreground/10 px-1 py-0.5 font-mono text-[0.85em]">{t.text}</code>;
    case "br": return <br key={n} />;
    case "link": return /^(https?:|mailto:|\/(?!\/))/i.test(t.href)
      ? <a key={n} href={t.href} target={t.href.startsWith("/") ? undefined : "_blank"} rel="noopener noreferrer" className="font-medium underline underline-offset-2"><Inline tokens={t.tokens} /></a>
      : <Inline key={n} tokens={t.tokens} />;
    case "escape": case "image": return <Fragment key={n}>{t.text}</Fragment>;
    default: return "tokens" in t && t.tokens ? <Inline key={n} tokens={t.tokens} /> : <Fragment key={n}>{t.raw}</Fragment>;
  }
});

const PREVIEW = 8;   // lines shown of a long block until it is opened

// A block of code or a pasted file: its kind, size and Copy; a long one is folded. JSON is indented and coloured
function CodeBlock({ code, label }: { code: string; label: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const { lines, json } = useMemo(() => {
    let text = code, json = false;
    try { const v: unknown = JSON.parse(code); if (v && typeof v === "object") { text = JSON.stringify(v, null, 2); json = true; } } catch { /* not JSON */ }
    return { lines: text.split("\n"), json };
  }, [code]);
  const [lang, ...file] = label.split(" ");
  const long = lines.length > PREVIEW + 2;
  const shown = (long && !open ? lines.slice(0, PREVIEW) : lines).join("\n");
  const copy = () => copyText(lines.join("\n")).then(ok => { if (!ok) { toast.error("Couldn't copy. Select the text and copy it"); return; } setCopied(true); setTimeout(() => setCopied(false), 1500); });
  return (
    <div className="w-full min-w-0 overflow-hidden rounded-lg border border-edge bg-background text-foreground">
      <div className="flex items-center gap-2 border-b border-edge px-2.5 py-1 text-xs text-muted-foreground">
        <span className="min-w-0 flex-1 truncate">{file.join(" ") || (json ? "JSON" : lang || "Code")} · {lines.length} line{lines.length === 1 ? "" : "s"}</span>
        <button type="button" onClick={copy} aria-label="Copy" title="Copy" className="rounded p-1 hover:bg-accent hover:text-foreground">{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}</button>
      </div>
      <pre className={cn("overflow-auto px-2.5 py-2 font-mono text-xs leading-relaxed [overflow-wrap:normal]", open && "max-h-[50dvh]")}><code>{json ? colourJson(shown) : shown}</code></pre>
      {long && (
        <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="flex w-full items-center justify-center gap-1 border-t border-edge py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">
          <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />{open ? "Show less" : `Show all ${lines.length} lines`}
        </button>
      )}
    </div>
  );
}

// Names in the brand colour, text values in green, the rest as it is
const colourJson = (text: string) => text.split(/("(?:[^"\\]|\\.)*"(?:\s*:)?)/).map((part, n) =>
  n % 2 ? <span key={n} className={part.endsWith(":") ? "text-brand" : "text-success"}>{part}</span> : part);
