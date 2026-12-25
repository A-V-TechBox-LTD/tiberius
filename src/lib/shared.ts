// The built server has its code several times over (the pages and routes, and what instrumentation.ts starts): a plain
// variable of a module exists once in each. What all of them must see (a queue per device, a sign-in under way, a cache
// that one clears for the other) is kept here, once per process. scripts/check-shared.mjs refuses plain ones in src/lib
export function shared<T>(name: string, make: () => T): T {
  const all = ((globalThis as { __tiberiusShared?: Map<string, unknown> }).__tiberiusShared ??= new Map());
  if (!all.has(name)) all.set(name, make());
  return all.get(name) as T;
}
