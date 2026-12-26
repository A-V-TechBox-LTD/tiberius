"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { HomeDrawing } from "@/lib/floorplan/draw-home";
import type { Home } from "@/lib/floorplan/home";
import { sendPicture } from "@/lib/floorplan/pictures";
import type { Floorplan, Placed } from "@/lib/floorplan/types";

const STILL_MS = 400;       // an icon stands still this long before its light is drawn
const IDLE_MS = 60_000;     // the drawing leaves the graphics card after this

// Draws a home in 3D on this page and keeps the pictures: draw for the home itself; the light of every lamp on it is drawn by
// itself, one after the other, while the floorplan is being worked on (active, and from then on until the page is left)
export function useHomeDrawing({ url, plan, active, setPlan, isLamp }: { url: string; plan: Floorplan; active: boolean; setPlan: (f: (p: Floorplan) => Floorplan) => void; isLamp: (i: Placed) => boolean }) {
  const [busy, setBusy] = useState<"home" | "light" | null>(null);
  const [mine, setMine] = useState(active);
  if (active && !mine) setMine(true);
  const kept = useRef<{ key: string; drawing: HomeDrawing } | null>(null), idle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef(0), left = useRef(false);
  const lights = useRef(new Map<string, number>());   // drawn before: for Undo

  const close = useCallback(() => { clearTimeout(idle.current); kept.current?.drawing.close(); kept.current = null; }, []);
  useEffect(() => { left.current = false; return () => { left.current = true; close(); }; }, [close]);
  const drawingOf = useCallback(async (home: Home) => {
    clearTimeout(idle.current);
    const key = JSON.stringify(home);
    if (kept.current?.key !== key) {
      const { drawHome } = await import("@/lib/floorplan/draw-home");
      close();
      kept.current = { key, drawing: drawHome(home) };
    }
    return kept.current.drawing;
  }, [close]);

  // null: another one was asked for meanwhile
  const draw = useCallback(async (home: Home) => {
    const turn = ++latest.current;
    setBusy("home");
    try {
      const { blob, ratio } = await (await drawingOf(home)).picture();
      if (turn !== latest.current) return null;
      const imageId = await sendPicture(url, blob);
      return turn === latest.current ? { imageId, ratio } : null;
    } catch (err) {
      if (turn !== latest.current || left.current) return null;
      throw err;
    } finally { if (turn === latest.current) { setBusy(null); idle.current = setTimeout(close, IDLE_MS); } }
  }, [url, drawingOf, close]);

  const { home } = plan, [failed, setFailed] = useState(false);
  const next = mine && home && !failed && busy !== "home" ? plan.items.find(i => i.light === undefined && !i.drawn && isLamp(i)) : undefined;
  const { id, x, y } = next ?? {};
  useEffect(() => {
    if (!home || id === undefined || x === undefined || y === undefined) return;
    let over = false;
    const key = `${JSON.stringify(home)} ${x} ${y}`, put = (drawn: number) => setPlan(p => ({ ...p, items: p.items.map(i => i.id === id && i.x === x && i.y === y ? { ...i, drawn } : i) }));
    const t = setTimeout(async () => {
      try {
        const known = lights.current.get(key);
        if (known) { put(known); return; }
        setBusy(b => b ?? "light");
        const { blob } = await (await drawingOf(home)).lamp({ x, y });
        if (over) return;
        const drawn = await sendPicture(url, blob, "light");
        lights.current.set(key, drawn);
        if (!over) put(drawn);
      } catch (err) {
        if (!over && !left.current) { setFailed(true); toast.error((err as Error).message); }
      } finally { setBusy(b => b === "light" ? null : b); idle.current = setTimeout(close, IDLE_MS); }
    }, STILL_MS);
    return () => { over = true; clearTimeout(t); };
  }, [home, id, x, y, url, setPlan, drawingOf, close]);

  return { busy, draw };
}
