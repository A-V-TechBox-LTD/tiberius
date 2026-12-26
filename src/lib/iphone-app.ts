"use client";

// Tiberius inside its own iPhone app (ios/): a web view that adds TiberiusApp/<number> to the browser's name. The number
// goes up when the app understands more. What the pages can ask of it: its settings, and a small tap in the hand
import { useSyncExternalStore } from "react";

type Bridge = Window & { webkit?: { messageHandlers?: { tiberius?: { postMessage(message: { type: "settings" | "touch" }): void } } } };

export const inApp = () => navigator.userAgent.includes("TiberiusApp/");
export const tellApp = (type: "settings" | "touch") => (window as Bridge).webkit?.messageHandlers?.tiberius?.postMessage({ type });

// For rendering: false on the server
const noSubscribe = () => () => {};
export const useInApp = () => useSyncExternalStore(noSubscribe, inApp, () => false);
