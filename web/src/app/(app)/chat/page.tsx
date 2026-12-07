"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiErrorBanner } from "@/components/ApiErrorBanner";
import { OutfitCompare } from "@/components/chat/OutfitCompare";
import { StepsCard } from "@/components/chat/StepsCard";
import { useAuth } from "@/components/providers/AuthProvider";
import { Banner, Button, ButtonLink, Chip, ErrorState, LoadingState, PageHeader, inputCls } from "@/components/ui";
import { ApiError, errorMessage, getChat, getChatLatest, listChats, streamChat } from "@/lib/api";
import { cx } from "@/lib/format";
import type {
  ChatSummary, AskEvent, ChatEvent, ChatMessage, Notice, OutfitCard, OutfitsEvent, Step } from "@/lib/types";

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

/** "오늘 14:05" / "어제 09:12" / "12/3 18:40": the time tells apart chats with the same title. */
function shortWhen(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return `${diff === 0 ? "오늘" : diff === 1 ? "어제" : `${d.getMonth() + 1}/${d.getDate()}`} ${hm}`;
}

let localId = 0;
const newId = () => `local-${++localId}`;

export default function ChatPage() {
  const { me, refreshMe } = useAuth();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [current, setCurrent] = useState<OutfitsEvent | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [input, setInput] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async (id?: string) => {
    setLoading(true);
    setLoadError(null);
    try {
      const r = id ? await getChat(id) : await getChatLatest();
      setConversationId(r.conversation?.id ?? null);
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

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages]);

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
    setMessages((list) => [
      ...list,
      { id: newId(), role: "user", content: message, steps: [] },
      { id: assistantId, role: "assistant", content: "", steps: [], pending: true },
    ]);
    setInput("");
    setStreaming(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    const onEvent = (e: ChatEvent) => {
      switch (e.event) {
        case "meta":
          setConversationId(e.data.conversation_id);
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
    setMessages([]);
    setCurrent(null);
    setNotices([]);
  };

  // Past chats (feedback #15): '새 대화' used to make the old one look gone.
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<ChatSummary[] | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const toggleHistory = async () => {
    const next = !historyOpen;
    setHistoryOpen(next);
    if (!next) return;
    setHistoryError(null);
    try {
      setHistory((await listChats()).conversations);
    } catch (e) {
      setHistoryError(errorMessage(e));
    }
  };
  // Close the list on Escape or a click outside it.
  const historyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!historyOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!historyRef.current?.contains(e.target as Node)) setHistoryOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setHistoryOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [historyOpen]);
  const openChat = (id: string) => {
    setHistoryOpen(false);
    if (id === conversationId) return;
    abortRef.current?.abort();
    setNotices([]);
    void load(id);
  };

  const updateOutfit = (o: OutfitCard) => patchOutfit(o.id, (x) => ({ ...x, is_favorite: o.is_favorite }));

  const lowCloset = (me?.closet_count ?? 0) < 3;
  // `current` is the freshest copy of the latest result (favourites included); show it where that result was made,
  // or after the conversation when no loaded message carries it.
  const resultFor = (r: OutfitsEvent) => (current && r.version === current.version ? current : r);
  const currentShown = Boolean(current && messages.some((m) => m.outfits && m.outfits.version === current.version));
  const col = "mx-auto w-full max-w-[980px] px-10";

  return (
    <div className="flex h-full min-h-[560px] flex-col">
      <div className="mx-auto w-full max-w-[1360px] px-10 pt-8 pb-4">
        <PageHeader
          title="스타일리스트"
          right={
            <div ref={historyRef} className="relative flex items-center gap-2">
              <Button
                variant="subtle"
                size="sm"
                onClick={() => void toggleHistory()}
                disabled={streaming}
                aria-expanded={historyOpen}
                aria-controls="chat-history"
              >
                이전 대화
              </Button>
              <Button variant="ghost" size="sm" onClick={newConversation} disabled={streaming} title="지금 대화는 '이전 대화'에 남아요">
                새 대화
              </Button>
              {historyOpen && (
                <div
                  id="chat-history"
                  role="dialog"
                  aria-label="이전 대화"
                  className="absolute top-full right-0 z-20 mt-2 flex max-h-[60vh] w-[320px] flex-col overflow-y-auto rounded-[2px] border border-line bg-surface py-1.5 shadow-[0_12px_32px_rgba(0,0,0,.08)]"
                >
                  <p className="px-4 pt-1.5 pb-2 text-xs font-semibold text-muted">이전 대화</p>
                  {historyError ? (
                    <p className="px-4 pb-3 text-[13px] text-danger">{historyError}</p>
                  ) : !history ? (
                    <p className="px-4 pb-3 text-[13px] text-muted">불러오는 중</p>
                  ) : history.length === 0 ? (
                    <p className="px-4 pb-3 text-[13px] text-muted">지난 대화 없음</p>
                  ) : (
                    <ul className="flex flex-col">
                      {history.map((c) => {
                        const on = c.id === conversationId;
                        return (
                          <li key={c.id} className="border-t border-line first:border-t-0">
                            <button
                              type="button"
                              onClick={() => openChat(c.id)}
                              aria-current={on || undefined}
                              className={cx(
                                "flex min-h-11 w-full items-baseline justify-between gap-3 px-4 py-2.5 text-left text-sm hover:bg-fill",
                                on && "bg-fill font-bold",
                              )}
                            >
                              <span className="clamp-2 min-w-0">{c.title || "대화"}</span>
                              <span className="shrink-0 text-xs font-medium text-muted">{shortWhen(c.updated_at)}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </div>
          }
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto" aria-live="polite">
        <div className={cx(col, "flex min-h-full flex-col gap-4 py-4")}>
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
                    className="max-w-[78%] self-end rounded-[2px] bg-bubble px-4 py-3 leading-[1.55] whitespace-pre-wrap text-bubble-ink"
                  >
                    {m.content}
                  </p>
                ) : (
                  <div key={m.id} className="flex flex-col gap-4">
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
          <div ref={bottomRef} />
        </div>
      </div>

      <form
        className={cx(col, "shrink-0")}
        onSubmit={(e) => {
          e.preventDefault();
          void send(input);
        }}
      >
        <div className="flex items-end gap-2 border-t border-line pt-4 pb-6">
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
    </div>
  );
}

function SendIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}
