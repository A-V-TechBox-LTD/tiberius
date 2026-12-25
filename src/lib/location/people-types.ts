// Shared by the server and the pages: who uses Tiberius from a phone, and where they are
import { z } from "zod";

const short = z.string().max(100);

// What a phone's browser tells about it. iPhones give no battery or network
export const phoneInput = z.object({
  model: short, system: short, app: short, screen: short, language: short, timezone: short,
  notifications: z.boolean(),
  battery: z.number().min(0).max(100).optional(), charging: z.boolean().optional(), network: short.optional(),
});
export type Phone = z.infer<typeof phoneInput>;

export const positionInput = z.object({
  latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), accuracy: z.number().min(0).max(1e7),   // accuracy and altitude in metres
  altitude: z.number().min(-1e5).max(1e6).nullable(), speed: z.number().min(0).max(1e4).nullable(),   // speed in metres a second
});
export type Position = z.infer<typeof positionInput>;

// Why a phone gives no location: its person said no, or Tiberius was opened without https
export const PROBLEMS = ["refused", "insecure"] as const;
export type LocationProblem = typeof PROBLEMS[number];

export const hereInput = z.object({ phone: phoneInput, position: positionInput.optional(), problem: z.enum(PROBLEMS).optional() });
export type Here = z.infer<typeof hereInput>;

// Times are ISO instants. phone null: only the phone's arrive and leave links were used
export interface Person {
  id: number; name: string; seen: string; phone: Phone | null;
  at: { zone: number; since: string }[];
  left: string | null;   // in no zone: since when; null: in one, or never known
  position: (Position & { at: string }) | null;
  problem: LocationProblem | null;
}
export type Movement = "arrives" | "leaves";
