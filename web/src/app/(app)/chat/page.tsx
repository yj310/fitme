"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiErrorBanner } from "@/components/ApiErrorBanner";
import { ChatHistoryPanel, chatTitle } from "@/components/chat/ChatHistoryPanel";
import { ChatTitleBar } from "@/components/chat/ChatTitleBar";
import { SendIcon, UpIcon } from "@/components/chat/icons";
import { OutfitCompare } from "@/components/chat/OutfitCompare";
import { StepsCard } from "@/components/chat/StepsCard";
import { useChatHistory } from "@/components/chat/useChatHistory";
import { useAuth } from "@/components/providers/AuthProvider";
import { Banner, Button, ButtonLink, Chip, ErrorState, LoadingState, Modal, inputCls } from "@/components/ui";
import { ApiError, errorMessage, getChat, getChatLatest, streamChat } from "@/lib/api";
import { cx } from "@/lib/format";
import type { AskEvent, ChatEvent, ChatMessage, ChatSummary, Notice, OutfitCard, OutfitsEvent, Step } from "@/lib/types";

interface UiMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  steps: Step[];
  run?: { steps: number; ms: number };
  ask?: AskEvent;
  answered?: boolean;
  outfits?: OutfitsEvent;
  error?: { code: string; message: string };
  pending?: boolean;
}

const EXAMPLES = [
  "내일 소개팅인데 미니멀하고 너무 꾸민 느낌은 싫어",
  "이번 주 금요일 출근룩 단정하게 짜줘",
  "주말에 친구 모임, 편하고 따뜻하게",
];

function fromServer(m: ChatMessage): UiMessage {
  return {
    id: m.id,
    role: m.role,
    content: m.content,
    steps: m.payload?.steps ?? [],
    run: m.payload?.run,
    ask: m.payload?.ask,
    answered: m.payload?.answered,
    outfits: m.payload?.outfits,
  };
}

let localId = 0;
const newId = () => `local-${++localId}`;

/** How close to the bottom (px) still counts as "reading the latest": new text keeps it in view. */
const STICK_PX = 120;

