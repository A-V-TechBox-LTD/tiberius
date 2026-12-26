import { Camera, Cctv, CloudSun, Plug, Radio, ScanEye, Zap, Bot, Music, Volume2, Sparkles, MessageCircle, Network, Share2, Wifi, AudioLines, Cpu } from "lucide-react";
import type { ProviderKey } from "./types";

// One icon per platform: its tile in lists, the add form and the device sheet
export const PROVIDER_ICONS: Record<ProviderKey, React.ElementType> = { shelly: Zap, tuya: Plug, reolink: Cctv, frigate: ScanEye, rtsp: Camera, roborock: Bot, broadlink: Radio, spotify: Music, homepod: Volume2, weather: CloudSun, matter: Share2, esphome: Cpu, mqtt: Network, unifi: Wifi, anthropic: Sparkles, openai: MessageCircle, elevenlabs: AudioLines };
