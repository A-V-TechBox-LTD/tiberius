import { ArrowDown, ArrowUp, Pause, Play, Square, type LucideProps } from "lucide-react";
import type { Device, DeviceControl } from "@/lib/integrations/types";

const filled = (Icon: React.ElementType) => function Filled(p: LucideProps) { return <Icon {...p} fill="currentColor" />; };
const Dock = (p: LucideProps) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={p.className}>
    <path d="M3 11.5 12 4l9 7.5" /><path d="M5.5 10v10h13V10" /><path d="M12 12v5m0 0-2-2m2 2 2-2" />
  </svg>
);

const BLIND: Record<string, React.ElementType> = { open: ArrowUp, stop: filled(Square), close: ArrowDown };
const VACUUM: Record<string, React.ElementType> = { start: filled(Play), pause: filled(Pause), stop: filled(Square), dock: Dock };

// How a button is drawn on a card: an icon where it has one, and one word where its name has more
export function pressLook(kind: Device["kind"] | undefined, c: DeviceControl): { Icon?: React.ElementType; word: string } {
  if (kind === "vacuum" && VACUUM[c.key]) return { Icon: VACUUM[c.key], word: c.key === "dock" ? "Dock" : c.label };
  return { Icon: BLIND[c.label.toLowerCase()], word: c.label };
}
