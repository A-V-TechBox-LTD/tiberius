// A forecast's weather code as words and an icon, by day or by night (the weather card, Home, the Weather page)
import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSnow, CloudSun, Moon, Sun } from "lucide-react";
import { weatherText, type WeatherText } from "@/lib/integrations/weather-codes";

const ICONS: Record<WeatherText, [day: React.ElementType, night: React.ElementType]> = {
  Clear: [Sun, Moon], "Mainly clear": [CloudSun, CloudMoon], "Partly cloudy": [CloudSun, CloudMoon], Overcast: [Cloud, Cloud], Fog: [CloudFog, CloudFog],
  Drizzle: [CloudDrizzle, CloudDrizzle], Rain: [CloudRain, CloudRain], Snow: [CloudSnow, CloudSnow], Thunderstorm: [CloudLightning, CloudLightning],
};
export const wmo = (code: number, day = true) => { const label = weatherText(code); return { label, Icon: ICONS[label][day ? 0 : 1] }; };

export function WeatherIcon({ code, day = true, className }: { code: number; day?: boolean; className?: string }) {
  const { Icon } = wmo(code, day);
  return <Icon className={className} />;
}
