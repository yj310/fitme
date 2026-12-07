"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { deleteChat, errorMessage, listChats, patchChat } from "@/lib/api";
import type { ChatList, ChatSummary } from "@/lib/types";

const PAGE = 30;

/** Pinned first, then newest first (the order the API returns). */
function sortChats(list: ChatSummary[]): ChatSummary[] {
  return [...list].sort((a, b) =>
    a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : a.updated_at < b.updated_at ? 1 : a.updated_at > b.updated_at ? -1 : 0,
  );
}

/** A fresh first page over what is loaded: keep older pages already loaded, drop what the first page replaced. */
function mergeFirstPage(old: ChatSummary[], oldCursor: string | null, page: ChatList) {
  if (!page.next_before) return { items: page.conversations, cursor: null };
  const cutoff = page.next_before;
  const fresh = new Set(page.conversations.map((c) => c.id));
  const older = old.filter((c) => !fresh.has(c.id) && !c.pinned && c.updated_at < cutoff);
  return { items: [...page.conversations, ...older], cursor: older.length ? oldCursor : page.next_before };
}

export interface ChatHistory {
  items: ChatSummary[];
  /** Typed search text (the request waits 250ms after the last key). */
  query: string;
  setQuery: (q: string) => void;
  saved: boolean;
  setSaved: (v: boolean) => void;
  counts: { total: number; saved: number } | null;
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  loadMore: () => Promise<void>;
  /** Re-read the first page and merge it in (after a reply, a save…). */
  refresh: () => void;
  /** Show a chat the server just created before the next refresh. */
  addLocal: (c: ChatSummary) => void;
  rename: (id: string, title: string) => Promise<ChatSummary>;
  setPinned: (id: string, pinned: boolean) => Promise<ChatSummary>;
  remove: (id: string) => Promise<void>;
}

/** The chat list of the left panel: search, '저장 있음' filter, cursor paging, rename/pin/delete. */
export function useChatHistory(): ChatHistory {
  const [query, setQueryRaw] = useState("");
  const [q, setQ] = useState("");
  const [saved, setSavedRaw] = useState(false);
  const [items, setItems] = useState<ChatSummary[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [counts, setCounts] = useState<{ total: number; saved: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const shownKey = useRef<string | null>(null);
  const itemsRef = useRef(items);
  const cursorRef = useRef(cursor);
  useEffect(() => {
    itemsRef.current = items;
    cursorRef.current = cursor;
  }, [items, cursor]);

  // Debounce the search box; the list shows its spinner as soon as the request is due.
  useEffect(() => {
    const next = query.trim();
    if (next === q) return;
    const t = setTimeout(() => {
      setLoading(true);
      setQ(next);
    }, 250);
    return () => clearTimeout(t);
  }, [query, q]);

  const fetchFirst = useCallback(() => {
    const id = ++seq.current;
    const key = `${q}|${saved}`;
    // State is set in the promise callbacks only (this also runs from an effect).
    listChats({ q: q || undefined, saved, limit: PAGE }).then(
      (page) => {
        if (id !== seq.current) return;
        if (page.total !== undefined) setCounts({ total: page.total, saved: page.saved_total ?? 0 });
        // Same filter as on screen: merge (keeps pages loaded by scrolling). New filter: replace.
        const merged =
          shownKey.current === key
            ? mergeFirstPage(itemsRef.current, cursorRef.current, page)
            : { items: page.conversations, cursor: page.next_before };
        shownKey.current = key;
        setItems(merged.items);
        setCursor(merged.cursor);
        setError(null);
        setLoading(false);
      },
      (e: unknown) => {
        if (id !== seq.current) return;
        setError(errorMessage(e));
        setLoading(false);
      },
    );
  }, [q, saved]);

  // Load on mount and when the search or filter changes. The page stays mounted (hidden) under
  // cacheComponents and effects re-run on return: that re-reads the first page, merged.
  useEffect(() => {
    fetchFirst();
  }, [fetchFirst]);

  const loadMore = useCallback(async () => {
    if (!cursor || loadingMore) return;
    const id = seq.current;
    setLoadingMore(true);
    try {
      const page = await listChats({ q: q || undefined, saved, before: cursor, limit: PAGE });
      if (id !== seq.current) return;
      setItems((list) => {
        const have = new Set(list.map((c) => c.id));
        return [...list, ...page.conversations.filter((c) => !have.has(c.id))];
      });
      setCursor(page.next_before);
      setError(null);
    } catch (e) {
      if (id === seq.current) setError(errorMessage(e));
    } finally {
      setLoadingMore(false);
    }
  }, [cursor, loadingMore, q, saved]);

  const upsert = (c: ChatSummary) => setItems((list) => sortChats([c, ...list.filter((x) => x.id !== c.id)]));

  return {
    items,
    query,
    setQuery: setQueryRaw,
    saved,
    setSaved: (v: boolean) => {
      if (v === saved) return;
      setLoading(true);
      setSavedRaw(v);
    },
    counts,
    hasMore: Boolean(cursor),
    loading,
    loadingMore,
    error,
    loadMore,
    refresh: fetchFirst,
    addLocal: (c) => {
      if (q || saved || itemsRef.current.some((x) => x.id === c.id)) return;
      upsert(c);
      setCounts((n) => (n ? { ...n, total: n.total + 1 } : n));
    },
    rename: async (id, title) => {
      const c = await patchChat(id, { title });
      upsert(c);
      return c;
    },
    setPinned: async (id, pinned) => {
      const c = await patchChat(id, { pinned });
      upsert(c);
      return c;
    },
    remove: async (id) => {
      await deleteChat(id);
      const gone = itemsRef.current.find((c) => c.id === id);
      setItems((list) => list.filter((c) => c.id !== id));
      setCounts((n) => (n ? { total: Math.max(0, n.total - 1), saved: Math.max(0, n.saved - (gone?.has_saved ? 1 : 0)) } : n));
    },
  };
}
