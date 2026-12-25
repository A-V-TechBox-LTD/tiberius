const MAX_LENGTH = 300;
const GENERIC_NETWORK_MESSAGES = ["fetch failed", "Connection error."];

// The platform ended a sign-in: only a person can start it again. backup: it was Claude's backup token
export class SignInEnded extends Error {
  constructor(message: string, public backup = false) { super(message); }
}

type ErrorLike = { message?: unknown; errorMessage?: unknown; code?: unknown; errorCode?: unknown; cause?: unknown };

function truncate(message: string) {
  return message.length > MAX_LENGTH ? `${message.slice(0, MAX_LENGTH)}…` : message;
}

export function describeError(err: unknown): string {
  if (!err || typeof err !== "object") return String(err ?? "Unknown error");

  // JSON.parse's own words ("Unexpected token…") say nothing to a person
  if (err instanceof SyntaxError && /JSON/.test(err.message)) return "The answer couldn't be read";

  const chain: ErrorLike[] = [];
  for (let e: unknown = err; e && typeof e === "object" && chain.length < 5; e = (e as ErrorLike).cause) chain.push(e as ErrorLike);

  const text = (e: ErrorLike) => [e.errorMessage, e.message].find(v => typeof v === "string" && v.trim()) as string | undefined;
  let message = (text(chain[0]) ?? "Unknown error").split("\n")[0].trim();

  if (GENERIC_NETWORK_MESSAGES.includes(message)) {
    const root = [...chain].reverse().map(text).find(Boolean);
    if (root && !GENERIC_NETWORK_MESSAGES.includes(root)) message = `Network error: ${root.split("\n")[0].trim()}`;
  }

  const code = chain.flatMap(e => [e.code, e.errorCode]).find(v => typeof v === "string" && v) as string | undefined;
  if (code && !message.includes(code)) message += ` (${code})`;

  return truncate(message);
}

export async function describeHttpFailure(res: Response): Promise<string> {
  const body = await res.text().catch(() => "");
  let detail = "";
  try {
    const json = JSON.parse(body) as { error_description?: string; error?: string | { message?: string }; message?: string };
    detail = json.error_description ?? (typeof json.error === "string" ? json.error : json.error?.message) ?? json.message ?? "";
  } catch {
    detail = body.slice(0, 120);
  }
  return truncate(`HTTP ${res.status}${detail ? `: ${detail}` : ""}`);
}
