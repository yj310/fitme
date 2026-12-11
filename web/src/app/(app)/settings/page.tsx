"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useAuth } from "@/components/providers/AuthProvider";
import { Banner, Button, ErrorState, LoadingState, Modal, PageHeader, Select, TextInput, pageCls } from "@/components/ui";
import {
  connectAi,
  deleteMe,
  disconnectAi,
  errorMessage,
  getAiConnections,
  getAiUsage,
  getTaskSettings,
  patchAiConnection,
  putTaskSettings,
  testTaskSetting,
} from "@/lib/api";
import { compactNumber, cx, shortDate, usd } from "@/lib/format";
import type { AiConnection, AiConnections, AiUsage, Provider, TaskSetting } from "@/lib/types";

/*
 * 설정 · Studio White 안 B: a left sub-menu (AI 연결 / 작업별 모델 / 사용량 / 계정) and one section at a time.
 * /settings and /settings/ai render this same page; the section lives in the URL hash (#models, #usage, #account)
 * so the sub-menu is plain links and back/forward work.
 */

const PROVIDER_LABEL: Record<Provider, string> = {
  gemini: "Google Gemini",
  anthropic: "Anthropic Claude",
  openai: "OpenAI",
};
const PROVIDER_MARK: Record<Provider, string> = { gemini: "G", anthropic: "A", openai: "O" };

const FREE_NOTICE = "사용량 제한 있음 · 입력 내용이 Google 제품 개선에 쓰일 수 있음";
const CONFIRM_TEXT = "계정 삭제";

const SECTIONS = [
  { id: "ai", label: "AI 연결" },
  { id: "models", label: "작업별 모델" },
  { id: "usage", label: "사용량" },
  { id: "account", label: "계정" },
] as const;
type SectionId = (typeof SECTIONS)[number]["id"];

const subscribeHash = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};
const readHash = () => window.location.hash.slice(1);

function useSection(): SectionId {
  const hash = useSyncExternalStore(subscribeHash, readHash, () => "");
  return SECTIONS.find((s) => s.id === hash)?.id ?? "ai";
}

/* Shared row: square mark · name + detail · actions (the mockup's .prov). */
const rowCls = "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 py-[18px]";
/** First row of a list: black rule on top, hairline below. */
const firstRowCls = "border-t border-b border-line !border-t-ink";
const markCls = "grid size-10 shrink-0 place-items-center border border-line text-sm font-extrabold";
const detailCls = "text-[13px] text-muted";
const okTag = "ml-1.5 inline-block bg-fill px-2 py-[3px] align-[2px] text-xs font-bold whitespace-nowrap";

export default function SettingsPage() {
  const section = useSection();
  const [conn, setConn] = useState<AiConnections | null>(null);
  const [tasks, setTasks] = useState<TaskSetting[] | null>(null);
  const [usage, setUsage] = useState<AiUsage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [c, t, u] = await Promise.all([getAiConnections(), getTaskSettings(), getAiUsage()]);
      setConn(c);
      setTasks(t.tasks);
      setUsage(u);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load
    void load();
  }, [load]);

  const current = SECTIONS.find((s) => s.id === section) ?? SECTIONS[0];

  let body: React.ReactNode;
  if (section === "account") body = <AccountSection />;
  else if (error) body = <ErrorState message={error} onRetry={load} />;
  else if (!conn || !tasks || !usage) body = <LoadingState />;
  else if (section === "models") body = <TaskSection tasks={tasks} onSaved={setTasks} />;
  else if (section === "usage") body = <UsageSection usage={usage} connections={conn.connections} onChanged={load} />;
  else body = <AiSection conn={conn} tasks={tasks} usage={usage} onChanged={load} onFlash={setFlash} />;

  return (
    <div className={pageCls}>
      <PageHeader title="설정" />
      <div className="grid grid-cols-1 items-start gap-10 md:grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label="설정 메뉴" className="flex flex-col">
          {SECTIONS.map((s) => (
            <a
              key={s.id}
              href={`#${s.id}`}
              aria-current={s.id === section ? "page" : undefined}
              className={cx(
                "flex h-11 items-center border-b border-line",
                s.id === section ? "font-bold text-ink" : "font-medium text-muted hover:text-ink",
              )}
            >
              {s.label}
            </a>
          ))}
        </nav>
        <section aria-labelledby="settings-section" className="flex max-w-[760px] flex-col gap-1.5">
          <h2 id="settings-section" className="sr-only">
            {current.label}
          </h2>
          {flash && section !== "account" && (
            <div className="mb-2">
              <Banner tone="good" onClose={() => setFlash(null)}>
                {flash}
              </Banner>
            </div>
          )}
          {section !== "account" &&
            usage?.notices.map((n, i) => (
              <div key={i} className="mb-2">
                <Banner tone="warn">
                  {n.message} <span className="text-xs opacity-75">({shortDate(n.at)})</span>
                </Banner>
              </div>
            ))}
          {body}
        </section>
      </div>
    </div>
  );
}

