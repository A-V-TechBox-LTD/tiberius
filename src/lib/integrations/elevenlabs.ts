import { z } from "zod";
import { SignInEnded, describeError } from "@/lib/errors";
import { connectedAis } from "./ai";
import { logProblem } from "./log";
import { getIntegration, listIntegrations, setIntegrationStatus, summarize, updateIntegration, type ElevenLabsSettings, type Integration } from "./store";
import { SPOKEN, type AiChoice, type IntegrationDevices, type SpeechUsage } from "./types";

// ElevenLabs: the ears and the voice of the microphone button (lib/voice). It has no devices. What was said goes there as a
// recording and comes back as words; what the AI answers goes there as words and comes back as sound. Who thinks is an AI
// integration (Anthropic or OpenAI), never ElevenLabs. Needs only an API key: its free plan is enough for a home

const API = "https://api.elevenlabs.io";
const HEARS = "scribe_v3", SPEAKS = "eleven_v4_turbo";   // turbo: speech starts sooner, and half the price
const LONGEST_ANSWER = 600;                              // characters read aloud: the rest is on the screen

export type ElevenLabs = Integration & { config: { provider: "elevenlabs" } & ElevenLabsSettings };
export const isElevenLabs = (i: Integration): i is ElevenLabs => i.config.provider === "elevenlabs";

// What a key may be kept from doing: a new key may do nothing until it is allowed, so the message says what to turn on
const ALLOW = { hear: "Speech to Text", speak: "Text to Speech", voices: "Voices (Read)", usage: "User (Read)" };
class NotAllowed extends Error {}

export function problemOf(status: number, body: unknown, what: keyof typeof ALLOW): Error {
  const raw = (body as { detail?: unknown } | null)?.detail, detail = (typeof raw === "object" && raw && !Array.isArray(raw) ? raw : {}) as { status?: string; code?: string; message?: string };
  const said = `${detail.status} ${detail.code}`;
  if (/missing_permissions/.test(said)) return new NotAllowed(`The API key may not do this yet: in ElevenLabs, edit the key and allow ${ALLOW[what]}`);
  if (/detected_unusual_activity/.test(said)) return new Error("ElevenLabs refuses its free plan on this network, as it does with some VPNs and shared addresses. A paid plan works");
  if (/paid_plan_required/.test(said)) return new Error("This voice needs a paid ElevenLabs plan. Choose another one");
  if (/voice_not_found/.test(said)) return new Error("This voice isn't in the ElevenLabs account any more. Choose another one");
  if (/quota_exceeded|insufficient_credits/.test(said) || status === 402) return new Error("The ElevenLabs allowance is used up");
  if (/invalid_api_key/.test(said) || status === 401) return new SignInEnded("ElevenLabs doesn't accept this API key");
  if (status === 429) return new Error("ElevenLabs is busy. Try again in a moment");
  return new Error(`ElevenLabs: ${detail.message ?? `it answered with an error (HTTP ${status})`}`);
}

async function call(key: string, what: keyof typeof ALLOW, path: string, init: RequestInit = {}, signal?: AbortSignal): Promise<Response> {
  const late = AbortSignal.timeout(20_000);
  const res = await fetch(API + path, { ...init, headers: { ...init.headers, "xi-api-key": key }, signal: signal ? AbortSignal.any([signal, late]) : late });
  if (!res.ok) throw problemOf(res.status, await res.json().catch(() => null), what);
  return res;
}
const json = (body: object): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

// ---- Hearing and speaking ----

// Names it should know (devices, areas, scenes), as it takes them: up to 5 words, and no more than 100, as with more every
// question is charged as 20 seconds
export function hints(names: string[]): string[] {
  const clean = names.map(n => n.replace(/[<>{}[\]\\]/g, " ").replace(/\s+/g, " ").trim());
  return [...new Set(clean.filter(n => n.length > 1 && n.length <= 50 && n.split(" ").length <= 5))].slice(0, 100);
}

