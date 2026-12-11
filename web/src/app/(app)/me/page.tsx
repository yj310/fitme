"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/providers/AuthProvider";
import { BodyForm, bodyDraftFrom, bodyPatch, type BodyDraft } from "@/components/profile/BodyForm";
import {
  EMPTY_DRAFT,
  StyleStepper,
  attributesOf,
  draftFrom,
  lookPerson,
  styleSrc,
  type LookPerson,
  type StyleDraft,
} from "@/components/profile/StyleSteps";
import { RegionPicker } from "@/components/RegionPicker";
import { Banner, Button, ButtonLink, EmptyState, ErrorState, LoadingState, Modal, Select, pageCls } from "@/components/ui";
import {
  createStyleProfile,
  deleteExclusion,
  deleteStyleProfile,
  errorMessage,
  getLearningLog,
  listOutfits,
  listStyleProfiles,
  patchMe,
  patchStyleProfile,
} from "@/lib/api";
import { cx, shortDate } from "@/lib/format";
import { PERSONAL_COLORS, label, labels } from "@/lib/taxonomy";
import type { LearningLog, StyleProfile, User } from "@/lib/types";

/* 내 프로필 · Studio White 안 C: profile header (name + counts), then sections in two columns. */

const OUTFIT_CAP = 100; // GET /outfits returns at most 100 rows

const h2Cls = "text-lg font-bold";
const capBtn = "text-xs font-semibold text-muted hover:text-ink";

export default function MePage() {
  const { me, setMe, refreshMe } = useAuth();
  const [log, setLog] = useState<LearningLog | null>(null);
  const [logError, setLogError] = useState<string | null>(null);

  const loadLog = useCallback(async () => {
    setLogError(null);
    try {
      setLog(await getLearningLog());
    } catch (e) {
      setLogError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load
    void loadLog();
  }, [loadLog]);

  if (!me) return <LoadingState />;

  return (
    <div className={pageCls}>
      <ProfileHero me={me} />
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-10">
          <StyleSection
            onChanged={() => {
              void refreshMe();
              void loadLog();
            }}
          />
          <PreferenceSection me={me} setMe={setMe} onChanged={loadLog} />
        </div>
        <div className="flex flex-col gap-10">
          <BodySection me={me} setMe={setMe} />
          <LearningSection log={log} error={logError} onRetry={loadLog} />
        </div>
      </div>
    </div>
  );
}

function SectionHead({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <h2 className={h2Cls}>{title}</h2>
      {right}
    </div>
  );
}

// ── 머리말: 사진 · 이름 · 옷/코디/저장 수 ──
function ProfileHero({ me }: { me: User }) {
  const [counts, setCounts] = useState<{ made: number; saved: number } | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([listOutfits({ limit: OUTFIT_CAP }), listOutfits({ favorite: true, limit: OUTFIT_CAP })])
      .then(([all, fav]) => alive && setCounts({ made: all.outfits.length, saved: fav.outfits.length }))
      .catch(() => alive && setCounts(null));
    return () => {
      alive = false;
    };
  }, []);

  const name = me.nickname ?? "사용자";
  const sub = [me.default_style?.style_name, label("personalColor", me.personal_color)].filter(Boolean).join(" · ");
  const n = (v: number | undefined) => (v === undefined ? "—" : v >= OUTFIT_CAP ? `${OUTFIT_CAP}+` : String(v));

  return (
    <header className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-7 gap-y-5 border-b border-ink pb-7 md:grid-cols-[auto_minmax(0,1fr)_auto]">
      <div className="grid size-[88px] shrink-0 place-items-center overflow-hidden rounded-full bg-tile text-2xl font-bold text-muted">
        {me.avatar_url ? (
          // Kakao profile photos come from an external host, so next/image optimisation is not used.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={me.avatar_url} alt="" referrerPolicy="no-referrer" className="size-full object-cover" />
        ) : (
          <span aria-hidden>{name.slice(0, 1)}</span>
        )}
      </div>
      <div className="min-w-0">
        <h1 className="clamp-2 text-[26px] leading-tight font-bold">{name}</h1>
        {sub && <p className="mt-1 text-muted">{sub}</p>}
      </div>
      <div className="col-span-2 flex gap-8 md:col-span-1">
        <Stat label="옷" value={String(me.closet_count)} href="/closet" />
        <Stat label="만든 코디" value={n(counts?.made)} />
        <Stat label="저장" value={n(counts?.saved)} href="/saved" />
        <ButtonLink href="/me/avatar" variant="ghost" size="sm" className="self-center">
          내 아바타
        </ButtonLink>
      </div>
    </header>
  );
}

