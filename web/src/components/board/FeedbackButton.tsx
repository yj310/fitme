"use client";

// 피드백 버튼 (Studio White, button A): a round black button at the bottom-right of every signed-in screen.
// It opens a 420px popup above itself: ① 종류 선택 → ② a form per kind → ③ 전송 완료, and ④ 내가 보낸 피드백.
// The API has kind · body · page · device · images. Design fields with no API field (사용 상황, 필요도,
// 답변 받기) are folded into the body as short "이름: 값" lines under the first line, which stays the title.
// Everything here is marked data-feedback-ui so the screen capture leaves it out.

import { Check, ChevronLeft, ChevronRight, MessageSquareText, Monitor, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { addBoardComment, createBoardPost, errorMessage, getMyBoard, markBoardSeen } from "@/lib/api";
import { cx } from "@/lib/format";
import type { BoardKind, BoardPost } from "@/lib/types";
import { Banner, Button, Chip, LoadingState, Select, inputCls } from "../ui";
import { AttachArea, MAX_IMAGES, uploadAttached, useImageAttach, type Attached } from "./ImageAttach";
import { KIND, KIND_ORDER, PAGE_CHOICES, dayLabel, deviceLabel, deviceParts, pageLabel, when } from "./meta";
import { AnswerBlock, BoardImages, KindIcon, StatusChip, Timeline } from "./parts";

type Step = "type" | BoardKind | "done" | "mine";
type Shot = { state: "idle" | "busy" | "fail" } | { state: "ok"; blob: Blob; url: string };
interface Sent {
  kind: BoardKind;
  page: string;
  title: string;
  capture: boolean;
  photos: number;
  reply: boolean;
}

const NEEDS = ["낮음", "보통", "높음"] as const;

/** Picture of what is on screen now, without the feedback UI. null when the browser can't. */
async function captureScreen(): Promise<Blob | null> {
  try {
    const { toCanvas } = await import("html-to-image");
    const canvas = await toCanvas(document.body, {
      pixelRatio: 1,
      skipFonts: true,
      cacheBust: false,
      backgroundColor: getComputedStyle(document.body).backgroundColor || "#ffffff",
      filter: (node) => !(node instanceof HTMLElement && node.dataset.feedbackUi !== undefined),
    });
    // Pages that scroll the window are captured whole: keep the part that was on screen.
    const h = Math.min(canvas.height, window.innerHeight);
    const top = Math.min(window.scrollY, canvas.height - h);
    const out = document.createElement("canvas");
    out.width = canvas.width;
    out.height = h;
    out.getContext("2d")?.drawImage(canvas, 0, top, canvas.width, h, 0, 0, canvas.width, h);
    return await new Promise((resolve) => out.toBlob(resolve, "image/png"));
  } catch {
    return null;
  }
}

const firstLine = (s: string) => s.trim().split("\n")[0] ?? "";

export function FeedbackButton({ where }: { where?: string }) {
  const pathname = usePathname();
  const page = where ?? pageLabel(pathname);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("type");
  const [sent, setSent] = useState<Sent | null>(null);
  const [stats, setStats] = useState<{ count: number; unread: number } | null>(null);
  const [shot, setShot] = useState<Shot>({ state: "idle" });
  const shotRef = useRef(shot);
  const gen = useRef(0);
  const fab = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    shotRef.current = shot;
  }, [shot]);
  useEffect(
    () => () => {
      const s = shotRef.current;
      if (s.state === "ok") URL.revokeObjectURL(s.url);
    },
    [],
  );

  const refreshStats = useCallback(() => {
    getMyBoard()
      .then((r) => setStats({ count: r.posts.length, unread: r.unread }))
      .catch(() => {});
  }, []);

  useEffect(() => {
    refreshStats();
  }, [refreshStats]);

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    setStep("type");
    setSent(null);
    gen.current++;
    const s = shotRef.current;
    if (s.state === "ok") URL.revokeObjectURL(s.url);
    setShot({ state: "idle" });
    if (refocus) fab.current?.focus();
  }, []);

  // Escape closes (unless a photo dialog is open on top); clicking outside closes too.
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) close(true);
    };
    const down = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest("[data-feedback-ui]") && !t.closest("dialog")) close(false);
    };
    window.addEventListener("keydown", key);
    window.addEventListener("mousedown", down);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("mousedown", down);
    };
  }, [open, close]);

  // Move focus into the popup on open and on every step.
  useEffect(() => {
    if (!open) return;
    const root = panel.current;
    (root?.querySelector<HTMLElement>("[data-autofocus]") ?? root?.querySelector<HTMLElement>("h2"))?.focus();
  }, [open, step]);

  const pick = (k: BoardKind) => {
    if (k === "bug" && shotRef.current.state === "idle") {
      const g = gen.current;
      setShot({ state: "busy" });
      void captureScreen().then((blob) => {
        if (g !== gen.current) return;
        setShot(blob ? { state: "ok", blob, url: URL.createObjectURL(blob) } : { state: "fail" });
      });
    }
    setStep(k);
  };

  const onMineLoaded = useCallback((count: number) => setStats({ count, unread: 0 }), []);

  const onSent = (s: Sent) => {
    setSent(s);
    setStep("done");
    refreshStats();
  };

  const unread = stats?.unread ?? 0;
  const shell = { titleId, onClose: () => close(true) };

  return (
    <>
      <button
        ref={fab}
        type="button"
        data-feedback-ui
        onClick={() => {
          if (open) return close(false);
          setOpen(true);
          refreshStats();
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={unread > 0 ? `피드백, 새 답변 ${unread}` : "피드백"}
        className="fixed right-4 bottom-4 z-40 flex h-12 items-center gap-2 rounded-full bg-accent px-5 text-[15px] font-bold text-accent-ink shadow-[0_10px_30px_rgba(0,0,0,.25)] transition-opacity hover:opacity-90 sm:right-7 sm:bottom-7"
      >
        <MessageSquareText aria-hidden size={18} strokeWidth={1.75} />
        피드백
        {unread > 0 && (
          <span aria-hidden className="absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-st-new px-1 text-[11px] text-white tabular-nums">
            {unread}
          </span>
        )}
      </button>
      {open && (
        <div
          ref={panel}
          data-feedback-ui
          role="dialog"
          aria-labelledby={titleId}
          className="fixed right-4 bottom-20 z-40 flex max-h-[min(680px,calc(100vh-104px))] w-[420px] max-w-[calc(100vw-32px)] flex-col rounded-[2px] border border-line bg-surface text-ink shadow-[0_24px_70px_rgba(0,0,0,.2)] sm:right-7 sm:bottom-[92px] sm:max-h-[min(680px,calc(100vh-116px))]"
        >
          {step === "type" && <TypeStep {...shell} stats={stats} onPick={pick} onMine={() => setStep("mine")} />}
          {step === "bug" && <BugForm {...shell} page={page} shot={shot} onBack={() => setStep("type")} onSent={onSent} />}
          {step === "idea" && <IdeaForm {...shell} page={page} onBack={() => setStep("type")} onSent={onSent} />}
          {step === "etc" && <EtcForm {...shell} page={page} onBack={() => setStep("type")} onSent={onSent} />}
          {step === "done" && sent && <DoneStep {...shell} sent={sent} onMine={() => setStep("mine")} />}
          {step === "mine" && (
            <MineStep
              {...shell}
              onBack={() => setStep("type")}
              onNew={() => setStep("type")}
              onLoaded={onMineLoaded}
            />
          )}
        </div>
      )}
    </>
  );
}

// ── layout ──

interface ShellProps {
  titleId: string;
  onClose: () => void;
}

function Shell({
  titleId,
  title,
  onBack,
  progress,
  sub,
  onClose,
  footer,
  onPaste,
  bodyCls,
  children,
}: ShellProps & {
  title: string;
  onBack?: () => void;
  progress?: boolean;
  sub?: string;
  footer?: React.ReactNode;
  onPaste?: React.ClipboardEventHandler;
  bodyCls?: string;
  children: React.ReactNode;
}) {
  return (
    <>
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-4">
        <div className="flex min-w-0 items-center gap-2.5">
          {onBack && (
            <button type="button" aria-label="뒤로" onClick={onBack} className="-ml-2 grid size-8 shrink-0 place-items-center text-ink hover:bg-fill">
              <ChevronLeft aria-hidden size={20} strokeWidth={1.75} />
            </button>
          )}
          <div className="min-w-0">
            <h2 id={titleId} tabIndex={-1} className="text-base font-bold outline-none">
              {title}
            </h2>
            {progress && (
              <div className="mt-1.5 flex gap-1" role="img" aria-label="2단계 중 2단계">
                <i className="block h-[3px] w-4 bg-ink" />
                <i className="block h-[3px] w-4 bg-ink" />
              </div>
            )}
            {sub && <small className="mt-0.5 block text-xs font-semibold text-muted">{sub}</small>}
          </div>
        </div>
        <button type="button" aria-label="닫기" onClick={onClose} className="-mr-2 grid size-8 shrink-0 place-items-center text-muted hover:bg-fill hover:text-ink">
          <X aria-hidden size={18} strokeWidth={1.75} />
        </button>
      </div>
      <div className={cx("flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-5 py-[18px]", bodyCls)} onPaste={onPaste}>
        {children}
      </div>
      {footer && <div className="flex shrink-0 justify-end gap-2 border-t border-line px-5 py-3.5">{footer}</div>}
    </>
  );
}

function FieldLabel({ htmlFor, id, hint, children }: { htmlFor?: string; id?: string; hint?: string; children: React.ReactNode }) {
  const Tag = htmlFor ? "label" : "span";
  return (
    <Tag htmlFor={htmlFor} id={id} className="flex justify-between gap-2 text-[13px] font-bold">
      {children}
      {hint && <span className="font-medium text-muted">{hint}</span>}
    </Tag>
  );
}

function Toggle({ on, onChange, disabled, children }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="flex w-full items-center justify-between gap-3 text-left text-sm disabled:opacity-40"
    >
      <span>{children}</span>
      <span aria-hidden className={cx("relative h-6 w-10 shrink-0 rounded-full transition-colors", on ? "bg-accent" : "bg-line-strong")}>
        <span className={cx("absolute top-[3px] size-[18px] rounded-full bg-surface transition-[left]", on ? "left-[19px]" : "left-[3px]")} />
      </span>
    </button>
  );
}

