"use client";

// Configuration → Settings → Visual, the same on a phone and from md: light or dark, a style, colours, and three questions
// about the look. Fine-tune holds the sliders. Every change shows and is saved at once.
// It is all the user's own but the colours: those are the webapp's, for everyone, and only administrators see them.
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronRight, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { DESIGN_THEMES, DESIGN_THEME_VALUES, GLASS_DEFAULTS, GLASS_PALETTES, paintDesignTheme, type DesignTheme, type GlassStyle, type GlassStyles, type Theme } from "@/lib/design-themes";
import { COLOUR_PAIRS, DEFAULT_PAIR, brandCssVars, isHex, isReadyMade, samePair, suggestAccent, type ColourPair } from "@/lib/webapp-shared";
import { save } from "@/lib/instant-save";
import { saveTheme, sendTheme, usePageDark, useShownTheme, useThemeElsewhere } from "@/lib/theme-client";
import { cn } from "@/lib/utils";

const URL = "/api/theme";

const SLIDERS = [
  { key: "tint", label: "Transparency", low: "Clear", high: "Frosted" },
  { key: "blur", label: "Blur", low: "Sharp", high: "Soft" },
  { key: "glow", label: "Glow", low: "None", high: "Strong" },
  { key: "grain", label: "Grain", low: "None", high: "Visible" },
  { key: "round", label: "Corners", low: "Square", high: "Round" },
] as const satisfies readonly { key: keyof GlassStyle; label: string; low: string; high: string }[];

const GLOWS = [
  { key: "glow1", label: "Glow colour", index: 0 },
  { key: "glow2", label: "Second glow colour", index: 1 },
] as const;

// ─── The questions ───────────────────────────────────────────────────────

type Backdrop = Pick<GlassStyle, "tint" | "blur" | "glow" | "grain">;
const backdrops = (theme: DesignTheme): Record<"calm" | "normal" | "vivid", Backdrop> => {
  const { tint, blur, glow, grain } = GLASS_DEFAULTS[theme];
  return { calm: { tint: 70, blur: 70, glow: 30, grain: 0 }, normal: { tint, blur, glow, grain }, vivid: { tint: 10, blur: 35, glow: 100, grain } };
};
// Soft is the theme's own corner, where that is neither square nor fully round
const corners = (theme: DesignTheme) => {
  const own = GLASS_DEFAULTS[theme].round;
  return { square: { round: 0 }, soft: { round: own > 25 && own < 90 ? own : 55 }, round: { round: 100 } };
};

// The choice closest to the style: after Fine-tune the one it resembles most stays marked
function nearest<K extends string>(choices: Record<K, Partial<GlassStyle>>, style: GlassStyle): K {
  const far = (c: Partial<GlassStyle>) => Object.entries(c).reduce((sum, [k, v]) => sum + Math.abs(Number(v) - Number(style[k as keyof GlassStyle])), 0);
  return (Object.keys(choices) as K[]).reduce((best, k) => (far(choices[k]) < far(choices[best]) ? k : best));
}

const isDefault = (theme: DesignTheme, s: GlassStyle) => (Object.keys(s) as (keyof GlassStyle)[]).every(k => s[k] === GLASS_DEFAULTS[theme][k]);

// ─── Saving ───────────────────────────────────────────────────────────────────

