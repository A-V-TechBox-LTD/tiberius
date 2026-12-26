// Shared by the server and the pages: the talk with the AI about one flow, scene, dashboard or floorplan

// The longest message: room for a pasted export of another system
export const MAX_MESSAGE = 60_000;

export interface Said { role: "user" | "assistant"; text: string; error?: string }

// What an answer brings, one JSON line each: what the AI is doing, its words as they come, what it built
export type ChatEvent<T> =
  | { type: "status"; text: string }
  | { type: "text"; text: string }
  | { type: "result"; result: T }
  | { type: "error"; error: string };

// Words as they are kept and shown: no blank start, no gaps between what was said before and after a step
export const joined = (text: string, more: string) => (text + more).replace(/^\s+/, "").replace(/\n{3,}/g, "\n\n");
