// Shared by the server and the pages: a scene is a list of device controls set together
import { z } from "zod";
import type { Device } from "@/lib/integrations/types";

export const sceneAction = z.object({
  integrationId: z.number().int().positive(),
  deviceId: z.string().min(1).max(100),
  deviceName: z.string().max(255),
  key: z.string().min(1).max(50),
  label: z.string().max(255),
  value: z.union([z.boolean(), z.string().min(1).max(100), z.number().finite()]).optional(),   // none: a button
  valueLabel: z.string().max(100).optional(),
});
export const MAX_ACTIONS = 200;
export const sceneActions = z.array(sceneAction).max(MAX_ACTIONS);
export type SceneAction = z.infer<typeof sceneAction>;
export interface Scene { id: number; number: number; name: string; icon: string; actions: SceneAction[] }

// The controls a scene can set: everything but restarts and firmware updates
export const settable = (d: Device) => d.controls.filter(c => !/^sys:|firmware|update|restart|reboot/i.test(c.key));