// The styles repaint the page at once and are saved a moment after the last move
function useGlassStyles(initial: GlassStyles) {
  const [styles, setStyles] = useState(initial);
  const latest = useRef(initial);
  const pending = useRef(new Set<DesignTheme>());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const last = useRef<Promise<unknown>>(Promise.resolve());

  // One theme after the other: the server adds each to what it has
  function flush() {
    clearTimeout(timer.current);
    for (const theme of pending.current) {
      const style = latest.current[theme];
      last.current = last.current.then(() => sendTheme(URL, { glass: { theme, style } }));
    }
    pending.current.clear();
  }
  const leave = useRef(flush);
  useEffect(() => { leave.current = flush; });
  useEffect(() => () => leave.current(), []);   // a change still waiting when the page is left is sent anyway

  // Changed on another browser: shown here too, unless a change made here is still waiting
  useThemeElsewhere(({ glass }) => {
    if (!glass || pending.current.size) return;
    latest.current = glass;
    setStyles(glass);
  });

  // `shown`: the theme the page is in
  function change(shown: DesignTheme, patches: Partial<Record<DesignTheme, Partial<GlassStyle>>>) {
    const next = { ...latest.current };
    for (const theme of Object.keys(patches) as DesignTheme[]) {
      next[theme] = { ...next[theme], ...patches[theme] };
      pending.current.add(theme);
    }
    latest.current = next;
    setStyles(next);
    paintDesignTheme(shown, next);
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 400);
  }

  return { styles, change };
}

const glowsOf = (styles: GlassStyles) => Object.fromEntries(DESIGN_THEME_VALUES.map(t => [t, { glow1: styles[t].glow1, glow2: styles[t].glow2 }]));
const glowsFrom = (pair: ColourPair) => Object.fromEntries(DESIGN_THEME_VALUES.map(t => [t, { glow1: pair.primary, glow2: pair.accent }]));

// ─── Pieces ───────────────────────────────────────────────────────────────────

function Group({ title, whose, children }: { title: string; whose: string; children: React.ReactNode }) {
  return (
    <section className="@container min-w-0 space-y-2.5">
      <h2 className="flex items-baseline gap-2 font-semibold">{title}<span className="text-xs font-normal text-muted-foreground">{whose}</span></h2>
      {children}
    </section>
  );
}

// The webapp in small, in one of the styles, with the colours, glow and corners it would have.
// Everything in it is in em, a twentieth of its width, so it is the same picture at any size
function Miniature({ theme, style, dark }: { theme: DesignTheme; style: GlassStyle; dark: boolean }) {
  const { base } = DESIGN_THEMES.find(t => t.value === theme)!;
  const [from, to] = dark ? base.dark : base.light;
  const own = GLASS_PALETTES[theme], hue1 = style.glow1 || own[0];
  const orb = (n: number) => `color-mix(in srgb, oklch(from ${(n % 2 ? style.glow2 : style.glow1) || own[n]} ${dark ? "0.5 min(c, 0.2)" : "0.8 min(c, 0.17)"} h) ${style.glow * 0.9}%, transparent)`;
  const line = theme === "spatial" ? `color-mix(in oklab, ${hue1} 60%, transparent)` : dark ? "rgb(255 255 255 / 0.22)" : "rgb(30 35 60 / 0.16)";
  const grid = `color-mix(in oklab, ${hue1} 12%, transparent)`;
  const ink = (alpha: number) => (dark ? `rgb(255 255 255 / ${alpha})` : `rgb(25 28 45 / ${alpha})`);
  const pane = (scale: number): React.CSSProperties => ({
    background: dark ? `oklch(from ${hue1} ${theme === "expressive" ? "0.45 0.1" : "0.35 0.03"} h / ${0.2 + style.tint * 0.006})` : `rgb(255 255 255 / ${0.3 + style.tint * 0.006})`,
    border: `0.0625rem solid ${line}`, borderRadius: `${(style.round / 100) ** 1.7 * scale}em`,
  });
  const pill = { borderRadius: `${style.round * 0.005}em` };
  const bar = (width: string, alpha: number) => <span className="block h-[0.25em] rounded-full" style={{ width, background: ink(alpha) }} />;
  return (
    <span aria-hidden className="block [container-type:inline-size]">
      <span className="flex aspect-[16/8.4] gap-[0.5em] p-[0.625em] text-[5cqw]" style={{
        background: [
          `radial-gradient(45% 60% at 6% 4%, ${orb(0)}, transparent)`, `radial-gradient(38% 52% at 54% 46%, ${orb(1)}, transparent)`,
          `radial-gradient(42% 58% at 98% 6%, ${orb(2)}, transparent)`, `radial-gradient(36% 48% at 30% 102%, ${orb(3)}, transparent)`,
          `radial-gradient(40% 48% at 88% 94%, ${orb(4)}, transparent)`,
          ...(theme === "spatial" ? [`linear-gradient(${grid} 0.0625rem, transparent 0) 0 0 / 1em 1em`, `linear-gradient(90deg, ${grid} 0.0625rem, transparent 0) 0 0 / 1em 1em`] : []),
          `linear-gradient(160deg, ${from}, ${to})`,
        ].join(", "),
      }}>
        <span className="flex w-1/4 flex-col gap-[0.375em] p-[0.5em]" style={pane(1.1)}>
          {bar("70%", 0.85)}
          <span className="h-[0.625em] bg-primary" style={pill} />
          {bar("60%", 0.4)}{bar("75%", 0.4)}
        </span>
        <span className="flex flex-1 flex-col gap-[0.5em] p-[0.625em]" style={pane(1.1)}>
          <span className={cn("h-[0.375em] w-2/5 rounded-full", theme === "expressive" && "bg-primary")} style={theme === "expressive" ? undefined : { background: ink(0.9) }} />
          <span className="grid flex-1 grid-cols-3 gap-[0.375em]">
            {["w-3/5 bg-primary", "w-2/5", "w-3/5 bg-primary"].map((on, n) => (
              <span key={n} className="flex flex-col justify-between p-[0.375em]" style={pane(0.8)}>
                {bar("65%", 0.55)}
                <span className={cn("h-[0.5em]", on)} style={n === 1 ? { ...pill, background: "var(--accent-dark)" } : pill} />
              </span>
            ))}
          </span>
        </span>
      </span>
    </span>
  );
}

