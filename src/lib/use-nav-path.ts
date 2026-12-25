"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";

// Where a menu says you are: the page just pressed, before the server has answered, else the open page.
// A press that opens a new tab or window doesn't count, and one is forgotten as soon as a page opens
export function useNavPath() {
  const path = usePathname();
  const [on, setOn] = useState(path);
  const [pressed, setPressed] = useState<string | null>(null);
  if (on !== path) { setOn(path); setPressed(null); }
  const press = (href: string) => (e: React.MouseEvent) => {
    if (!e.defaultPrevented && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) setPressed(href);
  };
  return { path: pressed ?? path, press };
}