/** "자동 첨부: 옷장 화면 · Mac · Chrome" — what goes with every post besides the text. */
function AutoLine({ page }: { page: string }) {
  const { os, browser } = deviceParts();
  return (
    <p className="flex items-center gap-2 rounded-[2px] bg-fill px-2.5 py-2 text-xs text-muted">
      <Monitor aria-hidden size={14} strokeWidth={1.75} className="shrink-0" />
      <span>
        자동 첨부: {page} 화면 · {os} · {browser}
      </span>
    </p>
  );
}

function useSend() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

function FormFooter({ onBack, onSend, busy, disabled }: { onBack: () => void; onSend: () => void; busy: boolean; disabled: boolean }) {
  return (
    <>
      <Button variant="ghost" onClick={onBack}>
        뒤로
      </Button>
      <Button onClick={onSend} loading={busy} disabled={disabled}>
        보내기
      </Button>
    </>
  );
}

// ── ① 종류 선택 ──

function TypeStep({
  stats,
  onPick,
  onMine,
  ...shell
}: ShellProps & { stats: { count: number; unread: number } | null; onPick: (k: BoardKind) => void; onMine: () => void }) {
  return (
    <Shell {...shell} title="피드백 보내기" bodyCls="!pt-1.5">
      <ul className="flex flex-col">
        {KIND_ORDER.map((k, i) => (
          <li key={k}>
            <button
              type="button"
              data-autofocus={i === 0 ? "" : undefined}
              onClick={() => onPick(k)}
              className="group grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3.5 border-b border-line py-3.5 text-left"
            >
              <span className="grid size-10 place-items-center bg-fill text-ink">
                <KindIcon kind={k} size={18} />
              </span>
              <span>
                <b className="block text-[15px] font-bold">{KIND[k].label}</b>
                <span className="text-[13px] text-muted">{KIND[k].desc}</span>
              </span>
              <ChevronRight aria-hidden size={18} strokeWidth={1.75} className="text-muted group-hover:text-ink" />
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onMine} className="self-start text-[13px] text-muted hover:text-ink">
        내가 보낸 피드백{stats && ` ${stats.count} · 새 답변 ${stats.unread}`}
        {!!stats?.unread && <span aria-hidden className="ml-1.5 inline-block size-1.5 rounded-full bg-st-new align-middle" />}
      </button>
    </Shell>
  );
}

// ── ② forms ──

interface FormProps extends ShellProps {
  page: string;
  onBack: () => void;
  onSent: (s: Sent) => void;
}

function BugForm({ page, shot, onBack, onSent, ...shell }: FormProps & { shot: Shot }) {
  const ids = useId();
  const [screen, setScreen] = useState(page);
  const [text, setText] = useState("");
  const [useShot, setUseShot] = useState(true);
  const shotOn = useShot && shot.state !== "fail";
  const withShot = useShot && shot.state === "ok";
  // The capture keeps one of the 5 picture slots while it is on (or still being made).
  const attach = useImageAttach(shotOn ? MAX_IMAGES - 1 : MAX_IMAGES);
  const { busy, error, run } = useSend();
  const choices = (PAGE_CHOICES.includes(page) ? PAGE_CHOICES : [page, ...PAGE_CHOICES]).map((p) => ({ code: p, label: p }));

  const send = () =>
    run(async () => {
      const items: Attached[] = shot.state === "ok" && withShot ? [{ id: "capture", blob: shot.blob, url: shot.url }, ...attach.items] : attach.items;
      const image_paths = await uploadAttached(items.slice(0, MAX_IMAGES));
      await createBoardPost({ kind: "bug", body: text.trim(), page: screen, device: deviceLabel(), image_paths });
      onSent({ kind: "bug", page: screen, title: firstLine(text), capture: withShot, photos: attach.items.length, reply: true });
      attach.clear();
    });

  return (
    <Shell
      {...shell}
      title={KIND.bug.label}
      onBack={onBack}
      progress
      onPaste={attach.onPaste}
      footer={<FormFooter onBack={onBack} onSend={send} busy={busy} disabled={!text.trim()} />}
    >
      <div className="flex flex-col gap-2">
        <FieldLabel>화면</FieldLabel>
        <Select value={screen} onChange={setScreen} options={choices} ariaLabel="화면" />
      </div>
      <div className="flex flex-col gap-2">
        <FieldLabel htmlFor={`${ids}-text`}>발생한 오류</FieldLabel>
        <textarea
          id={`${ids}-text`}
          data-autofocus=""
          className={cx(inputCls, "min-h-[110px] resize-y")}
          value={text}
          maxLength={2000}
          onChange={(e) => setText(e.target.value)}
          placeholder="예: 옷 등록에서 저장 버튼 무반응"
        />
      </div>
      <div className="grid grid-cols-[120px_minmax(0,1fr)] items-center gap-3">
        <div className="relative aspect-[4/3] overflow-hidden rounded-[2px] border border-line bg-fill">
          {shot.state === "ok" ? (
            // eslint-disable-next-line @next/next/no-img-element -- local blob preview
            <img src={shot.url} alt="화면 캡처" className={cx("h-full w-full object-cover object-left-top transition-opacity", !useShot && "opacity-30")} />
          ) : shot.state === "fail" ? (
            <span className="grid h-full place-items-center text-xs text-muted">캡처 불가</span>
          ) : (
            <span className="skeleton absolute inset-0" aria-label="캡처 중" role="status" />
          )}
        </div>
        <Toggle on={shotOn} onChange={setUseShot} disabled={shot.state !== "ok" || (!useShot && attach.items.length >= MAX_IMAGES)}>
          화면 캡처 첨부
        </Toggle>
      </div>
      <AttachArea state={attach} />
      <AutoLine page={screen} />
      {error && <Banner tone="danger">{error}</Banner>}
    </Shell>
  );
}

function IdeaForm({ page, onBack, onSent, ...shell }: FormProps) {
  const ids = useId();
  const [feature, setFeature] = useState("");
  const [context, setContext] = useState("");
  const [need, setNeed] = useState<(typeof NEEDS)[number]>("보통");
  const attach = useImageAttach();
  const { busy, error, run } = useSend();

  const send = () =>
    run(async () => {
      const body = [feature.trim(), context.trim() && `사용 상황: ${context.trim()}`, `필요도: ${need}`].filter(Boolean).join("\n");
      const image_paths = await uploadAttached(attach.items);
      await createBoardPost({ kind: "idea", body, page, device: deviceLabel(), image_paths });
      onSent({ kind: "idea", page, title: feature.trim(), capture: false, photos: attach.items.length, reply: true });
      attach.clear();
    });

  return (
    <Shell
      {...shell}
      title={KIND.idea.label}
      onBack={onBack}
      progress
      onPaste={attach.onPaste}
      footer={<FormFooter onBack={onBack} onSend={send} busy={busy} disabled={!feature.trim()} />}
    >
      <div className="flex flex-col gap-2">
        <FieldLabel htmlFor={`${ids}-feature`}>원하는 기능</FieldLabel>
        <input
          id={`${ids}-feature`}
          data-autofocus=""
          className={cx(inputCls, "h-11")}
          value={feature}
          maxLength={120}
          onChange={(e) => setFeature(e.target.value)}
          placeholder="예: 코디 공유"
        />
      </div>
      <div className="flex flex-col gap-2">
        <FieldLabel htmlFor={`${ids}-context`} hint="선택">
          사용 상황
        </FieldLabel>
        <textarea
          id={`${ids}-context`}
          className={cx(inputCls, "min-h-24 resize-y")}
          value={context}
          maxLength={1500}
          onChange={(e) => setContext(e.target.value)}
          placeholder="예: 친구에게 오늘 코디 보여 줄 때"
        />
      </div>
      <div className="flex flex-col gap-2">
        <FieldLabel id={`${ids}-need`}>필요도</FieldLabel>
        <div className="flex gap-2" role="group" aria-labelledby={`${ids}-need`}>
          {NEEDS.map((n) => (
            <Chip key={n} on={need === n} onClick={() => setNeed(n)}>
              {n}
            </Chip>
          ))}
        </div>
      </div>
      <AttachArea state={attach} />
      <AutoLine page={page} />
      {error && <Banner tone="danger">{error}</Banner>}
    </Shell>
  );
}

function EtcForm({ page, onBack, onSent, ...shell }: FormProps) {
  const ids = useId();
  const [text, setText] = useState("");
  const [reply, setReply] = useState(true);
  const attach = useImageAttach();
  const { busy, error, run } = useSend();

  const send = () =>
    run(async () => {
      const body = `${text.trim()}\n\n답변 받기: ${reply ? "예" : "아니요"}`;
      const image_paths = await uploadAttached(attach.items);
      await createBoardPost({ kind: "etc", body, page, device: deviceLabel(), image_paths });
      onSent({ kind: "etc", page, title: firstLine(text), capture: false, photos: attach.items.length, reply });
      attach.clear();
    });

  return (
    <Shell
      {...shell}
      title={KIND.etc.label}
      onBack={onBack}
      progress
      onPaste={attach.onPaste}
      footer={<FormFooter onBack={onBack} onSend={send} busy={busy} disabled={!text.trim()} />}
    >
      <div className="flex flex-col gap-2">
        <FieldLabel htmlFor={`${ids}-text`}>내용</FieldLabel>
        <textarea
          id={`${ids}-text`}
          data-autofocus=""
          className={cx(inputCls, "min-h-[150px] resize-y")}
          value={text}
          maxLength={1900}
          onChange={(e) => setText(e.target.value)}
        />
      </div>
      <Toggle on={reply} onChange={setReply}>
        답변 받기 <span className="text-[13px] text-muted">· 알림</span>
      </Toggle>
      <AttachArea state={attach} />
      <AutoLine page={page} />
      {error && <Banner tone="danger">{error}</Banner>}
    </Shell>
  );
}

// ── ③ 전송 완료 ──

function DoneStep({ sent, onMine, ...shell }: ShellProps & { sent: Sent; onMine: () => void }) {
  const meta = [KIND[sent.kind].label, sent.page, sent.capture && "캡처 1장", sent.photos > 0 && `사진 ${sent.photos}장`].filter(Boolean).join(" · ");
  return (
    <Shell
      {...shell}
      title="피드백"
      footer={
        <>
          <Button variant="ghost" onClick={onMine}>
            내가 보낸 피드백
          </Button>
          <Button data-autofocus="" onClick={shell.onClose}>
            닫기
          </Button>
        </>
      }
    >
      <div className="flex flex-col items-center gap-2.5 pt-3 pb-1 text-center" role="status">
        <span className="grid size-[52px] place-items-center rounded-full bg-accent text-accent-ink">
          <Check aria-hidden size={24} strokeWidth={2} />
        </span>
        <h3 className="text-lg font-bold">전송 완료</h3>
        {sent.reply && <span className="text-sm text-muted">답변 등록 시 알림</span>}
        <div className="mt-1 flex w-full flex-col gap-1 rounded-[2px] bg-fill px-3.5 py-3 text-left text-sm">
          <span className="text-[13px] text-muted">{meta}</span>
          <span className="clamp-2">{sent.title}</span>
        </div>
      </div>
    </Shell>
  );
}

// ── ④ 내가 보낸 피드백 ──

function MineStep({
  onBack,
  onNew,
  onLoaded,
  ...shell
}: ShellProps & { onBack: () => void; onNew: () => void; onLoaded: (count: number) => void }) {
  const [posts, setPosts] = useState<BoardPost[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await getMyBoard();
      // Keep the red dots from the first load: marking them seen must not hide what was new.
      setPosts((cur) => (cur ? r.posts.map((p) => ({ ...p, unread: cur.find((c) => c.id === p.id)?.unread ?? p.unread })) : r.posts));
      if (r.unread) await markBoardSeen();
      onLoaded(r.posts.length);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [onLoaded]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load
    void load();
  }, [load]);

  const fresh = posts?.filter((p) => p.unread).length ?? 0;

  return (
    <Shell
      {...shell}
      title="내가 보낸 피드백"
      onBack={onBack}
      sub={posts ? `${posts.length}개 · 새 답변 ${fresh}` : undefined}
      bodyCls="!pt-1"
      footer={<Button onClick={onNew}>새 피드백</Button>}
    >
      {error && <Banner tone="danger">{error}</Banner>}
      {!posts && !error && <LoadingState />}
      {posts && !posts.length && <p className="py-10 text-center text-sm text-muted">보낸 피드백 없음</p>}
      {posts && posts.length > 0 && (
        <ul className="flex flex-col">
          {posts.map((p) => {
            const answers = p.comments.filter((c) => c.is_admin && c.kind === "comment");
            const last = answers[answers.length - 1];
            const isOpen = openId === p.id;
            return (
              <li key={p.id} className="flex flex-col gap-1.5 border-b border-line py-3.5">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenId(isOpen ? null : p.id)}
                  className="flex w-full items-start justify-between gap-2.5 text-left"
                >
                  <b className="text-sm font-bold">
                    {p.title}
                    {p.unread && <span role="img" aria-label="새 답변" className="ml-1.5 inline-block size-1.5 rounded-full bg-st-new align-middle" />}
                  </b>
                  <StatusChip status={p.status} small />
                </button>
                <span className="text-[13px] text-muted">
                  {KIND[p.kind].label} · {dayLabel(p.created_at)}
                </span>
                {isOpen ? <MineDetail post={p} onAdded={load} /> : last && <AnswerBlock comment={last} />}
              </li>
            );
          })}
        </ul>
      )}
    </Shell>
  );
}