export default function ChatPage() {
  const { me, refreshMe } = useAuth();
  const history = useChatHistory();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversation, setConversation] = useState<ChatSummary | null>(null);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [current, setCurrent] = useState<OutfitsEvent | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [input, setInput] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const refreshHistory = history.refresh;

  const load = useCallback(async (id?: string) => {
    setLoading(true);
    setLoadError(null);
    try {
      const r = id ? await getChat(id) : await getChatLatest();
      stickRef.current = true;
      setConversationId(r.conversation?.id ?? null);
      setConversation(r.conversation);
      setMessages(r.messages.map(fromServer));
      setCurrent(r.current);
    } catch (e) {
      setLoadError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  // Load once per mount. With Cache Components the page stays mounted (hidden) while you visit other
  // screens and effects re-run on return, so don't reload over the conversation or abort a running stream.
  const loadedRef = useRef(false);
  useEffect(() => {
    if (loadedRef.current) return;
    loadedRef.current = true;
    void load();
  }, [load]);

  /* ───── message scroller: top fade, '↑ 이전 메시지', stay at the bottom while reading the latest ───── */
  const [above, setAbove] = useState<{ scrolled: boolean; count: number }>({ scrolled: false, count: 0 });
  const measureRaf = useRef(0);
  const measure = useCallback(() => {
    cancelAnimationFrame(measureRaf.current);
    measureRaf.current = requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (!el) return;
      const top = el.scrollTop;
      stickRef.current = el.scrollHeight - top - el.clientHeight < STICK_PX;
      let count = 0;
      el.querySelectorAll<HTMLElement>("[data-msg]").forEach((m) => {
        if (m.offsetTop + m.offsetHeight <= top + 8) count += 1;
      });
      const scrolled = top > 8;
      setAbove((a) => (a.scrolled === scrolled && a.count === count ? a : { scrolled, count }));
    });
  }, []);
  useEffect(() => () => cancelAnimationFrame(measureRaf.current), []);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
    measure();
  }, [messages, current, loading, measure]);

  const scrollUp = () => {
    const el = scrollRef.current;
    if (el) el.scrollBy({ top: -Math.round(el.clientHeight * 0.8), behavior: "smooth" });
  };

  const patchAssistant = (id: string, fn: (m: UiMessage) => UiMessage) =>
    setMessages((list) => list.map((m) => (m.id === id ? fn(m) : m)));

  // An outfit can show in the latest result and in the message that produced it: patch both.
  const patchOutfit = (outfitId: string, fn: (o: OutfitCard) => OutfitCard) => {
    const inResult = (r: OutfitsEvent) =>
      r.outfits.some((x) => x.id === outfitId) ? { ...r, outfits: r.outfits.map((x) => (x.id === outfitId ? fn(x) : x)) } : r;
    setCurrent((c) => (c ? inResult(c) : c));
    setMessages((list) =>
      list.map((m) => {
        if (!m.outfits) return m;
        const outfits = inResult(m.outfits);
        return outfits === m.outfits ? m : { ...m, outfits };
      }),
    );
  };

  const send = async (text: string, answer?: { ask_id: string; value: string }) => {
    const message = text.trim();
    if (!message || streaming) return;
    const assistantId = newId();
    stickRef.current = true;
    setMessages((list) => [
      ...list,
      { id: newId(), role: "user", content: message, steps: [] },
      { id: assistantId, role: "assistant", content: "", steps: [], pending: true },
    ]);
    setInput("");
    setStreaming(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const isNew = !conversationId;

    const onEvent = (e: ChatEvent) => {
      switch (e.event) {
        case "meta":
          setConversationId(e.data.conversation_id);
          if (isNew) {
            // The server names a new chat after the first message until the agent titles it.
            const placeholder: ChatSummary = {
              id: e.data.conversation_id,
              title: message.slice(0, 30),
              updated_at: new Date().toISOString(),
              pinned: false,
              occasion: null,
              outfit_count: 0,
              has_saved: false,
            };
            setConversation(placeholder);
            history.addLocal(placeholder);
          }
          break;
        case "step":
          patchAssistant(assistantId, (m) => {
            const steps = [...m.steps];
            const last = steps.length - 1;
            if (last >= 0 && steps[last].tool === e.data.tool && steps[last].status === "running") steps[last] = e.data;
            else steps.push(e.data);
            return { ...m, steps };
          });
          break;
        case "notice":
          setNotices((n) => [...n, e.data]);
          break;
        case "message":
          patchAssistant(assistantId, (m) => ({ ...m, content: m.content + e.data.delta }));
          break;
        case "outfits":
          setCurrent(e.data);
          patchAssistant(assistantId, (m) => ({ ...m, outfits: e.data }));
          break;
        case "ask":
          patchAssistant(assistantId, (m) => ({ ...m, ask: e.data }));
          break;
        case "favorite": {
          const { outfit_id, is_favorite } = e.data;
          patchOutfit(outfit_id, (x) => ({ ...x, is_favorite }));
          break;
        }
        case "done":
          setConversationId(e.data.conversation_id);
          patchAssistant(assistantId, (m) => ({ ...m, run: { steps: e.data.steps, ms: e.data.ms }, pending: false }));
          break;
        case "error":
          patchAssistant(assistantId, (m) => ({ ...m, error: e.data, pending: false }));
          break;
      }
    };

    try {
      await streamChat({ conversation_id: conversationId, message, answer }, onEvent, ctrl.signal);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "ERROR";
      patchAssistant(assistantId, (m) => ({ ...m, error: { code, message: errorMessage(e) } }));
    } finally {
      patchAssistant(assistantId, (m) => ({ ...m, pending: false }));
      setStreaming(false);
      abortRef.current = null;
      refreshHistory(); // new title, outfit count, order
      void refreshMe(); // "앞으로 기억" may have changed the profile
    }
  };

  const answerAsk = (msgId: string, ask: AskEvent, opt: { label: string; value: string }) => {
    setMessages((list) => list.map((m) => (m.id === msgId ? { ...m, answered: true } : m)));
    if (ask.kind === "remember") void send(opt.label, { ask_id: ask.ask_id, value: opt.value });
    else void send(opt.label);
  };

  const newConversation = () => {
    abortRef.current?.abort();
    setConversationId(null);
    setConversation(null);
    setMessages([]);
    setCurrent(null);
    setNotices([]);
    setLoadError(null);
  };

  const openChat = (id: string) => {
    if (id === conversationId || streaming) return;
    abortRef.current?.abort();
    setNotices([]);
    void load(id);
  };

  // The bar shows the list's copy when it has one (renamed, pinned, new title after a reply).
  const active: ChatSummary | null = conversationId
    ? (history.items.find((c) => c.id === conversationId) ?? (conversation?.id === conversationId ? conversation : null))
    : null;

  // Delete with a confirm step; deleting the open chat starts a new one.
  const [deleteTarget, setDeleteTarget] = useState<ChatSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const askDelete = (c: ChatSummary) => {
    setDeleteError(null);
    setDeleteTarget(c);
  };
  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await history.remove(deleteTarget.id);
      if (deleteTarget.id === conversationId) newConversation();
      setDeleteTarget(null);
    } catch (e) {
      setDeleteError(errorMessage(e));
    } finally {
      setDeleting(false);
    }
  };

  const updateOutfit = (o: OutfitCard) => {
    patchOutfit(o.id, (x) => ({ ...x, is_favorite: o.is_favorite }));
    refreshHistory(); // '저장 ♥' and the '저장 있음' count
  };

  const lowCloset = (me?.closet_count ?? 0) < 3;
  // `current` is the freshest copy of the latest result (favourites included); show it where that result was made,
  // or after the conversation when no loaded message carries it.
  const resultFor = (r: OutfitsEvent) => (current && r.version === current.version ? current : r);
  const currentShown = Boolean(current && messages.some((m) => m.outfits && m.outfits.version === current.version));

  return (
    <div className="flex h-full min-h-[560px] overflow-hidden">
      <ChatHistoryPanel
        history={history}
        activeId={conversationId}
        busy={streaming}
        onOpen={openChat}
        onNew={newConversation}
        onDeleteAsk={askDelete}
        onRenamed={(c) => {
          if (c.id === conversationId) setConversation(c);
        }}
      />

      <section aria-label="대화" className="flex min-w-0 flex-1 flex-col">
        <ChatTitleBar
          chat={active}
          onRename={async (title) => {
            if (!active) return;
            setConversation(await history.rename(active.id, title));
          }}
          onPin={async (pinned) => {
            if (!active) return;
            setConversation(await history.setPinned(active.id, pinned));
          }}
          onDeleteAsk={() => active && askDelete(active)}
        />

        <div className="relative min-h-0 flex-1">
          {above.scrolled && (
            <>
              <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-10 h-14 bg-linear-to-b from-surface to-transparent" />
              <button
                type="button"
                onClick={scrollUp}
                className="absolute top-3 left-1/2 z-20 inline-flex h-9 -translate-x-1/2 items-center gap-1.5 rounded-[2px] border border-line-strong bg-surface px-4 text-[13px] font-semibold whitespace-nowrap shadow-[0_4px_14px_rgba(0,0,0,.08)] hover:bg-fill"
              >
                <UpIcon size={16} />
                이전 메시지{above.count > 0 && <span className="text-muted">{above.count}</span>}
              </button>
            </>
          )}
          <div ref={scrollRef} onScroll={measure} className="fm-scroll absolute inset-0 overflow-y-auto" aria-live="polite">
            <div className="mx-auto flex min-h-full w-full max-w-[900px] flex-col gap-4 px-8 pt-6 pb-5">
              {notices.map((n, i) => (
                <Banner key={i} tone="warn" onClose={() => setNotices((list) => list.filter((_, j) => j !== i))}>
                  {n.message}
                </Banner>
              ))}
              {lowCloset && (
                <Banner tone="accent">
                  옷 3벌 이상부터 코디가 정확해져요.{" "}
                  <ButtonLink href="/closet" variant="subtle" size="sm" className="!h-auto !px-1 !py-0 underline">
                    옷 등록
                  </ButtonLink>
                </Banner>
              )}
              {loading ? (
                <LoadingState />
              ) : loadError ? (
                <ErrorState message={loadError} onRetry={() => void load(conversationId ?? undefined)} />
              ) : messages.length === 0 && !current ? (
                <div className="m-auto flex max-w-[520px] flex-col items-center gap-3 py-10 text-center">
                  <h2 className="text-lg font-bold">코디 요청</h2>
                  <p className="text-sm text-muted">날짜 · 상황 · 원하는 느낌 → 날씨 확인 후 내 옷장에서 3개</p>
                  <div className="mt-2 flex flex-col items-center gap-2" role="group" aria-label="예시 요청">
                    {EXAMPLES.map((ex) => (
                      <Chip key={ex} onClick={() => void send(ex)} disabled={streaming}>
                        {ex}
                      </Chip>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  {messages.map((m) =>
                    m.role === "user" ? (
                      <p
                        key={m.id}
                        data-msg
                        className="max-w-[78%] self-end rounded-[2px] bg-bubble px-4 py-3 leading-[1.55] whitespace-pre-wrap text-bubble-ink"
                      >
                        {m.content}
                      </p>
                    ) : (
                      <div key={m.id} data-msg className="flex flex-col gap-4">
                        <StepsCard steps={m.steps} run={m.run} running={Boolean(m.pending)} />
                        {m.content && (
                          <p className="max-w-[78%] self-start rounded-[2px] bg-fill px-4 py-3 leading-[1.55] whitespace-pre-wrap">
                            {m.content}
                          </p>
                        )}
                        {m.error && <ApiErrorBanner code={m.error.code} message={m.error.message} />}
                        {m.outfits && <OutfitCompare result={resultFor(m.outfits)} onChange={updateOutfit} />}
                        {m.ask && (
                          <div className="flex flex-col gap-2 self-start">
                            {m.ask.question && m.ask.question !== m.content && <p className="text-[13px] text-muted">{m.ask.question}</p>}
                            <div className="flex flex-wrap gap-2" role="group" aria-label="답변 선택">
                              {m.ask.options.map((o) => (
                                <Chip
                                  key={o.value}
                                  onClick={m.answered || streaming ? undefined : () => answerAsk(m.id, m.ask!, o)}
                                  className={cx(m.answered && "opacity-50")}
                                >
                                  {o.label}
                                </Chip>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ),
                  )}
                  {current && !currentShown && <OutfitCompare result={current} onChange={updateOutfit} />}
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right padding keeps 보내기 clear of the floating 피드백 button (bottom-right, 28px in). */}
        <form
          className="shrink-0 border-t border-line py-4 pr-40 pl-8"
          onSubmit={(e) => {
            e.preventDefault();
            void send(input);
          }}
        >
          <div className="mx-auto flex w-full max-w-[836px] items-end gap-2">
            <textarea
              aria-label="메시지"
              rows={1}
              value={input}
              placeholder={messages.length ? "예: 바지 빼고 다시 짜줘" : "예: 내일 출근룩 단정하게"}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send(input);
                }
              }}
              className={cx(inputCls, "field-sizing-content max-h-32 flex-1 resize-none focus:border-ink")}
            />
            {/* 사진·링크 첨부 버튼은 P1에서 숨김 (spec 6.3 ②) */}
            <Button type="submit" disabled={!input.trim() || streaming} loading={streaming}>
              {!streaming && <SendIcon />}
              보내기
            </Button>
          </div>
        </form>
      </section>

      <Modal open={Boolean(deleteTarget)} title="대화 삭제" onClose={() => !deleting && setDeleteTarget(null)} width={420}>
        {deleteTarget && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <b className="text-[15px] leading-snug">{chatTitle(deleteTarget)}</b>
              <span className="text-[13px] text-muted">메시지 삭제 · 저장한 코디는 그대로</span>
            </div>
            {deleteError && <p className="text-[13px] text-danger">{deleteError}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setDeleteTarget(null)} disabled={deleting}>
                취소
              </Button>
              <Button variant="danger" onClick={() => void confirmDelete()} loading={deleting}>
                삭제
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
