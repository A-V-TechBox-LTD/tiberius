"use client";

import { useEffect, useState } from "react";
import { CloudOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

// What a form starts from, read once from the API. Until it is there the form isn't shown: an empty one could be saved
// over what is stored. `failed` shows LoadFailed with retry
export function useLoad<T>(url: string): { data: T | null; failed: boolean; retry: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    fetch(url).then(r => r.ok ? r.json() : Promise.reject(new Error(String(r.status)))).then(d => { if (live) setData(d); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [url, tries]);
  return { data, failed, retry: () => { setFailed(false); setTries(n => n + 1); } };
}

export function LoadFailed({ what, retry }: { what: string; retry: () => void }) {
  return <EmptyState icon={CloudOff} title={`Couldn't read ${what}`} action={<Button size="sm" variant="outline" onClick={retry}>Try Again</Button>} />;
}
