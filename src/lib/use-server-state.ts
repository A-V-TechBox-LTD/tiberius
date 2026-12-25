"use client";

import { useState } from "react";

// State that starts from what the server read, and starts again from it whenever the server reads the page again
// (after a change, or on Back): plain useState would keep the first reading for as long as the page is open
export function useServerState<T>(initial: T) {
  const [state, setState] = useState(initial);
  const [read, setRead] = useState(initial);
  if (read !== initial) { setRead(initial); setState(initial); }
  return [state, setState] as const;
}
