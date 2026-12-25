import { z } from "zod";
import { sceneActions } from "./scene-types";
import { SCENE_ICONS } from "./scene-icons";

// What the scene editor saves
export const sceneInput = z.object({
  name: z.string().trim().min(1).max(100),
  icon: z.string().refine(k => k in SCENE_ICONS, "Unknown icon"),
  actions: sceneActions,
});