// ── AI 연결 ──
function AiSection({
  conn,
  tasks,
  usage,
  onChanged,
  onFlash,
}: {
  conn: AiConnections;
  tasks: TaskSetting[];
  usage: AiUsage;
  onChanged: () => void;
  onFlash: (m: string) => void;
}) {
  const connected = new Map(conn.connections.map((c) => [c.provider, c]));
  const providers = [...conn.providers, ...conn.connections.map((c) => c.provider).filter((p) => !conn.providers.includes(p))];
  const usingByok = tasks.some((t) => t.source === "byok");
  return (
    <>
      <p className="mb-2 text-sm text-muted">내 API 키 연결 시 작업마다 더 좋은 모델 선택 가능 · 키는 암호화해 저장하고 다시 보여주지 않음</p>
      <div className={cx(rowCls, firstRowCls)}>
        <span className={markCls} aria-hidden>
          F
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <b>
            기본 무료 AI<span className={okTag}>{usingByok ? "대기" : "사용 중"}</span>
          </b>
          <span className={detailCls}>
            {conn.free.model_label} · 오늘 사용: 코디 요청 {usage.free.agent_runs_today}/{usage.free.agent_runs_limit}회 · 옷 태깅{" "}
            {usage.free.tagging_today}/{usage.free.tagging_limit}장
          </span>
          <span className={detailCls}>{conn.free.notice || FREE_NOTICE}</span>
        </div>
        <span />
      </div>
      {providers.map((p) => (
        <ProviderRow key={p} provider={p} c={connected.get(p)} onChanged={onChanged} onFlash={onFlash} />
      ))}
    </>
  );
}