export async function hear(i: ElevenLabs, sound: Blob, names: string[], signal?: AbortSignal): Promise<string> {
  const form = new FormData();
  form.set("model_id", HEARS);
  form.set("file", sound, "said");
  if (i.config.language) form.set("language_code", i.config.language);
  form.set("tag_audio_events", "false");
  form.set("timestamps_granularity", "none");
  for (const name of hints(names)) form.append("keyterms", name);
  const { text } = await (await call(i.config.apiKey, "hear", "/v1/speech-to-text", { method: "POST", body: form }, signal)).json() as { text?: string };
  return (text ?? "").trim();
}

// Cut at the end of a sentence, where there is one
export function readAloud(text: string): string {
  const plain = text.replace(/[*_`#>]+/g, "").replace(/\s+/g, " ").trim();
  if (plain.length <= LONGEST_ANSWER) return plain;
  const cut = plain.slice(0, LONGEST_ANSWER), end = Math.max(...[". ", "! ", "? ", "; "].map(s => cut.lastIndexOf(s)));
  return end > LONGEST_ANSWER / 3 ? cut.slice(0, end + 1) : cut.slice(0, cut.lastIndexOf(" "));
}

// An MP3; as: for a speaker that takes only plain sound. One without a chosen voice speaks with the first there is: whoever
// asks for sound has no screen to read from
export async function speak(i: ElevenLabs, text: string, signal?: AbortSignal, as = "mp3_44100_64"): Promise<Buffer> {
  const { language } = i.config, voice = i.config.voice || i.config.voices?.[0]?.value;
  if (!voice) throw new Error("The ElevenLabs account has no voice");
  const res = await call(i.config.apiKey, "speak", `/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=${as}`,
    json({ text: readAloud(text), model_id: SPEAKS, ...(language ? { language_code: language } : {}) }), signal);
  return Buffer.from(await res.arrayBuffer());
}

// ---- The integration ----

interface Voice { value: string; label: string; sample?: string }
const save = async (i: ElevenLabs, patch: Partial<ElevenLabsSettings>) => {
  const now = await getIntegration(i.id);   // over what is saved now: a choice may have been made meanwhile
  if (!now || !isElevenLabs(now)) return;
  i.config = { ...now.config, ...patch };
  await updateIntegration(i.id, { config: i.config });
};

async function readVoices(key: string): Promise<Voice[]> {
  const { voices } = await (await call(key, "voices", "/v2/voices?page_size=100&sort=name&sort_direction=asc")).json() as { voices: { voice_id: string; name: string; preview_url?: string | null }[] };
  return voices.map(v => ({ value: v.voice_id, label: v.name, ...(v.preview_url?.startsWith("https://") ? { sample: v.preview_url } : {}) }));
}

// Whether the key may hear and speak, without using any of the allowance: questions that can't be answered (no sound, no such
// voice) are refused for the key first
async function mayBoth(key: string) {
  const form = new FormData();
  form.set("model_id", HEARS);
  const tried = await Promise.allSettled([call(key, "hear", "/v1/speech-to-text", { method: "POST", body: form }), call(key, "speak", "/v1/text-to-speech/none", json({ text: "-", model_id: SPEAKS }))]);
  for (const t of tried) if (t.status === "rejected" && (t.reason instanceof NotAllowed || t.reason instanceof SignInEnded)) throw t.reason;
}

// null: the key may not read it, which nothing depends on
const readUsage = (key: string): Promise<SpeechUsage | null> => call(key, "usage", "/v1/user/subscription").then(r => r.json()).then(
  (s: { character_count: number; character_limit: number; next_character_count_reset_unix?: number | null }) =>
    ({ used: s.character_count, of: s.character_limit, ...(s.next_character_count_reset_unix ? { renews: new Date(s.next_character_count_reset_unix * 1000).toISOString() } : {}) }), () => null);

// Its page as of the last check, without asking anything
export async function savedElevenLabs(i: ElevenLabs): Promise<IntegrationDevices> {
  return { integration: summarize(i), devices: [], speech: { voices: (i.config.voices ?? []).map(({ value, label, sample }) => ({ value, label, sample: !!sample })), usage: i.config.usage ?? null, ais: await thinkers() } };
}

// Reads the voices: this is the integration's connection check
export async function loadElevenLabs(i: ElevenLabs): Promise<IntegrationDevices> {
  const { apiKey } = i.config;
  try {
    const [voices, usage] = await Promise.all([readVoices(apiKey), readUsage(apiKey), mayBoth(apiKey)]);
    // The first time, and when the chosen one is gone, a voice is chosen; "" is a choice too: no voice
    const had = i.config.voice, voice = had === "" || voices.some(v => v.value === had) ? had : voices[0]?.value ?? "";
    await save(i, { voices, usage: usage ?? undefined, ...(voice !== had ? { voice } : {}) });
    const message = `${voices.length} voice${voices.length === 1 ? "" : "s"}`;
    logProblem(`${i.id}`, "", null);
    await setIntegrationStatus(i.id, "connected", message);
    return savedElevenLabs({ ...i, status: "connected", statusMessage: message, checkedAt: new Date() });
  } catch (err) {
    const message = describeError(err);
    logProblem(`${i.id}`, `[integration:elevenlabs] ${i.name}`, message);
    await setIntegrationStatus(i.id, "error", message);
    return { ...await savedElevenLabs({ ...i, status: "error", statusMessage: message, checkedAt: new Date() }), error: message };
  }
}

// A voice's own sample, which costs nothing
export async function sampleOf(i: ElevenLabs, voice: string): Promise<ArrayBuffer | null> {
  const url = i.config.voices?.find(v => v.value === voice)?.sample;
  if (!url) return null;
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  return res.ok ? res.arrayBuffer() : null;
}

// ---- Who hears and who thinks ----

// The first one, by name
export const findElevenLabs = async () => (await listIntegrations()).find(isElevenLabs) ?? null;

// Every model of every connected AI: "4:opus"
async function thinkers(): Promise<{ value: string; label: string }[]> {
  const ais = await connectedAis(), all = await listIntegrations();
  return ais.flatMap(a => {
    const c = all.find(i => i.id === a.id)?.config;
    const models = c?.provider === a.provider && c.models?.length ? c.models : [];
    return models.map(m => ({ value: `${a.id}:${m.value}`, label: `${a.name} · ${m.label}` }));
  });
}

// The AI that answers what is said: the one chosen for it, while it is there, else the one that answers the chats. It thinks as
// little as its model can: someone is waiting
export async function thinker(i: ElevenLabs): Promise<{ ai: AiChoice; model?: string; effort?: string } | null> {
  const ais = await connectedAis(), [id, ...rest] = (i.config.answers ?? "").split(":"), chosen = ais.find(a => String(a.id) === id), ai = chosen ?? ais[0];
  if (!ai) return null;
  const c = (await getIntegration(ai.id))?.config, models = c && (c.provider === "anthropic" || c.provider === "openai") ? c.models ?? [] : [];
  const model = models.find(m => m.value === (chosen ? rest.join(":") : undefined)) ?? models.find(m => c && "model" in c && m.value === c.model);
  return { ai, model: model?.value, effort: ["minimal", "low"].find(e => model?.efforts?.includes(e)) };
}

// The microphone button is there when something can hear and something can think
export async function voiceReady(): Promise<boolean> {
  return !!await findElevenLabs() && (await connectedAis()).length > 0;
}

const choice = z.object({ voice: z.string().max(100), language: z.enum(["", ...SPOKEN]), answers: z.string().max(200) }).partial();

// Chosen on its page. Answers with what changed, for the audit log; null: it isn't there (any more)
export async function chooseSpeech(i: ElevenLabs, input: unknown): Promise<string | null> {
  const parsed = choice.safeParse(input);
  if (!parsed.success) return null;
  const { voice, language, answers } = parsed.data, did: string[] = [];
  if (voice !== undefined) {
    const v = i.config.voices?.find(x => x.value === voice);
    if (voice && !v) return null;
    did.push(v ? `voice ${v.label}` : "no voice");
  }
  if (language !== undefined) did.push(`language ${language || "any"}`);
  if (answers !== undefined) {
    const a = answers ? (await thinkers()).find(x => x.value === answers) : undefined;
    if (answers && !a) return null;
    did.push(a ? `${a.label} thinks` : "the AI of the chats thinks");
  }
  if (!did.length) return null;
  await save(i, parsed.data);
  return did.join(", ");
}