// A page with its sidebar, light and dark; System shows half of each
const MODES = [{ value: "system", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }] as const;
function ModePicture({ mode }: { mode: Theme }) {
  const page = (dark: boolean) => {
    const ink = (alpha: number) => ({ background: dark ? `rgb(255 255 255 / ${alpha})` : `rgb(25 28 45 / ${alpha})` });
    return (
      <span className="absolute inset-0 flex gap-[6%] p-[8%]" style={{ background: dark ? "#14161f" : "#eef1f7" }}>
        <span className="w-1/4 rounded-sm" style={ink(0.12)} />
        <span className="flex flex-1 flex-col gap-[10%]">
          <span className="h-[14%] w-1/2 rounded-sm bg-primary" />
          <span className="flex-1 rounded-sm" style={ink(0.12)} />
          <span className="flex-1 rounded-sm" style={ink(0.12)} />
        </span>
      </span>
    );
  };
  return (
    <span aria-hidden className="relative block aspect-[16/8.4] overflow-hidden">
      {page(mode === "dark")}
      {mode === "system" && <span className="absolute inset-0 [clip-path:polygon(100%_0,100%_100%,0_100%)]">{page(true)}</span>}
    </span>
  );
}

// One of the pictures to choose from, with its name under it
function Choice({ label, active, onClick, children }: { label: string; active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick}
      className={cn("min-w-0 overflow-hidden rounded-xl border text-left outline-2 outline-offset-2 outline-transparent transition-colors focus-visible:outline-ring", active ? "border-brand ring-2 ring-brand/40" : "border-border hover:border-brand/50")}>
      {children}
      <span className="flex items-center justify-between gap-2 px-3 py-2 text-sm font-semibold">{label}{active && <Check className="h-4 w-4 shrink-0 text-brand" />}</span>
    </button>
  );
}