function MineDetail({ post, onAdded }: { post: BoardPost; onAdded: () => void }) {
  const ids = useId();
  const [text, setText] = useState("");
  const attach = useImageAttach();
  const { busy, error, run } = useSend();
  const send = () =>
    run(async () => {
      if (!text.trim() && !attach.items.length) return;
      await addBoardComment(post.id, { body: text.trim(), image_paths: await uploadAttached(attach.items) });
      setText("");
      attach.clear();
      onAdded();
    });
  return (
    <div className="mt-1.5 flex flex-col gap-3" onPaste={attach.onPaste}>
      {post.body.trim() !== post.title && <p className="text-sm whitespace-pre-wrap text-ink">{post.body}</p>}
      <BoardImages images={post.images} size={56} />
      <p className="text-xs text-muted">
        {when(post.created_at)} · {post.page ?? "—"} · #{post.id}
      </p>
      <Timeline comments={post.comments} authorName="나" />
      <div className="flex flex-col gap-2">
        <label htmlFor={`${ids}-more`} className="sr-only">
          추가 내용
        </label>
        <textarea
          id={`${ids}-more`}
          className={cx(inputCls, "min-h-14 resize-y text-sm")}
          value={text}
          maxLength={2000}
          onChange={(e) => setText(e.target.value)}
          placeholder="추가 내용"
        />
        <AttachArea state={attach} />
        {error && <Banner tone="danger">{error}</Banner>}
        <Button variant="ghost" size="sm" onClick={send} loading={busy} disabled={!text.trim() && !attach.items.length} className="w-full">
          덧붙이기
        </Button>
      </div>
    </div>
  );
}
