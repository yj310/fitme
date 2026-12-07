"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button, Chip, Spinner, buttonCls, inputCls } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { cx } from "@/lib/format";
import type { ChatSummary } from "@/lib/types";
import { ChatMenu } from "./ChatMenu";
import { PanelIcon, PlusIcon, SearchIcon } from "./icons";
import type { ChatHistory } from "./useChatHistory";

/* ───────── panel open / collapsed, kept in localStorage ───────── */

const PANEL_KEY = "fitme.chat.panel";
const panelListeners = new Set<() => void>();
function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(PANEL_KEY) === "collapsed";
  } catch {
    return false;
  }
}
export function writeCollapsed(v: boolean) {
  try {
    window.localStorage.setItem(PANEL_KEY, v ? "collapsed" : "open");
  } catch {
    // Private mode: the choice just lasts for this visit.
  }
  panelListeners.forEach((l) => l());
}
function subscribePanel(l: () => void) {
  panelListeners.add(l);
  window.addEventListener("storage", l);
  return () => {
    panelListeners.delete(l);
    window.removeEventListener("storage", l);
  };
}
export function usePanelCollapsed(): boolean {
  return useSyncExternalStore(subscribePanel, readCollapsed, () => false);
}

/* ───────── a minute clock for '오늘 / 어제 / 지난 7일' ───────── */

let nowMs = 0;
const clockListeners = new Set<() => void>();
let clockTimer: ReturnType<typeof setInterval> | null = null;
function subscribeClock(l: () => void) {
  clockListeners.add(l);
  if (!clockTimer) {
    clockTimer = setInterval(() => {
      nowMs = Date.now();
      clockListeners.forEach((f) => f());
    }, 60_000);
  }
  return () => {
    clockListeners.delete(l);
    if (!clockListeners.size && clockTimer) {
      clearInterval(clockTimer);
      clockTimer = null;
    }
  };
}
function readClock() {
  if (!nowMs) nowMs = Date.now();
  return nowMs;
}
function useNow(): number {
  return useSyncExternalStore(subscribeClock, readClock, () => 0);
}

const dayStart = (t: number) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};
const daysAgo = (iso: string, now: number) => Math.round((dayStart(now) - dayStart(new Date(iso).getTime())) / 86_400_000);
const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/** 고정 / 오늘 / 어제 / 지난 7일 / 11월 (another year: 2025년 11월). */
function groupOf(c: ChatSummary, now: number): string {
  if (c.pinned) return "고정";
  const n = daysAgo(c.updated_at, now);
  if (n <= 0) return "오늘";
  if (n === 1) return "어제";
  if (n < 7) return "지난 7일";
  const d = new Date(c.updated_at);
  return d.getFullYear() === new Date(now).getFullYear() ? `${d.getMonth() + 1}월` : `${d.getFullYear()}년 ${d.getMonth() + 1}월`;
}

