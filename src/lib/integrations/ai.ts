import { SignInEnded, describeError } from "@/lib/errors";
import { getRawSetting, setRawSetting } from "@/lib/encryption";
import type { Keeper } from "./ai-program";
import { BACKUP_ENDED, CLAUDE_ENDED, claudeAccount, claudeCode, claudeModels, endClaudeSignIn } from "./claude-code";
import { codex, codexAccount, endCodexSignIn } from "./codex";
import { getIntegration, listIntegrations, setIntegrationStatus, summarize, updateIntegration, type AiSettings, type Integration, type IntegrationConfig } from "./store";
import { isAi, type AiChoice, type AiModel, type AiProvider, type IntegrationDevices } from "./types";

// The AI integrations (Claude, ChatGPT): no devices, only a sign-in, a model and its effort. What uses AI (the flow chat)
// asks here for the connected ones; with none connected it isn't shown at all.

export type AiConfig = { provider: AiProvider } & AiSettings;
export type AiIntegration = Integration & { config: AiConfig };

export const isAiIntegration = (i: Integration): i is AiIntegration => isAi(i.config.provider);

export const isSignedIn = (c: AiConfig) => !!(c.signIn || c.backup);

export const NOT_SIGNED_IN: Record<AiProvider, string> = {
  anthropic: "Not signed in to Claude yet",
  openai: "Not signed in to ChatGPT yet",
};

// Shared by the server's bundles: one save at a time per integration
const saving = (globalThis as { __tiberiusAi?: Map<number, Promise<unknown>> }).__tiberiusAi ??= new Map();

// Saves part of the settings over what is saved now, one at a time
export function saveAi(i: Integration, patch: Partial<AiSettings>): Promise<void> {
  const next = (saving.get(i.id) ?? Promise.resolve()).catch(() => {}).then(async () => {
    const now = (await getIntegration(i.id))?.config;
    if (!now || now.provider !== i.config.provider) return;
    i.config = { ...now, ...patch } as IntegrationConfig;
    await updateIntegration(i.id, { config: i.config });
  });
  saving.set(i.id, next);
  return next;
}

const saved = async (i: Integration) => { const now = await getIntegration(i.id); return now && isAiIntegration(now) ? now.config : undefined; };

// The program's sign-in, in the integration's settings: always what is saved now
export const keeper = (i: Integration): Keeper => ({
  id: i.id,
  read: async () => (await saved(i))?.signIn,
  backup: async () => (await saved(i))?.backup?.token,
  save: (signIn, fresh) => saveAi(i, { signIn, ...(fresh ? { signedInAt: Date.now() } : {}) }),
});

// Asks the maker's program, which takes seconds to start: only for a check. What it said last is in the settings (models)
export async function aiModels(i: AiIntegration): Promise<AiModel[]> {
  if (!isSignedIn(i.config)) throw new SignInEnded(NOT_SIGNED_IN[i.config.provider]);
  const k = keeper(i);
  if (i.config.provider === "openai") {
    const { account, models } = await codexAccount(k);
    if (account !== i.config.account) await saveAi(i, { account });
    return models;
  }
  if (!i.config.signIn) {                            // on the backup token, which doesn't say whose it is
    if (i.config.backup!.ends <= Date.now()) throw new SignInEnded(BACKUP_ENDED, true);
    return claudeModels(k);
  }
  const models = claudeModels(k);                    // at the same time: each starts the program
  models.catch(() => {});
  const who = await claudeAccount(k);
  if (!who) throw new SignInEnded(CLAUDE_ENDED);
  if (who.account !== i.config.account || who.signInEnds !== i.config.signInEnds) await saveAi(i, { account: who.account, signInEnds: who.signInEnds });
  return models;
}

// What a model may be asked with: an effort it doesn't have goes back to its maker's own
export const effortFor = (model: AiModel, effort?: string) => effort && model.efforts?.includes(effort) ? effort : undefined;

// A sign-in that is over: its page asks to sign in again. True: there is another to go on with (the backup token)
export async function aiEnded(i: AiIntegration, ended: SignInEnded): Promise<boolean> {
  // Removed meanwhile, or signed in again: this is about the sign-in before
  const now = await saved(i);
  if (!now) return false;
  if (isSignedIn(now) && (ended.backup ? now.backup?.token !== i.config.backup?.token : now.signedInAt !== i.config.signedInAt)) { i.config = now; return true; }
  await saveAi(i, ended.backup ? { backup: undefined } : { signIn: undefined, signInEnds: undefined });
  if (isSignedIn(i.config)) { console.error(`[integration:${i.config.provider}] ${i.name}: ${ended.message} The backup token is used`); return true; }
  await setIntegrationStatus(i.id, "error", ended.message);
  return false;
}