function Stat({ label: name, value, href }: { label: string; value: string; href?: string }) {
  const body = (
    <>
      <b className="text-[26px] leading-[1.1] font-bold">{value}</b>
      <span className="text-[13px] text-muted">{name}</span>
    </>
  );
  return href ? (
    <Link href={href} className="flex flex-col hover:opacity-70">
      {body}
    </Link>
  ) : (
    <div className="flex flex-col">{body}</div>
  );
}

// ── 추구미 ──
// Every 추구미 is made and edited with the same steps as onboarding; the default one drives the outfits.
function StyleSection({ onChanged }: { onChanged: () => void }) {
  const { me } = useAuth();
  const [profiles, setProfiles] = useState<StyleProfile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // null: closed · "new": 추가 · a profile: 고치기
  const [open, setOpen] = useState<StyleProfile | "new" | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setProfiles((await listStyleProfiles()).profiles);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load
    void load();
  }, [load]);

  const def = profiles?.find((p) => p.is_default) ?? profiles?.[0];
  const others = profiles?.filter((p) => p.id !== def?.id) ?? [];
  const person = lookPerson(me?.gender, me?.height_cm);

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await load();
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const submit = async (d: StyleDraft) => {
    const body = { style_name: d.style_name.trim() || undefined, attributes: attributesOf(d) };
    if (open === "new") await createStyleProfile({ ...body, source_text: d.source_text.trim() || undefined });
    else if (open) await patchStyleProfile(open.id, body);
    setOpen(null);
    await load();
    onChanged();
  };

  return (
    <section className="flex flex-col gap-3.5" aria-labelledby="me-style">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="me-style" className={h2Cls}>
          추구미{profiles && profiles.length > 0 && <span className="ml-2 text-[15px] font-medium text-muted">{profiles.length}개</span>}
        </h2>
        <button type="button" className={capBtn} onClick={() => setOpen("new")}>
          + 추가
        </button>
      </div>
      {error && <Banner tone="danger">{error}</Banner>}
      {!profiles ? (
        <LoadingState />
      ) : !def ? (
        <EmptyState title="추구미 없음" action={<Button onClick={() => setOpen("new")}>추구미 만들기</Button>} />
      ) : (
        <>
          <ul className="flex flex-col border-t border-line">
            <StyleRow p={def} person={person} isDefault onEdit={() => setOpen(def)} />
            {others.map((p) => (
              <StyleRow
                key={p.id}
                p={p}
                person={person}
                onEdit={() => setOpen(p)}
                onMakeDefault={() => act(() => patchStyleProfile(p.id, { is_default: true }))}
                onDelete={() => act(() => deleteStyleProfile(p.id))}
              />
            ))}
          </ul>
          <p className="text-xs font-semibold text-muted">코디 추천 기준: 대표 추구미</p>
        </>
      )}
      <Modal open={open !== null} title={open === "new" ? "새 추구미" : "추구미 고치기"} onClose={() => setOpen(null)} width={980}>
        {open !== null && (
          <>
            {open === "new" && def && (
              <p className="mb-4 rounded-[2px] bg-fill px-4 py-3 text-sm">
                시작점: 대표 추구미 &lsquo;{def.style_name}&rsquo; · 달라지는 것만 바꾸기
              </p>
            )}
            <StyleStepper
              key={open === "new" ? "new" : open.id}
              initial={open === "new" ? (def ? { ...draftFrom(def), style_name: "", source_text: "" } : EMPTY_DRAFT) : draftFrom(open)}
              person={person}
              submitLabel={open === "new" ? "추구미 만들기" : "저장"}
              onSubmit={submit}
            />
          </>
        )}
      </Modal>
    </section>
  );
}

