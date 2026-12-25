"use client";

// The "Test Connection" action row of a phone settings page: a spinner while it runs, then a toast
import { useState } from "react";
import { ListSection, ListRow } from "@/components/ui/inset-list";
import { Spinner } from "@/components/ui/spinner";
import { testConnection } from "@/lib/test-connection";

export function TestConnectionRow({ url, success, children }: { url: string; success: string; children?: React.ReactNode }) {
  const [testing, setTesting] = useState(false);
  async function test() {
    setTesting(true);
    await testConnection(url, success);
    setTesting(false);
  }
  return (
    <ListSection>
      <ListRow label="Test Connection" tone="action" onClick={testing ? undefined : test}>
        {testing && <Spinner className="h-4 w-4 text-muted-foreground" />}
      </ListRow>
      {children}
    </ListSection>
  );
}
