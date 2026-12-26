"use client";

import { useSyncExternalStore } from "react";

const QUERY = "(max-width: 47.999rem)";
const listen = (on: () => void) => { const m = matchMedia(QUERY); m.addEventListener("change", on); return () => m.removeEventListener("change", on); };

// Narrower than md: what opens beside something on a computer is a sheet
export const useNarrow = () => useSyncExternalStore(listen, () => matchMedia(QUERY).matches, () => false);
