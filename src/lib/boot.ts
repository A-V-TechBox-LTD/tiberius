// When this server process started. Set once per process (instrumentation calls it at startup) and kept on
// globalThis, which every bundle in the process shares. The update screen compares it to tell a real restart
// (new boot) from a network hiccup (same boot).
export function bootTime(): string {
  const g = globalThis as { __webappBoot?: string };
  return (g.__webappBoot ??= new Date().toISOString());
}
