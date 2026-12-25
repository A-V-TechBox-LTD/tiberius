// An integration that stays unreachable is read again every few seconds: its error is logged when it appears or changes,
// not on every read. message null: it works again.
const logged = ((globalThis as { __tiberiusLogged?: Map<string, string> }).__tiberiusLogged ??= new Map());

export function logProblem(key: string, line: string, message: string | null) {
  if (message === null) { logged.delete(key); return; }
  if (logged.get(key) === message) return;
  logged.set(key, message);
  console.error(`${line}: ${message}`);
}