function StyleRow({
  p,
  person,
  isDefault,
  onEdit,
  onMakeDefault,
  onDelete,
}: {
  p: StyleProfile;
  person: LookPerson;
  isDefault?: boolean;
  onEdit: () => void;
  onMakeDefault?: () => void;
  onDelete?: () => void;
}) {
  const a = p.attributes;
  const tags = a.style_tags.slice(0, 4);
  const summary = [...labels("style", a.style_tags), ...labels("fit", a.silhouette.top).map((f) => `${f} 핏`)].join(" · ");
  const colors = labels("color", a.preferred_colors).join(" · ");
  const avoid = [...labels("subcategory", a.avoid.subcategories), ...labels("color", a.avoid.colors)].join(" · ");
  return (
    <li className="grid grid-cols-[88px_minmax(0,1fr)_auto] items-center gap-3.5 border-b border-line py-3.5">
      <div className="grid grid-cols-2 gap-1.5" aria-hidden>
        {[0, 1, 2, 3].map((i) =>
          tags[i] ? (
            <Image
              key={i}
              src={styleSrc(person, tags[i])}
              alt=""
              width={120}
              height={160}
              sizes="44px"
              className="aspect-square w-full bg-tile object-cover object-top"
            />
          ) : (
            <span key={i} className="aspect-square bg-tile" />
          ),
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-0.5">
        {isDefault && (
          <span className="mb-1 inline-flex h-6 items-center self-start bg-fill px-2 text-xs font-bold whitespace-nowrap">대표</span>
        )}
        <b className="clamp-2 leading-snug">{p.style_name}</b>
        {summary && <span className="text-[13px] text-muted">{summary}</span>}
        {colors && <span className="text-[13px] text-muted">색 · {colors}</span>}
        {avoid && <span className="text-[13px] text-muted">피함 · {avoid}</span>}
      </div>
      <div className="flex flex-col items-end gap-1">
        <Button variant="subtle" size="sm" onClick={onEdit} aria-label={`${p.style_name} 고치기`}>
          고치기
        </Button>
        {onMakeDefault && (
          <Button variant="subtle" size="sm" onClick={onMakeDefault} aria-label={`${p.style_name} 대표로`}>
            대표로
          </Button>
        )}
        {onDelete && (
          <Button variant="subtle" size="sm" onClick={onDelete} aria-label={`${p.style_name} 삭제`}>
            삭제
          </Button>
        )}
      </div>
    </li>
  );
}

// ── 기억 · 설정: 퍼스널 컬러, 기본 지역, 대화에서 기억한 제외 ──
function PreferenceSection({ me, setMe, onChanged }: { me: User; setMe: (u: User) => void; onChanged: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [changingRegion, setChangingRegion] = useState(false);

  const patch = async (body: Parameters<typeof patchMe>[0]) => {
    setError(null);
    try {
      setMe(await patchMe(body));
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const removeExclusion = async (id: string) => {
    setError(null);
    try {
      await deleteExclusion(id);
      setMe({ ...me, persistent_exclusions: me.persistent_exclusions.filter((x) => x.id !== id) });
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const dt = "pt-2.5 text-sm text-muted";
  return (
    <section className="flex flex-col gap-3.5">
      <SectionHead title="기억 · 설정" />
      {error && <Banner tone="danger">{error}</Banner>}
      <dl className="grid grid-cols-[96px_minmax(0,1fr)] items-start gap-x-3 gap-y-4 border-t border-line pt-4 text-sm">
        <dt className={dt}>퍼스널 컬러</dt>
        <dd className="m-0">
          <Select
            ariaLabel="퍼스널 컬러"
            value={me.personal_color ?? ""}
            onChange={(v) => patch({ personal_color: v || null })}
            options={PERSONAL_COLORS}
            placeholder="모름 / 선택 안 함"
            className="!w-auto min-w-[220px] max-w-full"
          />
        </dd>

        <dt className={dt}>기본 지역</dt>
        <dd className="m-0 flex flex-col gap-2">
          <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
            <span className="font-medium">{me.home_region ?? <span className="text-muted">설정 안 됨</span>}</span>
            <Button variant="ghost" size="sm" onClick={() => setChangingRegion((v) => !v)} aria-expanded={changingRegion}>
              {changingRegion ? "닫기" : "변경"}
            </Button>
          </div>
          {changingRegion && (
            <RegionPicker
              onSelect={(r) => {
                setChangingRegion(false);
                void patch({ region_code: r.code });
              }}
            />
          )}
        </dd>

        <dt className={dt}>기억한 제외</dt>
        <dd className="m-0 flex flex-col gap-2">
          {me.persistent_exclusions.length > 0 ? (
            <ul className="flex flex-wrap gap-2">
              {me.persistent_exclusions.map((x) => (
                <li
                  key={x.id}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[2px] border border-[#e0e0e0] bg-surface pr-1.5 pl-3.5 text-sm font-medium dark:border-line-strong"
                >
                  {x.target_label}
                  {x.scope?.length ? <span className="text-xs text-muted">{x.scope.join("·")}</span> : null}
                  <button
                    type="button"
                    aria-label={`${x.target_label} 제외 해제`}
                    className="grid size-7 place-items-center text-base text-muted hover:text-danger"
                    onClick={() => removeExclusion(x.id)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <span className="pt-2.5 text-muted">없음</span>
          )}
          <span className="text-xs text-muted">대화에서 &ldquo;앞으로 ○○ 빼줘&rdquo;로 추가 · 피하는 색·옷은 추구미에서</span>
        </dd>
      </dl>
    </section>
  );
}

// ── 신체 정보 ──
function BodySection({ me, setMe }: { me: User; setMe: (u: User) => void }) {
  const [editing, setEditing] = useState(false);
  const m = me.body_measurements ?? {};
  const v = (n: number | null | undefined, unit = "") => (n ? `${n}${unit}` : "—");
  const rows: [string, string][] = [
    ["키", v(me.height_cm, "cm")],
    ["평소 상의", me.usual_sizes?.top ?? "—"],
    ["하의 허리", v(me.usual_sizes?.bottom_waist, "인치")],
    ["어깨너비", v(m.shoulder)],
    ["가슴둘레", v(m.chest)],
    ["허리둘레", v(m.waist)],
    ["엉덩이둘레", v(m.hip)],
    ["체형", me.body_traits.length ? me.body_traits.map((t) => label("trait", t)).join(" · ") : "—"],
  ];
  return (
    <section className="flex flex-col gap-3.5">
      <SectionHead
        title="신체 정보"
        right={
          <button type="button" className={capBtn} onClick={() => setEditing(true)}>
            수정
          </button>
        }
      />
      <dl className="grid grid-cols-[96px_minmax(0,1fr)] gap-x-3 gap-y-2 border-t border-line pt-4 text-sm">
        {rows.map(([k, val]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className={cx("m-0 font-medium", val === "—" && "text-muted")}>{val}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted">선택 입력 · 치수 숫자는 AI에 보내지 않음</p>
      <Modal open={editing} title="신체 정보" onClose={() => setEditing(false)} width={760}>
        {editing && <BodyEditBody me={me} setMe={setMe} onDone={() => setEditing(false)} />}
      </Modal>
    </section>
  );
}

function BodyEditBody({ me, setMe, onDone }: { me: User; setMe: (u: User) => void; onDone: () => void }) {
  const [draft, setDraft] = useState<BodyDraft>(() => bodyDraftFrom(me));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-4">
      <BodyForm value={draft} onChange={setDraft} />
      {error && <Banner tone="danger">{error}</Banner>}
      <div className="flex justify-between gap-2">
        <Button
          variant="subtle"
          onClick={() =>
            setDraft({ gender: draft.gender, height_cm: "", top: "", bottom_waist: "", body_traits: [], shoulder: "", chest: "", waist: "", hip: "" })
          }
        >
          모두 지우기
        </Button>
        <Button
          loading={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              setMe(await patchMe(bodyPatch(draft)));
              onDone();
            } catch (e) {
              setError(errorMessage(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          저장
        </Button>
      </div>
    </div>
  );
}

// ── FITME가 배운 것 (학습 기록) ──
const EVENT_LABEL: Record<LearningLog["events"][number]["type"], string> = {
  exclusion: "제외 조건",
  dislike: "비선호",
  favorite: "♥ 저장",
  style_added: "추구미",
};

function LearningSection({ log, error, onRetry }: { log: LearningLog | null; error: string | null; onRetry: () => void }) {
  const meta = log ? [`학습 ${log.total}회`, log.last_updated && `마지막 ${shortDate(log.last_updated)}`].filter(Boolean).join(" · ") : null;
  return (
    <section className="flex flex-col gap-3.5">
      <SectionHead title="FITME가 배운 것" right={meta && <span className="text-xs font-semibold text-muted">{meta}</span>} />
      {error ? (
        <ErrorState message={error} onRetry={onRetry} />
      ) : !log ? (
        <LoadingState />
      ) : log.events.length === 0 ? (
        <EmptyState title="학습 기록 없음" description="대화 속 제외 조건 · ♥ 저장한 코디" />
      ) : (
        <ol className="flex flex-col border-t border-line">
          {log.events.map((e, i) => (
            <li key={i} className="grid grid-cols-[70px_minmax(0,1fr)] gap-3 border-b border-line py-3 text-sm">
              <span className="text-[13px] text-muted tabular-nums">{shortDate(e.date)}</span>
              <span>
                {e.text}
                <span className="ml-2 text-xs font-semibold whitespace-nowrap text-muted">{EVENT_LABEL[e.type]}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
