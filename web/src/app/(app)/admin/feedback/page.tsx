"use client";

// 피드백 관리 (decision 14), Studio White: list on the left, the selected post on the right, hairline divider.
// Keys: J/K move, 1–4 set the status. Only for admins (the API checks too).

import { Image as ImageIcon, MessageCircle, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AttachArea, uploadAttached, useImageAttach } from "@/components/board/ImageAttach";
import { KIND, STATUS, STATUS_ORDER, when } from "@/components/board/meta";
import { BoardImages, KindChip, KindIcon, StatusChip, Timeline } from "@/components/board/parts";
import { useAuth } from "@/components/providers/AuthProvider";
import { Banner, Button, Chip, EmptyState, ErrorState, LoadingState, inputCls } from "@/components/ui";
import { adminListBoard, adminReplyBoard, adminSetBoardStatus, errorMessage } from "@/lib/api";
import { cx } from "@/lib/format";
import type { BoardPost, BoardStatus } from "@/lib/types";

type Tab = BoardStatus | "all";
const TABS: [Tab, string][] = [["all", "전체"], ...STATUS_ORDER.map((s) => [s, STATUS[s].label] as [Tab, string])];
const QUICK = ["확인했어요. 고쳐 볼게요!", "고쳤어요. 새로고침한 뒤 다시 확인해 주세요.", "재현이 안 돼요. 어떤 순서로 하셨는지 알려 주실래요?"];

export default function AdminFeedbackPage() {
  const { me } = useAuth();
  if (!me) return <LoadingState />;
  if (!me.is_admin) {
    return (
      <div className="px-[26px] py-[22px]">
        <EmptyState title="관리자 전용" description="피드백은 오른쪽 아래 '피드백' 버튼으로" />
      </div>
    );
  }
  return <Board />;
}

