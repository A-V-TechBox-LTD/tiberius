// Shared by the server and the pages: a room and the devices in it
import { z } from "zod";
import { Armchair, Baby, Bath, BedDouble, Briefcase, Car, CookingPot, DoorOpen, Dumbbell, Flower2, House, Sofa, Trees, UtensilsCrossed, WashingMachine, Warehouse } from "lucide-react";

export interface Area { id: number; number: number; name: string; icon: string; devices: string[] }   // devices: "integrationId:deviceId"

export const AREA_ICONS: Record<string, React.ElementType> = {
  house: House, living: Sofa, bedroom: BedDouble, kitchen: CookingPot, dining: UtensilsCrossed, bathroom: Bath, office: Briefcase,
  kids: Baby, hall: DoorOpen, lounge: Armchair, laundry: WashingMachine, garage: Car, gym: Dumbbell, garden: Flower2, outside: Trees, storage: Warehouse,
};
export const areaIcon = (key: string) => AREA_ICONS[key] ?? House;
export const deviceKey = (integrationId: number, deviceId: string) => `${integrationId}:${deviceId}`;

export const areaInput = z.object({ name: z.string().trim().min(1).max(100), icon: z.string().refine(k => k in AREA_ICONS, "Pick an icon") });
