import { Environment, Interpreter, parse, tokenize } from "@huggingface/jinja";
import { shared } from "@/lib/shared";

// The value and command templates of MQTT discovery are Jinja ("{{ value_json.temperature | round(1) }}"). The engine
// (@huggingface/jinja) has Jinja's own filters for text and lists; the ones for numbers, and those Home Assistant adds,
// are here: each "x | filter(y)" with one of these names is turned into a call of the function

const num = (v: unknown, otherwise?: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "boolean" ? Number(v) : typeof v === "string" && v.trim() ? Number(v) : NaN;
  if (Number.isFinite(n)) return n;
  if (otherwise !== undefined) return otherwise as number;
  throw new Error("not a number");
};
const FILTERS: Record<string, (...a: never[]) => unknown> = {
  round: (v: unknown, digits: unknown = 0, how: unknown = "common") => {
    const f = 10 ** Number(digits), x = num(v) * f;
    return (how === "floor" ? Math.floor(x) : how === "ceil" ? Math.ceil(x) : Math.round(x)) / f;
  },
  int: (v: unknown, otherwise: unknown = 0) => Math.trunc(num(v, otherwise)),
  float: (v: unknown, otherwise: unknown = 0) => num(v, otherwise),
  is_defined: (v: unknown) => { if (v === undefined) throw new Error("not there"); return v; },
  iif: (v: unknown, yes: unknown = true, no: unknown = false) => v ? yes : no,
  multiply: (v: unknown, by: unknown) => num(v) * num(by),
  add: (v: unknown, more: unknown) => num(v) + num(more),
  bitwise_and: (v: unknown, w: unknown) => num(v) & num(w),
  bitwise_or: (v: unknown, w: unknown) => num(v) | num(w),
  from_json: (v: unknown) => JSON.parse(String(v)),
  regex_replace: (v: unknown, find: unknown = "", by: unknown = "") => String(v).replace(new RegExp(String(find), "g"), String(by).replace(/\\(\d)/g, "$$$1")),
  regex_findall_index: (v: unknown, find: unknown = "", at: unknown = 0) => { const m = [...String(v).matchAll(new RegExp(String(find), "g"))][Number(at)]; if (!m) throw new Error("not there"); return m[1] ?? m[0]; },
  bool: (v: unknown) => v === true || /^(1|true|yes|on|enable)$/i.test(String(v)),
};
const CALLS = Object.keys(FILTERS).map(name => [`f_${name}`, FILTERS[name]] as const);

type Node = { type?: string; [k: string]: unknown };
function rewrite(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(rewrite);
  if (node instanceof Map) return new Map([...node].map(([k, v]) => [rewrite(k), rewrite(v)]));
  if (!node || typeof node !== "object") return node;
  const n = node as Node;
  // The filter before what is in it: its own call, round(1), isn't one of a function
  if (n.type === "FilterExpression") {
    const f = n.filter as Node, callee = f.type === "CallExpression" ? f.callee as Node : f, name = String(callee.value);
    if (name in FILTERS) return { type: "CallExpression", callee: { type: "Identifier", value: `f_${name}` }, args: [rewrite(n.operand), ...(f.type === "CallExpression" ? rewrite(f.args) as unknown[] : [])] };
  }
  for (const k of Object.keys(n)) n[k] = rewrite(n[k]);
  if (n.type === "CallExpression" && (n.callee as Node).type === "Identifier" && String((n.callee as Node).value) in FILTERS) n.callee = { type: "Identifier", value: `f_${(n.callee as Node).value}` };
  return n;
}

const parsed = shared("mqtt templates", () => new Map<string, ReturnType<typeof parse>>());

// null: the template can't be worked out with this message (a field it needs isn't in it)
export function render(template: string, values: Record<string, unknown>): string | null {
  try {
    let program = parsed.get(template);
    if (!program) {
      if (parsed.size > 2000) parsed.clear();
      program = rewrite(parse(tokenize(template, { lstrip_blocks: true, trim_blocks: true }))) as ReturnType<typeof parse>;
      parsed.set(template, program);
    }
    const env = new Environment();
    for (const [name, f] of CALLS) env.set(name, f);
    for (const [name, v] of Object.entries({ true: true, false: false, none: null, True: true, False: false, None: null, ...values })) env.set(name, v);
    return String((new Interpreter(env).run(program) as { value: unknown }).value).trim();
  } catch { return null; }
}

// A message through a value template: the text itself, and its JSON when it is one
export function valueOf(template: unknown, payload: string): string | null {
  if (typeof template !== "string" || !template) return payload;
  let json: unknown;
  try { json = JSON.parse(payload); } catch { /* plain text */ }
  return render(template, { value: payload, ...(json !== undefined ? { value_json: json } : {}) });
}