/** Right-hand time: 15:12 for today and yesterday, 12월 3일 before that. */
function whenOf(c: ChatSummary, now: number): string {
  const d = new Date(c.updated_at);
  return daysAgo(c.updated_at, now) <= 1 ? hm(d) : `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

/** "{상황} · 코디 N · 저장 ♥", only the parts the chat has. */
export function chatMeta(c: Pick<ChatSummary, "occasion" | "outfit_count" | "has_saved">): string {
  return [c.occasion, c.outfit_count ? `코디 ${c.outfit_count}` : null, c.has_saved ? "저장 ♥" : null].filter(Boolean).join(" · ");
}

export const chatTitle = (c: Pick<ChatSummary, "title"> | null | undefined) => c?.title?.trim() || "새 대화";

/* ───────── inline rename field ───────── */

export function RenameField({
  initial,
  onSave,
  onCancel,
  className,
}: {
  initial: string;
  onSave: (title: string) => void;
  onCancel: () => void;
  className?: string;
}) {
  const [value, setValue] = useState(initial);
  const done = useRef(false);
  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    const t = value.trim();
    if (save && t && t !== initial) onSave(t);
    else onCancel();
  };
  return (
    <input
      autoFocus
      aria-label="대화 이름"
      maxLength={60}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          finish(true);
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          finish(false);
        }
      }}
      onBlur={() => finish(true)}
      className={cx(inputCls, "!min-h-9 h-9 py-1.5 text-sm focus:border-ink", className)}
    />
  );
}

/* ───────── one row ───────── */

function ChatRow({
  chat,
  active,
  now,
  disabled,
  editing,
  onOpen,
  onStartRename,
  onRename,
  onCancelRename,
  onPin,
  onDelete,
}: {
  chat: ChatSummary;
  active: boolean;
  now: number;
  disabled: boolean;
  editing: boolean;
  onOpen: () => void;
  onStartRename: () => void;
  onRename: (title: string) => void;
  onCancelRename: () => void;
  onPin: () => void;
  onDelete: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const title = chatTitle(chat);
  const meta = chatMeta(chat);
  return (
    <li
      className={cx(
        "group relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1 rounded-[2px]",
        active ? "bg-fill before:absolute before:top-2 before:bottom-2 before:left-0 before:w-0.5 before:bg-ink" : "hover:bg-fill",
      )}
    >
      {editing ? (
        <div className="px-2 py-2">
          <RenameField initial={chat.title ?? ""} onSave={onRename} onCancel={onCancelRename} />
        </div>
      ) : (
        <button
          type="button"
          onClick={onOpen}
          disabled={disabled && !active}
          aria-current={active || undefined}
          className="flex min-w-0 flex-col items-start px-2 py-2.5 text-left disabled:cursor-not-allowed"
        >
          <span className="clamp-2 text-sm leading-[1.4] font-semibold">{title}</span>
          {meta && <span className="mt-0.5 text-xs text-muted">{meta}</span>}
        </button>
      )}
      {!editing && (
        <div className="flex items-center pr-1">
          {/* The time gives way to ⋯ on hover, keyboard focus, an open menu, and on the open chat. */}
          <span
            className={cx(
              "text-xs font-semibold whitespace-nowrap text-muted group-focus-within:hidden group-hover:hidden",
              (menuOpen || active) && "hidden",
            )}
          >
            {whenOf(chat, now)}
          </span>
          <div className={cx("group-focus-within:block group-hover:block", menuOpen || active ? "block" : "hidden")}>
            <ChatMenu
              label={`'${title}' 메뉴`}
              pinned={chat.pinned}
              onRename={onStartRename}
              onPin={onPin}
              onDelete={onDelete}
              onOpenChange={setMenuOpen}
              triggerClassName="grid size-9 place-items-center rounded-[2px] text-muted hover:bg-surface hover:text-ink aria-expanded:bg-surface aria-expanded:text-ink"
            />
          </div>
        </div>
      )}
    </li>
  );
}

/* ───────── panel ───────── */

/** 안 1 · 왼쪽 기록 패널: 새 대화 + 접기, 검색, 전체/저장 있음, 날짜별 목록, ⋯ 메뉴, 이어 불러오기. */
export function ChatHistoryPanel({
  history,
  activeId,
  busy,
  onOpen,
  onNew,
  onDeleteAsk,
  onRenamed,
}: {
  history: ChatHistory;
  activeId: string | null;
  /** A reply is streaming: switching chats waits. */
  busy: boolean;
  onOpen: (id: string) => void;
  onNew: () => void;
  onDeleteAsk: (c: ChatSummary) => void;
  onRenamed: (c: ChatSummary) => void;
}) {
  const collapsed = usePanelCollapsed();
  const now = useNow();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const { items, hasMore, loadMore, loadingMore } = history;

  // Infinite scroll: load the next page when the end of the list comes near.
  useEffect(() => {
    const root = listRef.current;
    const end = sentinelRef.current;
    if (!root || !end || !hasMore || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void loadMore();
      },
      { root, rootMargin: "160px 0px" },
    );
    io.observe(end);
    return () => io.disconnect();
  }, [hasMore, loadMore, collapsed]);

  const run = async (fn: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await fn();
    } catch (e) {
      setActionError(errorMessage(e));
    }
  };

  if (collapsed) {
    return (
      <aside aria-label="대화 기록" className="flex w-[76px] shrink-0 flex-col items-center gap-2 border-r border-line bg-surface py-5">
        <Button variant="ghost" className="!w-11 !px-0" aria-label="패널 펼치기" title="패널 펼치기" onClick={() => writeCollapsed(false)}>
          <PanelIcon />
        </Button>
        <Button className="!w-11 !px-0" aria-label="새 대화" title="새 대화" onClick={onNew} disabled={busy}>
          <PlusIcon />
        </Button>
      </aside>
    );
  }

  // Group headers in list order (pinned first, then by day / month).
  const rows: { group: string; chat: ChatSummary }[] = items.map((chat) => ({ group: groupOf(chat, now), chat }));
  const groups: { name: string; chats: ChatSummary[] }[] = [];
  for (const r of rows) {
    const last = groups[groups.length - 1];
    if (last && last.name === r.group) last.chats.push(r.chat);
    else groups.push({ name: r.group, chats: [r.chat] });
  }
  const filtered = Boolean(history.query.trim()) || history.saved;

  return (
    <aside aria-label="대화 기록" className="flex w-[300px] shrink-0 flex-col gap-3 border-r border-line bg-surface px-4 pt-5 pb-4">
      <div className="flex gap-2">
        <Button className="flex-1" onClick={onNew} disabled={busy}>
          <PlusIcon />새 대화
        </Button>
        <Button variant="ghost" className="!w-11 !px-0" aria-label="패널 접기" title="패널 접기" onClick={() => writeCollapsed(true)}>
          <PanelIcon />
        </Button>
      </div>

      <div className="relative">
        <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted">
          <SearchIcon />
        </span>
        <input
          type="search"
          aria-label="대화 검색"
          placeholder="대화 검색"
          maxLength={60}
          value={history.query}
          onChange={(e) => history.setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && history.query) {
              e.preventDefault();
              history.setQuery("");
            }
          }}
          className={cx(inputCls, "pl-10 focus:border-ink")}
        />
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="목록 보기">
        <Chip on={!history.saved} onClick={() => history.setSaved(false)}>
          전체{history.counts && <small className="text-xs font-semibold opacity-60">{history.counts.total}</small>}
        </Chip>
        <Chip on={history.saved} onClick={() => history.setSaved(true)}>
          저장 있음{history.counts && <small className="text-xs font-semibold opacity-60">{history.counts.saved}</small>}
        </Chip>
      </div>

      {(history.error || actionError) && (
        <div role="alert" className="flex items-center justify-between gap-2 rounded-[2px] bg-danger-soft px-3 py-2 text-[13px] text-danger">
          <span className="min-w-0">{actionError ?? history.error}</span>
          <button
            type="button"
            className={cx(buttonCls("ghost", "sm"), "!h-8 !px-2.5 text-[13px]")}
            onClick={() => {
              setActionError(null);
              history.refresh();
            }}
          >
            다시 시도
          </button>
        </div>
      )}

      <div ref={listRef} className="fm-scroll -mx-2 min-h-0 flex-1 overflow-y-auto px-2" aria-busy={history.loading || undefined}>
        {history.loading && !items.length ? (
          <div role="status" className="flex items-center justify-center gap-2 py-8 text-sm text-muted">
            <Spinner size={16} />
            불러오는 중
          </div>
        ) : !items.length ? (
          <p className="py-8 text-center text-sm text-muted">{filtered ? "검색 결과 없음" : "대화 기록 없음"}</p>
        ) : (
          groups.map((g) => (
            <section key={g.name} aria-label={g.name}>
              <h3 className="px-2 pt-2.5 pb-1 text-xs font-bold tracking-normal text-muted">{g.name}</h3>
              <ul className="flex flex-col">
                {g.chats.map((c) => (
                  <ChatRow
                    key={c.id}
                    chat={c}
                    now={now}
                    active={c.id === activeId}
                    disabled={busy}
                    editing={editingId === c.id}
                    onOpen={() => onOpen(c.id)}
                    onStartRename={() => setEditingId(c.id)}
                    onCancelRename={() => setEditingId(null)}
                    onRename={(title) => {
                      setEditingId(null);
                      void run(async () => onRenamed(await history.rename(c.id, title)));
                    }}
                    onPin={() => void run(() => history.setPinned(c.id, !c.pinned))}
                    onDelete={() => onDeleteAsk(c)}
                  />
                ))}
              </ul>
            </section>
          ))
        )}
        <div ref={sentinelRef} aria-hidden className="h-px" />
      </div>

      {hasMore && (
        <button
          type="button"
          onClick={() => void loadMore()}
          disabled={loadingMore}
          aria-busy={loadingMore || undefined}
          className={cx(buttonCls("ghost", "sm"), "w-full")}
        >
          {loadingMore && <Spinner size={14} />}
          이전 기록 더 보기
        </button>
      )}
    </aside>
  );
}