// A round colour that opens the system's colour picker: `onPreview` while it moves, `onCommit` when it closes
function ColourDot({ label, value, className, onPreview, onCommit }: { label: string; value: string; className: string; onPreview: (v: string) => void; onCommit: (v: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const commit = useRef(onCommit);
  useEffect(() => { commit.current = onCommit; });
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    const onChange = () => commit.current(el.value);   // React's onChange is the browser's `input`
    el.addEventListener("change", onChange);
    return () => el.removeEventListener("change", onChange);
  }, []);
  return (
    <span className={cn("relative block shrink-0 rounded-full border border-border shadow-xs focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring", className)} style={{ background: value }}>
      <input ref={input} type="color" aria-label={label} value={value} onChange={e => onPreview(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
    </span>
  );
}

// Brand or accent: the picker, or the hex typed in (taken once it is whole)
function ColourField({ label, value, onPreview, onCommit }: { label: string; value: string; onPreview: (v: string) => void; onCommit: (v: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-2 text-sm font-medium">
      <ColourDot label={`${label} colour`} value={value} className="h-9 w-9" onPreview={onPreview} onCommit={onCommit} />
      <span className="min-w-14">{label}</span>
      <Input
        aria-label={`${label} colour code`}
        value={typed ?? value}
        maxLength={7}
        onChange={e => {
          const v = e.target.value.toLowerCase();
          if (!/^#?[0-9a-f]{0,6}$/.test(v)) return;
          setTyped(v);
          const whole = v.startsWith("#") ? v : `#${v}`;
          if (isHex(whole)) onCommit(whole);
        }}
        onBlur={() => setTyped(null)}
        className="w-28 font-mono text-sm"
      />
    </span>
  );
}

const Question = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div role="group" aria-label={label} className="flex items-center gap-3 @2xl:flex-col @2xl:items-stretch @2xl:gap-1.5">
    <span className="w-24 shrink-0 text-sm font-medium @2xl:w-auto">{label}</span>
    <div className="min-w-0 flex-1">{children}</div>
  </div>
);

// ─── The page ─────────────────────────────────────────────────────────────────

export interface ThemeSettingsData { mode: Theme; design: DesignTheme; glass: GlassStyles; colours: ColourPair; ownColours: ColourPair }

export function ThemeSettings({ initial, admin }: { initial: ThemeSettingsData; admin: boolean }) {
  const router = useRouter();
  const [theme, setThemeState] = useState(initial.design);
  const [pair, setPair] = useState(initial.colours);
  const [own, setOwn] = useState(initial.ownColours);
  const [picking, setPicking] = useState(false);
  const [tuning, setTuning] = useState(false);
  const glass = useGlassStyles(initial.glass);
  const pageDark = usePageDark(), mode = useShownTheme(initial.mode);
  const shown = useRef(initial.design), savedTheme = useRef(initial.design);
  const wanted = useRef(initial.colours), savedPair = useRef(initial.colours);
  const glows = useRef<ReturnType<typeof glowsOf> | null>(null);   // as they were before colours not saved yet
  const last = useRef<Promise<unknown>>(Promise.resolve());

  function showTheme(t: DesignTheme) { shown.current = t; setThemeState(t); }
  useThemeElsewhere(({ design }) => { if (design) { savedTheme.current = design; showTheme(design); } });

  function setTheme(t: DesignTheme) {
    if (t === shown.current) return;
    showTheme(t);
    paintDesignTheme(t, glass.styles);
    last.current = last.current.then(async () => {
      if (await sendTheme(URL, { design: t })) { savedTheme.current = t; return; }
      if (shown.current === t) { showTheme(savedTheme.current); glass.change(savedTheme.current, {}); }
    });
  }

  // Brand, accent and the glow behind the page go together
  function showColours(next: ColourPair, nextGlows = glowsFrom(next)) {
    wanted.current = next;
    setPair(next);
    for (const [name, value] of Object.entries(brandCssVars(next.primary, next.accent))) document.documentElement.style.setProperty(name, value);
    glass.change(shown.current, nextGlows);
  }
  function preview(next: ColourPair) {
    glows.current ??= glowsOf(glass.styles);
    showColours(next);
  }
  function setColours(next: ColourPair) {
    preview(next);
    if (!isReadyMade(next)) setOwn(next);
    last.current = last.current.then(async () => {
      const changed = !samePair(next, savedPair.current);
      const ok = !changed || !!await save("/api/configuration/webapp", { primaryColor: next.primary, accentColor: next.accent });
      if (ok) savedPair.current = next;
      if (wanted.current !== next) return;   // another choice has been made meanwhile
      if (!ok) showColours(savedPair.current, glows.current ?? undefined);
      glows.current = null;
      if (ok && changed) router.refresh();
    });
  }

  const style = glass.styles[theme];
  const change = (patch: Partial<GlassStyle>) => glass.change(theme, { [theme]: patch });
  // A style can be dark by itself (Spatial is, until another mode is chosen in it): Light and System end that
  function setMode(next: Theme) {
    if (style.dark && next !== "dark") change({ dark: false });
    saveTheme(next);
  }
  const backdrop = backdrops(theme), corner = corners(theme);
  const ready = isReadyMade(pair);
  const swatches = [{ name: "Yours", ...(ready ? own : pair) }, ...COLOUR_PAIRS];
  const link = "text-brand underline-offset-2 hover:underline";
  const suggested = suggestAccent(pair.primary);

  return (
    <div className="@container space-y-6 md:px-5 md:pt-4 md:pb-3">
      <div className="grid items-start gap-6 @4xl:grid-cols-2">
      <Group title="Mode" whose="for you">
        <div className="grid grid-cols-3 gap-3">
          {MODES.map(m => <Choice key={m.value} label={m.label} active={mode === m.value} onClick={() => setMode(m.value)}><ModePicture mode={m.value} /></Choice>)}
        </div>
      </Group>

      <Group title="Style" whose="for you">
        <div className="grid gap-3 @sm:grid-cols-3">
          {DESIGN_THEMES.map(t => (
            <Choice key={t.value} label={t.label} active={theme === t.value} onClick={() => setTheme(t.value)}>
              <Miniature theme={t.value} style={glass.styles[t.value]} dark={pageDark || glass.styles[t.value].dark} />
            </Choice>
          ))}
        </div>
      </Group>

      {admin && <Group title="Colours" whose="for everyone">
        <div className="grid grid-cols-5 gap-x-2 gap-y-3 pt-1 @2xl:grid-cols-9">
          {swatches.map((s, n) => {
            const active = n ? samePair(s, pair) : !ready;
            return (
              <button key={s.name} type="button" aria-pressed={active} onClick={() => { setPicking(false); setColours({ primary: s.primary, accent: s.accent }); }}
                className={cn("group flex flex-col items-center gap-2 text-xs outline-none", active ? "font-semibold" : "text-muted-foreground hover:text-foreground")}>
                <span className={cn("h-11 w-11 rounded-full outline-2 outline-offset-3 transition-[outline-color] group-focus-visible:outline-ring", active ? "outline-brand" : "outline-transparent")}
                  style={{ background: `linear-gradient(135deg, ${s.primary} 50%, ${s.accent} 50%)` }} />
                {s.name}
              </button>
            );
          })}
          <button type="button" aria-expanded={picking} onClick={() => setPicking(!picking)} className={cn("group flex flex-col items-center gap-2 text-xs outline-none", picking ? "font-semibold" : "text-muted-foreground hover:text-foreground")}>
            <span className="flex h-11 w-11 items-center justify-center rounded-full border border-dashed border-current outline-2 outline-offset-3 outline-transparent group-focus-visible:outline-ring"><Plus className={cn("h-5 w-5 transition-transform", picking && "rotate-45")} /></span>
            Your own
          </button>
        </div>
        {picking && (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 pt-1 text-sm">
            <ColourField label="Brand" value={pair.primary} onPreview={primary => preview({ ...pair, primary })} onCommit={primary => setColours({ ...wanted.current, primary })} />
            <ColourField label="Accent" value={pair.accent} onPreview={accent => preview({ ...pair, accent })} onCommit={accent => setColours({ ...wanted.current, accent })} />
            {pair.accent !== suggested && <button type="button" onClick={() => setColours({ ...pair, accent: suggested })} className={link}>Suggest a match</button>}
            {!samePair(pair, DEFAULT_PAIR) && <button type="button" onClick={() => setColours(DEFAULT_PAIR)} className={link}>Original colours</button>}
          </div>
        )}
      </Group>}

      <Group title="Look" whose="for you">
        <div className="grid gap-3 @2xl:grid-cols-3 @2xl:gap-5">
          <Question label="Background">
            <Segmented full value={nearest(backdrop, style)} onChange={v => change(backdrop[v])} options={[{ value: "calm", label: "Calm" }, { value: "normal", label: "Normal" }, { value: "vivid", label: "Vivid" }]} />
          </Question>
          <Question label="Movement">
            <Segmented full value={style.motion ? "moving" : "still"} onChange={v => change({ motion: v === "moving" })} options={[{ value: "still", label: "Still" }, { value: "moving", label: "Moving" }]} />
          </Question>
          <Question label="Corners">
            <Segmented full value={nearest(corner, style)} onChange={v => change(corner[v])} options={[{ value: "square", label: "Square" }, { value: "soft", label: "Soft" }, { value: "round", label: "Round" }]} />
          </Question>
        </div>
      </Group>
      </div>

      <div className="space-y-4 border-t pt-3">
        <div className="flex min-h-8 items-center justify-between gap-3">
          <button type="button" aria-expanded={tuning} onClick={() => setTuning(!tuning)} className="flex items-center gap-1 text-sm font-medium text-brand">
            <ChevronRight className={cn("h-4 w-4 transition-transform", tuning && "rotate-90")} />Fine-tune
          </button>
          {!isDefault(theme, style) && <Button variant="ghost" size="sm" className="-mr-3 text-muted-foreground" onClick={() => change(GLASS_DEFAULTS[theme])}>Back to the theme&apos;s own look</Button>}
        </div>
        {tuning && (
          <div className="grid gap-x-6 gap-y-3 @md:grid-cols-2 @2xl:grid-cols-3">
            {SLIDERS.map(s => (
              <label key={s.key} className="flex min-w-0 flex-col gap-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-medium">{s.label}</span>
                  <span className="text-xs tabular-nums text-muted-foreground">{style[s.key]}%</span>
                </span>
                <input type="range" min={0} max={100} step={1} value={style[s.key]} onChange={e => change({ [s.key]: Number(e.target.value) })}
                  className="h-6 w-full cursor-pointer accent-[var(--color-primary)]" />
                <span className="flex justify-between text-xs text-muted-foreground"><span>{s.low}</span><span>{s.high}</span></span>
              </label>
            ))}
            <div className="flex flex-col justify-center gap-2">
              {GLOWS.map(g => (
                <span key={g.key} className="flex items-center gap-2 text-sm">
                  <ColourDot label={g.label} value={style[g.key] || GLASS_PALETTES[theme][g.index]} className="h-7 w-7" onPreview={v => change({ [g.key]: v })} onCommit={v => change({ [g.key]: v })} />
                  {g.label}
                  {style[g.key] ? (
                    <button type="button" aria-label={`${g.label}: use the theme's colour`} onClick={() => change({ [g.key]: "" })} className="rounded-full p-1 text-muted-foreground hover:text-foreground"><X className="h-3.5 w-3.5" /></button>
                  ) : <span className="text-xs text-muted-foreground">Theme</span>}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
