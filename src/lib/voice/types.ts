// Shared by the server and the pages: the microphone button. What is said goes up as a recording, what comes of it comes back
// as it happens, a JSON line each
import { z } from "zod";
import { sceneActions } from "@/lib/automations/scene-types";

// What is to be done in the home
export const voicePlan = z.object({ actions: sceneActions.max(100), scenes: z.array(z.number().int().positive()).max(10), flows: z.array(z.number().int().positive()).max(10) });
export type VoicePlan = z.infer<typeof voicePlan>;

export type VoiceEvent =
  | { type: "heard"; text: string }
  | { type: "status"; text: string }
  | { type: "confirm"; what: string[]; plan: VoicePlan }     // a door, a gate, an alarm: done once a person presses Yes
  | { type: "did"; done: string[]; failed: string[] }
  | { type: "answer"; text: string }
  | { type: "sound"; mp3: string }                           // the answer, base64
  | { type: "note"; text: string }                           // why there is no sound
  | { type: "error"; error: string };

export const MAX_SECONDS = 30;                               // of one recording
export const MAX_SOUND = 4_000_000;                          // bytes: more than half a minute in any browser's format
