// The forecast's WMO weather codes in words (their icons: components/dashboards/weather-icons.tsx)
const CODES = [
  [[0], "Clear"], [[1], "Mainly clear"], [[2], "Partly cloudy"], [[3], "Overcast"], [[45, 48], "Fog"], [[51, 53, 55, 56, 57], "Drizzle"],
  [[61, 63, 65, 66, 67, 80, 81, 82], "Rain"], [[71, 73, 75, 77, 85, 86], "Snow"], [[95, 96, 99], "Thunderstorm"],
] as const;
export type WeatherText = (typeof CODES)[number][1];
export const weatherText = (code: number): WeatherText => CODES.find(([codes]) => (codes as readonly number[]).includes(code))?.[1] ?? "Overcast";
