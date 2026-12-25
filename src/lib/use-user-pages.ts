"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

export interface PagedUser { id: number; number: number; email: string; username: string | null; displayName: string | null; source: string; groupIds: number[]; disabled: boolean }
export interface UserPage { users: PagedUser[]; total: number }

// The users a page (200) at a time, A to Z: Load More adds the next page, and the search asks the server so it
// covers every account, not only the loaded ones. `initial` is the first page, read by the server.
export type UserPages = ReturnType<typeof useUserPages>;
export function useUserPages(initial: UserPage) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(initial);
  const [all, setAll] = useState(initial.total); // whatever the search
  const [loadingMore, setLoadingMore] = useState(false);
  const [version, setVersion] = useState(0);
  // The server read the page again (after a change, or on Back): start from that; a search is asked again
  const [read, setRead] = useState(initial);
  if (read !== initial) {
    setRead(initial);
    setAll(initial.total);
    if (query.trim()) setVersion(v => v + 1);
    else setPage(initial);
  }
  const latest = useRef(0);
  const skipFirst = useRef(true);

  const get = useCallback(async (q: string, offset: number): Promise<UserPage | null> => {
    const r = await fetch(`/api/configuration/users?${new URLSearchParams({ q, offset: String(offset) })}`).catch(() => null);
    if (!r?.ok) { toast.error("Couldn't load users"); return null; }
    return r.json();
  }, []);

  // A new search (after a short pause in typing) or a reload starts again from the first page
  useEffect(() => {
    if (skipFirst.current) { skipFirst.current = false; return; }
    const id = ++latest.current;
    const q = query.trim();
    const timer = setTimeout(async () => {
      const d = await get(q, 0);
      if (id !== latest.current) return;
      if (!d) return;
      setPage(d);
      if (!q) setAll(d.total);
    }, q ? 250 : 0);
    return () => clearTimeout(timer);
  }, [query, version, get]);

  async function loadMore() {
    const id = latest.current;
    setLoadingMore(true);
    const d = await get(query.trim(), page.users.length);
    setLoadingMore(false);
    if (!d || id !== latest.current) return;
    setPage(p => {
      const have = new Set(p.users.map(u => u.id));
      return { users: [...p.users, ...d.users.filter(u => !have.has(u.id))], total: d.total };
    });
  }

  return {
    query, setQuery, searching: query.trim() !== "",
    users: page.users, total: page.total, all, loadingMore, loadMore,
    hasMore: page.users.length < page.total,
    reload: () => setVersion(v => v + 1),
    update: (id: number, change: Partial<PagedUser>) => setPage(p => ({ ...p, users: p.users.map(u => u.id === id ? { ...u, ...change } : u) })),
  };
}
