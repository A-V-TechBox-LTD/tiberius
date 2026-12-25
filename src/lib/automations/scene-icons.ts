// A scene's icon (stored by key): its card, its editor and the pickers in flows
import { Clapperboard, Coffee, DoorOpen, Lamp, Moon, PartyPopper, Plane, Sparkles, Sun, Sunrise, Sunset, Tv } from "lucide-react";

export const SCENE_ICONS: Record<string, React.ElementType> = {
  sparkles: Sparkles, sunrise: Sunrise, sun: Sun, sunset: Sunset, moon: Moon, movie: Clapperboard, tv: Tv, coffee: Coffee,
  lamp: Lamp, party: PartyPopper, away: Plane, leave: DoorOpen,
};
export const sceneIcon = (key: string) => SCENE_ICONS[key] ?? Sparkles;
