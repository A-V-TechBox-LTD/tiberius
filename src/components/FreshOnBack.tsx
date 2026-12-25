"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Back and Forward (the browser's, and the pages' own Back) reopen a page as it was remembered: it is read again at
// once, so what was added, changed or removed meanwhile shows
export function FreshOnBack() {
  const router = useRouter();
  useEffect(() => {
    // After Next's own handler, which reopens the page
    const read = () => { setTimeout(() => router.refresh(), 0); };
    addEventListener("popstate", read);
    return () => removeEventListener("popstate", read);
  }, [router]);
  return null;
}