function Board() {
  const [posts, setPosts] = useState<BoardPost[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("new");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<number | null>(null);
  // A post whose status was just changed stays in the list (and selected) until the tab changes,
  // so the admin can still reply to it.
  const [pinned, setPinned] = useState<number | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setPosts((await adminListBoard()).posts);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load
    void load();
  }, [load]);

  const counts = useMemo(() => {
    const c: Record<Tab, number> = { all: posts?.length ?? 0, new: 0, doing: 0, done: 0, hold: 0 };
    posts?.forEach((p) => c[p.status]++);
    return c;
  }, [posts]);

  const visible = useMemo(() => {
    const needle = q.trim();
    return (posts ?? []).filter(
      (p) => (tab === "all" || p.status === tab || p.id === pinned) && (!needle || `${p.body} ${p.author ?? ""} ${p.page ?? ""} #${p.id}`.includes(needle)),
    );
  }, [posts, tab, q, pinned]);

  const current = visible.find((p) => p.id === sel) ?? visible[0] ?? null;

  const replace = (p: BoardPost) => setPosts((cur) => cur?.map((x) => (x.id === p.id ? p : x)) ?? null);

  const setStatus = useCallback(
    async (p: BoardPost, s: BoardStatus) => {
      if (p.status === s) return;
      try {
        const updated = await adminSetBoardStatus(p.id, s);
        setSel(p.id);
        setPinned(p.id);
        setPosts((cur) => cur?.map((x) => (x.id === p.id ? updated : x)) ?? null);
      } catch (e) {
        setError(errorMessage(e));
      }
    },
    [],
  );

  // J/K: next/previous · 1–4: status
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (/INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable || e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector("dialog[open]")) return;
      const i = current ? visible.findIndex((p) => p.id === current.id) : -1;
      if (e.key === "j" && visible[i + 1]) setSel(visible[i + 1].id);
      else if (e.key === "k" && visible[i - 1]) setSel(visible[i - 1].id);
      else if (current && /^[1-4]$/.test(e.key)) void setStatus(current, STATUS_ORDER[Number(e.key) - 1]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, current, setStatus]);

  if (error && !posts) return <ErrorState message={error} onRetry={load} />;
  if (!posts) return <LoadingState />;

  return (
    <div className="grid h-full grid-cols-[400px_minmax(0,1fr)] bg-surface">
      <section className="flex min-h-0 flex-col overflow-hidden border-r border-line">
        <div className="flex flex-col gap-3.5 border-b border-line px-6 pt-6">
          <div className="flex items-center justify-between">
            <h1 className="text-2xl font-bold">피드백 관리</h1>
            <Button variant="ghost" size="sm" onClick={load}>
              새로고침
            </Button>
          </div>
          <label className="relative block">
            <Search aria-hidden size={16} strokeWidth={1.75} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted" />
            <input
              className={cx(inputCls, "h-11 !pl-10")}
              aria-label="검색"
              placeholder="내용 · 남긴 사람 · 화면 · #번호"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          <div className="-mb-px flex overflow-x-auto" role="tablist">
            {TABS.map(([k, l]) => (
              <button
                key={k}
                role="tab"
                aria-selected={tab === k}
                onClick={() => {
                  setTab(k);
                  setPinned(null);
                }}
                className={cx(
                  "h-11 shrink-0 px-3 text-sm whitespace-nowrap first:pl-0",
                  tab === k ? "font-bold text-ink shadow-[inset_0_-2px_0_var(--ink)]" : "font-medium text-muted hover:text-ink",
                )}
              >
                {l}
                <span className="ml-1 text-[13px] tabular-nums opacity-70">{counts[k]}</span>
              </button>
            ))}
          </div>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {visible.map((p) => {
            const replies = p.comments.filter((c) => c.kind === "comment").length;
            return (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => setSel(p.id)}
                  aria-current={current?.id === p.id || undefined}
                  className={cx(
                    "grid w-full grid-cols-[8px_minmax(0,1fr)_auto] gap-3 border-b border-line px-6 py-3.5 text-left",
                    current?.id === p.id ? "bg-fill shadow-[inset_2px_0_0_var(--ink)]" : "hover:bg-fill-weak",
                  )}
                >
                  <span aria-hidden className={cx("mt-2 size-1.5 rounded-full", STATUS[p.status].dot)} />
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-semibold text-ink">{p.title}</span>
                    <span className="mt-0.5 flex items-center gap-1 truncate text-[13px] text-muted">
                      <KindIcon kind={p.kind} size={13} />
                      {KIND[p.kind].label} · {p.author} · {p.page ?? "—"}
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-1 text-xs text-muted tabular-nums">
                    <span>{when(p.created_at)}</span>
                    <span className="flex gap-2">
                      {p.images.length > 0 && (
                        <span className="inline-flex items-center gap-0.5" aria-label={`사진 ${p.images.length}장`}>
                          <ImageIcon aria-hidden size={13} strokeWidth={1.75} />
                          {p.images.length}
                        </span>
                      )}
                      {replies > 0 && (
                        <span className="inline-flex items-center gap-0.5" aria-label={`답변 ${replies}개`}>
                          <MessageCircle aria-hidden size={13} strokeWidth={1.75} />
                          {replies}
                        </span>
                      )}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
          {!visible.length && <p className="px-6 py-5 text-sm text-muted">{posts.length ? "해당 피드백 없음" : "피드백 없음"}</p>}
        </ul>
      </section>
      <section className="min-h-0 overflow-y-auto">
        <div className="max-w-[800px] px-10 pt-8 pb-28">
          {error && <Banner tone="danger">{error}</Banner>}
          {current ? (
            <Detail key={current.id} post={current} onStatus={(s) => setStatus(current, s)} onReplied={replace} />
          ) : (
            <p className="text-muted">선택된 피드백 없음</p>
          )}
        </div>
      </section>
    </div>
  );
}

function Detail({ post, onStatus, onReplied }: { post: BoardPost; onStatus: (s: BoardStatus) => void; onReplied: (p: BoardPost) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const attach = useImageAttach();

  const send = async () => {
    if (!text.trim() && !attach.items.length) return;
    setBusy(true);
    setError(null);
    try {
      onReplied(await adminReplyBoard(post.id, { body: text.trim(), image_paths: await uploadAttached(attach.items) }));
      setText("");
      attach.clear();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* The key hint sits on the chip row, so the title gets the pane's full width. */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <KindChip kind={post.kind} />
          <StatusChip status={post.status} />
          <span className="ml-0.5 text-[13px] text-muted tabular-nums">#{post.id}</span>
          <span className="ml-auto flex gap-2.5 text-xs text-muted">
            <span>
              <Kbd>J</Kbd>/<Kbd>K</Kbd> 이동
            </span>
            <span>
              <Kbd>1</Kbd>–<Kbd>4</Kbd> 상태
            </span>
          </span>
        </div>
        <h2 className="text-[26px] leading-[1.35] font-bold text-ink">{post.title}</h2>
      </div>
      <div className="grid max-w-[520px] grid-cols-4 border border-line" role="group" aria-label="상태 바꾸기">
        {STATUS_ORDER.map((s, i) => (
          <button
            key={s}
            type="button"
            aria-pressed={post.status === s}
            aria-keyshortcuts={String(i + 1)}
            onClick={() => onStatus(s)}
            className={cx(
              "h-11 text-sm font-semibold transition-colors not-first:border-l not-first:border-line",
              post.status === s ? "bg-accent text-accent-ink" : "text-muted hover:bg-fill hover:text-ink",
            )}
          >
            {STATUS[s].label}
          </button>
        ))}
      </div>
      <dl className="grid grid-cols-[76px_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
        <dt className="text-muted">남긴 사람</dt>
        <dd className="text-ink">
          {post.author} <span className="text-muted">· {new Date(post.created_at).toLocaleString("ko-KR")}</span>
        </dd>
        <dt className="text-muted">화면</dt>
        <dd className="text-ink">{post.page ?? "—"}</dd>
        <dt className="text-muted">기기</dt>
        <dd className="text-ink">{post.device ?? "—"}</dd>
      </dl>
      <p className="rounded-[2px] bg-fill px-5 py-4 text-[15px] leading-[1.7] whitespace-pre-wrap text-ink">{post.body}</p>
      <BoardImages images={post.images} size={180} />
      <Timeline comments={post.comments} authorName={post.author ?? "사용자"} />
      <div className="flex flex-col gap-2.5 rounded-[2px] border border-line p-4" onPaste={attach.onPaste}>
        <textarea
          aria-label="답변"
          className={cx(inputCls, "min-h-[88px] resize-y")}
          value={text}
          maxLength={2000}
          onChange={(e) => setText(e.target.value)}
          placeholder="답변 입력"
        />
        <div className="flex flex-wrap gap-1.5">
          {QUICK.map((t) => (
            <Chip key={t} onClick={() => setText(t)} title={t}>
              {t.split(".")[0]}
            </Chip>
          ))}
        </div>
        <AttachArea state={attach} />
        {error && <Banner tone="danger">{error}</Banner>}
        <div className="flex justify-end">
          <Button onClick={send} loading={busy} disabled={!text.trim() && !attach.items.length}>
            답변 보내기
          </Button>
        </div>
      </div>
    </div>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded-[2px] border border-line bg-fill px-[5px] py-px font-mono text-[11px] text-ink">{children}</kbd>;
}