function ProviderRow({
  provider,
  c,
  onChanged,
  onFlash,
}: {
  provider: Provider;
  c: AiConnection | undefined;
  onChanged: () => void;
  onFlash: (m: string) => void;
}) {
  const [keyOpen, setKeyOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = PROVIDER_LABEL[provider];

  const disconnect = async () => {
    setBusy(true);
    setError(null);
    try {
      await disconnectAi(provider);
      onFlash(`${name} 연결 해제 · 키 삭제 완료. 다음 요청부터 기본 무료 AI 사용`);
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  const status = !c
    ? "연결 안 함"
    : [
        `•••• ${c.key_last4}`,
        c.verified_at ? `${shortDate(c.verified_at)} 연결 · 테스트 호출 통과` : "확인 전",
        c.status === "invalid" && "키 오류 · 기본 무료 AI로 전환됨",
      ]
        .filter(Boolean)
        .join(" · ");

  return (
    <div className="flex flex-col border-b border-line">
      <div className={rowCls}>
        <span className={markCls} aria-hidden>
          {PROVIDER_MARK[provider]}
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <b>
            {name}
            {c && <span className={cx(okTag, c.status !== "active" && "text-danger")}>{c.status === "active" ? "연결됨" : "키 오류"}</span>}
          </b>
          <span className={detailCls}>{status}</span>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {c ? (
            <>
              <Button variant="ghost" size="sm" onClick={() => setKeyOpen((v) => !v)} disabled={busy} aria-expanded={keyOpen}>
                {keyOpen ? "닫기" : "키 바꾸기"}
              </Button>
              <Button variant="subtle" size="sm" onClick={disconnect} loading={busy}>
                연결 해제
              </Button>
            </>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => setKeyOpen((v) => !v)} aria-expanded={keyOpen}>
              {keyOpen ? "닫기" : "연결"}
            </Button>
          )}
        </div>
      </div>
      {error && (
        <div className="pb-3">
          <Banner tone="danger">{error}</Banner>
        </div>
      )}
      {keyOpen && (
        <div className="pb-[18px] pl-14">
          <KeyForm
            provider={provider}
            onDone={() => {
              setKeyOpen(false);
              onFlash(c ? `${name} 키 변경 완료` : `${name} 연결 완료 · 작업별 모델에서 선택 가능`);
              onChanged();
            }}
          />
        </div>
      )}
    </div>
  );
}

/** The key lives only in this input's state until sent once; it is cleared right after. Never stored in the browser. */
function KeyForm({ provider, onDone }: { provider: Provider; onDone: () => void }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    const value = key.trim();
    if (!value) return;
    setBusy(true);
    setError(null);
    try {
      await connectAi(provider, value);
      setKey("");
      onDone();
    } catch (e) {
      setKey("");
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      autoComplete="off"
    >
      <div className="flex gap-2">
        <TextInput
          type="password"
          name={`fitme-${provider}-key`}
          autoComplete="new-password"
          spellCheck={false}
          aria-label={`${PROVIDER_LABEL[provider]} API 키`}
          placeholder="API 키"
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        <Button type="submit" loading={busy} disabled={!key.trim()}>
          연결 확인
        </Button>
      </div>
      {error && <p className="text-xs text-danger">{error}</p>}
      <p className="text-xs text-muted">테스트 호출 확인 후 암호화 저장 · 저장 후에는 끝 4자리만 표시</p>
    </form>
  );
}

// ── 작업별 모델 ──
function TaskSection({ tasks, onSaved }: { tasks: TaskSetting[]; onSaved: (t: TaskSetting[]) => void }) {
  const [sel, setSel] = useState<Record<string, string>>(() =>
    Object.fromEntries(tasks.map((t) => [t.task, t.source === "free" ? "free" : `${t.provider}|${t.model}`])),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  // Per-task check: one short real call with the model picked in the row (saved or not).
  const [tests, setTests] = useState<Record<string, { busy?: boolean; ok?: boolean; text?: string }>>({});

  const runTest = async (task: string) => {
    const v = sel[task] ?? "free";
    const [provider, model] = v === "free" ? ["free", ""] : v.split("|");
    setTests((s) => ({ ...s, [task]: { busy: true } }));
    try {
      const r = await testTaskSetting(task, provider, model);
      setTests((s) => ({
        ...s,
        [task]: r.ok ? { ok: true, text: `정상 · ${((r.ms ?? 0) / 1000).toFixed(1)}초` } : { ok: false, text: r.message },
      }));
    } catch (e) {
      setTests((s) => ({ ...s, [task]: { ok: false, text: errorMessage(e) } }));
    }
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    setOk(false);
    try {
      const body = tasks.map((t) => {
        const v = sel[t.task];
        if (v === "free" || !v) return { task: t.task, provider: "free", model: "" };
        const [provider, model] = v.split("|");
        return { task: t.task, provider, model };
      });
      const r = await putTaskSettings(body);
      onSaved(r.tasks);
      setOk(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const th = "border-b border-ink px-3 py-2.5 text-left text-xs font-semibold whitespace-nowrap text-muted";
  const td = "border-b border-line px-3 py-2.5 align-middle";
  return (
    <div className="flex flex-col gap-3">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr>
            <th className={th}>작업</th>
            <th className={th}>사용 모델</th>
            <th className={th}>키</th>
            <th className={th}>연결 테스트</th>
          </tr>
        </thead>
        <tbody>
          {tasks.map((t) => (
            <tr key={t.task}>
              <td className={cx(td, "font-semibold whitespace-nowrap")}>{t.label}</td>
              <td className={td}>
                <Select
                  ariaLabel={`${t.label} 모델`}
                  value={sel[t.task] ?? "free"}
                  onChange={(v) => {
                    setSel((s) => ({ ...s, [t.task]: v }));
                    setTests((s) => ({ ...s, [t.task]: {} }));
                    setOk(false);
                  }}
                  options={[
                    { code: "free", label: "기본 무료 AI" },
                    ...t.choices.map((c) => ({ code: `${c.provider}|${c.model}`, label: c.label })),
                  ]}
                  className="!h-9 !w-auto min-w-[200px] max-w-full !pl-3 !text-sm"
                />
              </td>
              <td className={cx(td, "whitespace-nowrap", sel[t.task] === "free" ? "text-muted" : "font-semibold")}>
                {sel[t.task] === "free" ? "기본 무료" : "내 키"}
              </td>
              <td className={td}>
                <div className="flex flex-col items-start gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={tests[t.task]?.busy}
                    onClick={() => void runTest(t.task)}
                    aria-label={`${t.label} 연결 테스트`}
                  >
                    테스트
                  </Button>
                  {tests[t.task]?.text && (
                    <span role="status" className={cx("max-w-[260px] text-[13px] font-semibold", tests[t.task]?.ok ? "text-good" : "text-danger")}>
                      {tests[t.task]?.ok ? "✓ " : "✕ "}
                      {tests[t.task]?.text}
                    </span>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {tasks.every((t) => t.choices.length === 0) && <p className="text-xs text-muted">키 연결 후 작업별 모델 선택 가능</p>}
      {error && <Banner tone="danger">{error}</Banner>}
      <div className="flex items-center justify-end gap-3">
        {ok && (
          <span role="status" className="text-sm font-semibold text-good">
            ✓ 저장됨
          </span>
        )}
        <Button onClick={save} loading={busy}>
          저장
        </Button>
      </div>
    </div>
  );
}

// ── 사용량 (내 키) ──
function UsageSection({ usage, connections, onChanged }: { usage: AiUsage; connections: AiConnection[]; onChanged: () => void }) {
  return (
    <>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm text-muted">이번 달 내 키 사용량 · 한도 도달 시 기본 무료 AI로 자동 전환</p>
        <span className="text-xs font-semibold text-muted">{usage.month}</span>
      </div>
      {connections.length === 0 ? (
        <p className="border-t border-ink py-[18px] text-sm text-muted">연결한 키 없음</p>
      ) : (
        <div className="border-t border-ink">
          {connections.map((c) => (
            <UsageRow key={c.provider} c={c} u={usage.byok.find((b) => b.provider === c.provider)} onChanged={onChanged} />
          ))}
        </div>
      )}
    </>
  );
}

function UsageRow({ c, u, onChanged }: { c: AiConnection; u: AiUsage["byok"][number] | undefined; onChanged: () => void }) {
  const [limit, setLimit] = useState(c.monthly_limit_usd?.toString() ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = PROVIDER_LABEL[c.provider];
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const n = limit.trim() ? Number(limit) : null;
      if (n !== null && (!Number.isFinite(n) || n < 0)) throw new Error("한도는 0 이상의 숫자");
      await patchAiConnection(c.provider, n);
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const cost = u?.est_cost_usd ?? 0;
  const pct = c.monthly_limit_usd ? Math.min(100, (cost / c.monthly_limit_usd) * 100) : 0;
  return (
    <div className="flex flex-col gap-3 border-b border-line py-[18px]">
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4">
        <span className={markCls} aria-hidden>
          {PROVIDER_MARK[c.provider]}
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <b>{name}</b>
          <span className={detailCls}>
            요청 {u?.requests ?? 0}회 · 입력 {compactNumber(u?.input_tokens ?? 0)} · 출력 {compactNumber(u?.output_tokens ?? 0)} 토큰
          </span>
        </div>
        <span className="text-lg font-bold tabular-nums">약 {usd(cost)}</span>
      </div>
      {c.monthly_limit_usd !== null && (
        <div
          role="meter"
          aria-label={`${name} 월 한도 사용`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pct)}
          className="ml-14 h-1 bg-line"
        >
          <div className="h-full bg-ink" style={{ width: `${pct}%` }} />
        </div>
      )}
      <form
        className="ml-14 flex flex-wrap items-center gap-2 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <span className="text-muted">월 한도 $</span>
        <TextInput
          type="number"
          min={0}
          step="1"
          className="!h-9 !min-h-9 !w-28 !py-0 !text-sm"
          value={limit}
          onChange={(e) => setLimit(e.target.value)}
          aria-label={`${name} 월 한도 (USD)`}
          placeholder="없음"
        />
        <Button type="submit" variant="ghost" size="sm" loading={busy}>
          저장
        </Button>
        {error && <span className="text-xs text-danger">{error}</span>}
      </form>
    </div>
  );
}

// ── 계정 ──
function AccountSection() {
  const { me, signOut } = useAuth();
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const logout = async () => {
    setBusy("logout");
    await signOut();
    router.replace("/welcome");
  };

  const remove = async () => {
    setBusy("delete");
    setError(null);
    try {
      await deleteMe();
      await signOut();
      router.replace("/welcome");
    } catch (e) {
      setError(errorMessage(e));
      setBusy(null);
    }
  };

  return (
    <>
      <div className={cx(rowCls, firstRowCls)}>
        <span className={cx(markCls, "!border-transparent bg-[#fee500] text-[#191919]")} aria-hidden>
          K
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <b>카카오 로그인</b>
          <span className={cx(detailCls, "clamp-2")}>{me?.nickname ?? "사용자"}</span>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={logout} loading={busy === "logout"} disabled={busy !== null}>
            로그아웃
          </Button>
          <Button variant="subtle" size="sm" onClick={() => setConfirmOpen(true)} disabled={busy !== null}>
            계정 삭제
          </Button>
        </div>
      </div>
      <p className="pt-3 text-xs text-muted">옷 사진 · 선택 입력한 신체 정보는 코디 추천에만 사용 · 계정 삭제 시 전부 삭제</p>

      <Modal
        open={confirmOpen}
        title="계정 삭제"
        onClose={() => {
          setConfirmOpen(false);
          setTyped("");
        }}
      >
        <div className="flex flex-col gap-4 text-sm">
          <div className="flex flex-col gap-1.5">
            <p className="font-semibold">삭제 대상 · 되돌릴 수 없음</p>
            <ul className="list-disc pl-5 text-muted">
              <li>옷장의 모든 옷과 사진</li>
              <li>추구미, 신체 정보, 코디·대화 기록</li>
              <li>연결한 AI 키</li>
            </ul>
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-semibold text-muted">
              확인 문구 <b className="text-ink">{CONFIRM_TEXT}</b> 입력
            </span>
            <TextInput value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={CONFIRM_TEXT} />
          </label>
          {error && <Banner tone="danger">{error}</Banner>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmOpen(false)} disabled={busy === "delete"}>
              취소
            </Button>
            <Button variant="danger" onClick={remove} disabled={typed.trim() !== CONFIRM_TEXT} loading={busy === "delete"}>
              영구 삭제
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