// What a connected AI says on its card
export const usedNow = (i: AiIntegration, model: AiModel) => i.config.signIn ? model.label : `${model.label}, on the backup token`;

// Its page as of the last check, without asking anything
export const savedAi = async (i: AiIntegration): Promise<IntegrationDevices> =>
  ({ integration: summarize(i), devices: [], models: i.config.models, answers: (await connectedAis())[0] });

const FIRST_CHOICE = "opus";

// Reads the models: this is the integration's connection check. The first time, and when the chosen model is gone,
// a model is chosen: Claude's Opus, or the first one ChatGPT lists
export async function loadAi(i: AiIntegration): Promise<IntegrationDevices> {
  const result = async (status: "connected" | "pending" | "error", message: string): Promise<IntegrationDevices> =>
    ({ ...await savedAi({ ...i, status, statusMessage: message, checkedAt: new Date() }), ...(status === "error" ? { error: message } : {}) });
  if (!isSignedIn(i.config)) {
    (i.config.provider === "anthropic" ? claudeCode() : codex()).catch(err => console.error(`[ai] ${describeError(err)}`));   // ready when the button is pressed
    // Never signed in: not connected. Ended: the reason stays
    const ended = i.status === "error" && i.statusMessage;
    if (!ended) await setIntegrationStatus(i.id, "pending", NOT_SIGNED_IN[i.config.provider]);
    return ended ? result("error", i.statusMessage!) : result("pending", NOT_SIGNED_IN[i.config.provider]);
  }
  try {
    const models = await aiModels(i);
    if (!models.length) throw new Error("No models are available to this account");
    i.config = await saved(i) ?? i.config;           // a model may have been chosen meanwhile
    let model = models.find(m => m.value === i.config.model);
    // A name that follows the newest model ("opus") is another model after an update
    if (!model || model.label !== i.config.modelLabel) {
      model ??= models.find(m => m.value === FIRST_CHOICE) ?? models[0];
      await saveAi(i, { model: model.value, modelLabel: model.label, effort: effortFor(model, i.config.effort) });
    }
    if (JSON.stringify(models) !== JSON.stringify(i.config.models)) await saveAi(i, { models });
    await setIntegrationStatus(i.id, "connected", usedNow(i, model));
    return result("connected", usedNow(i, model));
  } catch (err) {
    const message = describeError(err);
    console.error(`[integration:${i.config.provider}] ${i.name}: ${message}`);
    if (err instanceof SignInEnded) { if (await aiEnded(i, err)) return loadAi(i); } else await setIntegrationStatus(i.id, "error", message);
    return result("error", message);
  }
}

// Once a day: each program renews its sign-in when it is time, and one that is over is noticed
export async function keepAiSignedIn() {
  for (const i of await listIntegrations()) if (isAiIntegration(i) && isSignedIn(i.config)) await loadAi(i);
}

// Which AI answers the chat of Flows, Scenes, Dashboards and Floorplans, for everyone: the one chosen, else the first by name
const CHAT_AI = "chat_ai";

// The AIs that can be used now: the one that answers first, then by name
export async function connectedAis(): Promise<AiChoice[]> {
  const chosen = await getRawSetting(CHAT_AI);
  return (await listIntegrations()).filter(isAiIntegration).filter(i => isSignedIn(i.config) && i.config.model)
    .map(i => ({ id: i.id, provider: i.config.provider, name: i.name, model: i.config.modelLabel ?? i.config.model!, chosen: String(i.id) === chosen }))
    .sort((a, b) => Number(b.chosen) - Number(a.chosen));
}

export async function chooseChatAi(id: number): Promise<AiChoice | undefined> {
  const ai = (await connectedAis()).find(a => a.id === id);
  if (!ai) return;
  await setRawSetting(CHAT_AI, String(id));
  return { ...ai, chosen: true };
}

// Removed: the provider ends the sign-in. Never in the way: it says so in the log if it couldn't
export async function revokeAi(i: AiIntegration) {
  try {
    await (i.config.provider === "anthropic" ? endClaudeSignIn : endCodexSignIn)(keeper(i));
  } catch (err) { console.error(`[integration:${i.config.provider}] ${i.name}: the sign-in wasn't ended there: ${describeError(err)}`); }
}
