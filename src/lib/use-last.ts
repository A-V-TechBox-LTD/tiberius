"use client";

import { useState } from "react";

// The value, or the last one there was: a dialog that closes when its item is gone keeps showing it while it fades out
export function useLast<T>(value: T | null): T | null {
  const [last, setLast] = useState(value);
  if (value !== null && value !== last) setLast(value);
  return value ?? last;
}
