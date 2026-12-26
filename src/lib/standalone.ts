import { inApp } from "@/lib/iphone-app";

// Opened from the Home Screen as a web app, or in the iPhone app
export const standalone = () => inApp() || matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
