// One question to a connected AI integration (Anthropic or OpenAI), with what was said before and what is being talked
// about as it is now. What the AI can do is only the tools it is given.
import { aiEnded, isAiIntegration, keeper } from "@/lib/integrations/ai";
import type { AiQuestion } from "@/lib/integrations/ai-program";
import { askClaude } from "@/lib/integrations/claude-code";
import { askCodex } from "@/lib/integrations/codex";
import { SignInEnded } from "@/lib/errors";
import { getIntegration } from "@/lib/integrations/store";
import { MAX_MESSAGE, type ChatEvent, type Said } from "./types";

export interface Question<T> { ai: number; before: Said[]; text: string; send: (e: ChatEvent<T>) => void; signal: AbortSignal; model?: string; effort?: string }   // model, effort: instead of the integration's own
export interface Subject extends Pick<AiQuestion, "tools" | "run" | "rounds" | "pictures"> {
  system: string;
  current: string;   // what is talked about, as it is now: it goes with the question
  endings: { unfinished: string; long: string };
}

// The latest messages, as many as fit, from one of the user's. An answer without words (it failed) says nothing
function recent(before: Said[], text: string) {
  let all = before.filter(m => m.text.trim()).slice(-20);
  while (all.length && (all[0].role !== "user" || all.reduce((n, m) => n + m.text.length, text.length) > 2 * MAX_MESSAGE)) all = all.slice(1);
  return all;
}

export async function converse<T>({ ai: id, before, text, send, signal, ...other }: Question<T>, prepare: () => Promise<Subject>) {
  const ai = await getIntegration(id);
  const model = ai && isAiIntegration(ai) && (other.model ?? ai.config.model);
  if (!ai || !isAiIntegration(ai) || !model) { send({ type: "error", error: "This AI isn't connected any more. Reload the page" }); return; }
  send({ type: "status", text: "Getting ready…" });
  const { system, current, endings, ...rest } = await prepare();
  // The program takes one question: what was said before goes with it
  const said = recent(before, text).map(m => `<${m.role}>\n${m.text}\n</${m.role}>`).join("\n");
  const openai = ai.config.provider === "openai";
  let begun = false;   // it said or did something: asking again would do it twice
  const ask = async () => {
    const ended = await (openai ? askCodex : askClaude)(keeper(ai), {
      ...rest, run: (...call) => { begun = true; return rest.run(...call); }, signal, system, model, effort: other.model ? other.effort : ai.config.effort,
      prompt: `${said ? `<conversation_so_far>\n${said}\n</conversation_so_far>\n\n` : ""}${current}\n\n${text}`,
      text: words => { begun = true; send({ type: "text", text: words }); }, busy: () => send({ type: "status", text: `${openai ? "ChatGPT" : "Claude"} is busy, trying again…` }),
    });
    if (ended !== "done") send({ type: "error", error: ended === "declined" ? "The AI declined to answer this. Try to say it differently" : endings[ended] });
  };
  try { await ask(); }
  catch (err) {
    if (!(err instanceof SignInEnded) || !await aiEnded(ai, err)) throw err;
    if (begun) throw new Error("The Claude sign-in ended while it answered. Send it again");
    await ask().catch(async again => { if (again instanceof SignInEnded) await aiEnded(ai, again); throw again; });
  }
}
