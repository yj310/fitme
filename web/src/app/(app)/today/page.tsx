"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiErrorBanner } from "@/components/ApiErrorBanner";
import { AccessoryLine, FavoriteButton, MissingNotice, OutfitPieces, ScoreBig, ScoreBreakdown } from "@/components/OutfitCards";
import { useAuth } from "@/components/providers/AuthProvider";
import { RegionPicker } from "@/components/RegionPicker";
import { Badge, Banner, Button, Chip, EmptyState, PageHeader, Select, Spinner, inputCls, pageCls, toggleIn } from "@/components/ui";
import { ApiError, errorMessage, generateOutfits, getWeather, outfitFeedback, patchMe } from "@/lib/api";
import { addDays, cx, dayLabel, koreanDate, ymd } from "@/lib/format";
import { TEMP_BANDS, TODAY_MOODS } from "@/lib/taxonomy";
import type { FeedbackChip, GenerateRequest, MoodCode, OutfitCard, Region, TimeOfDay, TodayResult, Weather } from "@/lib/types";

/** Days the KMA short-term forecast covers, today included (api/app/services/weather.py FORECAST_DAYS). */
const FORECAST_DAYS = 5;

const TIMES: { code: TimeOfDay; label: string }[] = [
  { code: "all", label: "하루 전체" },
  { code: "morning", label: "아침" },
  { code: "afternoon", label: "낮" },
  { code: "evening", label: "저녁" },
];

const FEEDBACK_CHIPS: { code: FeedbackChip; label: string }[] = [
  { code: "change_top", label: "상의 바꾸기" },
  { code: "too_plain", label: "너무 무난해" },
  { code: "warmer", label: "더 따뜻하게" },
];

interface Place {
  name: string;
  nx: number;
  ny: number;
  code: string | null;
}

const RELAX_ANSWERS: Record<string, "exclusions" | "weather"> = {
  "제외 조건 풀어줘": "exclusions",
  "날씨는 신경 쓰지 마": "weather",
};

/* Small (36px) controls inside the condition bar. */
const barSelect = "!h-9 !min-h-9 !pl-3 !text-sm";

const RefreshIcon = () => (
  <svg width={16} height={16} viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
    <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />
  </svg>
);

const Chevron = ({ open }: { open: boolean }) => (
  <svg width={12} height={8} viewBox="0 0 12 8" aria-hidden className={cx("transition-transform", open && "rotate-180")}>
    <path d="M1 1.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** One look as a row: pieces on the left, reasons and actions in the middle, score on the right (Studio White `.look`). */
function LookRow({
  outfit,
  rank,
  main,
  children,
  overlay,
}: {
  outfit: OutfitCard;
  rank: string;
  main?: boolean;
  children?: React.ReactNode;
  overlay?: React.ReactNode;
}) {
  const Title = main ? "h2" : "h3";
  return (
    <article
      aria-label={`${rank} · ${outfit.title}`}
      className="relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-7 border-b border-line py-6"
    >
      {overlay}
      <div className="flex flex-col gap-2">
        <span className="text-xs font-bold tracking-[0.04em] text-muted">{rank}</span>
        <OutfitPieces outfit={outfit} width={main ? 112 : 84} />
      </div>
      <div className="flex flex-col gap-2.5">
        <Title className={cx("flex flex-wrap items-center gap-2", main ? "text-xl" : "text-[17px]")}>
          {outfit.title}
          {outfit.version > 1 && <Badge tone="muted">v{outfit.version}</Badge>}
        </Title>
        {outfit.reasons.length > 0 && (
          <ul className="flex list-disc flex-col gap-1 pl-4 text-sm text-tx-2">
            {outfit.reasons.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        )}
        <AccessoryLine outfit={outfit} />
        {children}
      </div>
      <ScoreBig score={outfit.score} size={main ? 40 : 32} />
    </article>
  );
}

function LookSkeleton({ width }: { width: number }) {
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-7 border-b border-line py-6" aria-hidden>
      <div className="flex flex-col gap-2">
        <div className="skeleton h-3 w-10" />
        <div className="grid grid-cols-4 gap-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="skeleton aspect-[3/4]" style={{ width }} />
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-2.5">
        <div className="skeleton h-6 w-2/5" />
        <div className="skeleton h-4 w-3/5" />
        <div className="skeleton h-4 w-1/2" />
      </div>
      <div className="skeleton h-10 w-12" />
    </div>
  );
}

export default function TodayPage() {
  const { me, setMe } = useAuth();
  const today = ymd();
  const [date, setDate] = useState(today);
  const [time, setTime] = useState<TimeOfDay>("all");
  const [place, setPlace] = useState<Place | null>(() =>
    me?.grid_nx && me.grid_ny
      ? { name: me.home_region ?? "기본 지역", nx: me.grid_nx, ny: me.grid_ny, code: me.region_code }
      : null,
  );
  const [changingRegion, setChangingRegion] = useState(false);
  const [weather, setWeather] = useState<Weather | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [schedule, setSchedule] = useState("");
  const [moods, setMoods] = useState<MoodCode[]>([]);
  const [tempBand, setTempBand] = useState<string>("");
  const [result, setResult] = useState<TodayResult | null>(null);
  const [mainIdx, setMainIdx] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [savingRegion, setSavingRegion] = useState(false);
  // Dedupe auto-generation (React StrictMode runs effects twice in development).
  const lastAutoKey = useRef<string | null>(null);

  const request = useCallback(
    (): GenerateRequest => ({
      date,
      time_of_day: time,
      ...(place ? { nx: place.nx, ny: place.ny, region_code: place.code ?? undefined } : {}),
      schedule: schedule.trim() || undefined,
      moods,
      temp_band: tempBand || undefined,
    }),
    [date, time, place, schedule, moods, tempBand],
  );

  const run = useCallback(
    async (kind: string, fn: () => Promise<TodayResult>) => {
      setBusy(kind);
      setError(null);
      try {
        const r = await fn();
        setResult(r);
        setMainIdx(0);
        setWeather(r.weather);
        setDirty(false);
      } catch (e) {
        setError({ code: e instanceof ApiError ? e.code : "ERROR", message: errorMessage(e) });
      } finally {
        setBusy(null);
      }
    },
    [],
  );

  const generate = useCallback(() => run("generate", () => generateOutfits(request())), [run, request]);

  // Weather shows first (fast), then outfits. Re-run when the date / region / time changes.
  useEffect(() => {
    let alive = true;
    const loadWeather = async () => {
      setWeatherLoading(true);
      try {
        const w = await getWeather({ date, time_of_day: time, nx: place?.nx, ny: place?.ny });
        if (alive) setWeather(w);
      } catch {
        if (alive) setWeather({ available: false, date, reason: "UNAVAILABLE" });
      } finally {
        if (alive) setWeatherLoading(false);
      }
    };
    void loadWeather();
    return () => {
      alive = false;
    };
  }, [date, time, place]);

  useEffect(() => {
    // Auto-generate on open, and again whenever date / region / time changes (spec 15.3-7).
    const key = `${date}|${time}|${place?.nx ?? ""},${place?.ny ?? ""}`;
    if (lastAutoKey.current === key) return;
    lastAutoKey.current = key;
    void generate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, time, place]);

  const feedback = (chip: FeedbackChip) => {
    const main = result?.outfits[mainIdx];
    if (!main) return;
    void run(chip, () => outfitFeedback(main.id, { chip }));
  };

  const pickRegion = (r: Region) => {
    setPlace({ name: r.name, nx: r.nx, ny: r.ny, code: r.code });
    setChangingRegion(false);
  };

  const saveRegionAsHome = async () => {
    if (!place?.code) return;
    setSavingRegion(true);
    try {
      setMe(await patchMe({ region_code: place.code }));
    } catch (e) {
      setError({ code: "ERROR", message: errorMessage(e) });
    } finally {
      setSavingRegion(false);
    }
  };

  const updateOutfit = (o: OutfitCard) =>
    setResult((r) => (r ? { ...r, outfits: r.outfits.map((x) => (x.id === o.id ? o : x)) } : r));

  const outfits = result?.outfits ?? [];
  const main = outfits[mainIdx];
  const alternatives = outfits.filter((_, i) => i !== mainIdx);
  const isHome = place && me?.grid_nx === place.nx && me?.grid_ny === place.ny;
  const showPicker = changingRegion || !place;
  const noForecast = !!place && !weatherLoading && weather?.available === false;

  return (
    <div className={pageCls}>
      <PageHeader title="오늘의 코디" sub={koreanDate(date)} />

      {result?.notice && <Banner tone="warn">{result.notice.message}</Banner>}
      {error && <ApiErrorBanner code={error.code} message={error.message} onClose={() => setError(null)} />}

      {/* 조건: weather, date, time, schedule and the button on one line */}
      <section aria-label="조건" className="flex flex-col gap-3 bg-fill px-5 py-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
            {!place ? (
              <span className="text-[17px] font-bold">지역 미설정</span>
            ) : weatherLoading ? (
              // Always while loading: the previous answer ("예보 없음") flashed before the new one (feedback #13).
              <span role="status" className="flex items-center gap-2 text-muted">
                <Spinner size={16} /> 예보 불러오는 중
              </span>
            ) : weather?.available ? (
              <>
                <span className="text-[30px] leading-none font-bold tracking-[-0.02em]">{Math.round(weather.temp)}°</span>
                <span className="text-muted">
                  {weather.sky}
                  {weather.pty !== "없음" && `, ${weather.pty}`} · 강수 {weather.pop}%
                  {weather.min !== null && ` · 최저 ${Math.round(weather.min)}°`}
                  {weather.max !== null && ` · 최고 ${Math.round(weather.max)}°`} · 바람 {weather.wind.toFixed(1)}m/s
                  {weather.stale && <span className="text-warn"> · 직전 예보</span>}
                </span>
              </>
            ) : (
              <>
                <span className="text-[17px] font-bold">예보 없음</span>
                <span className="text-muted">
                  {weather?.available === false && weather.reason === "OUT_OF_RANGE" ? "기상청 예보 5일까지" : "날씨 불러오기 실패"} · 기온 구간 선택
                </span>
              </>
            )}
            {place && (
              <span className="flex items-center gap-1">
                <button
                  type="button"
                  aria-expanded={changingRegion}
                  title="지역 변경"
                  onClick={() => setChangingRegion((v) => !v)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[2px] px-1.5 font-semibold hover:bg-surface"
                >
                  {place.name}
                  <Chevron open={changingRegion} />
                </button>
                {!changingRegion && !isHome && place.code && (
                  <Button variant="subtle" size="sm" className="!h-8 !px-2 text-[13px] text-muted underline underline-offset-4" onClick={saveRegionAsHome} loading={savingRegion}>
                    기본 지역으로 저장
                  </Button>
                )}
              </span>
            )}
          </div>
          <span className="flex-1" />
          <div className="flex flex-wrap items-center gap-2">
            <Select
              ariaLabel="날짜"
              className={cx(barSelect, "!w-[170px]")}
              value={date}
              onChange={(v) => {
                setDate(v);
                setTempBand("");
              }}
              // A week ahead for planners (feedback #12). The KMA forecast covers 5 days; days 6–7 fall back
              // to picking a temperature band, the same as when the forecast is unavailable.
              options={Array.from({ length: 7 }, (_, i) => {
                const d = addDays(today, i);
                const name = i === 0 ? `오늘 · ${dayLabel(d)}` : i === 1 ? `내일 · ${dayLabel(d)}` : dayLabel(d);
                return { code: d, label: i >= FORECAST_DAYS ? `${name} · 예보 없음` : name };
              })}
            />
            <Select ariaLabel="시간대" className={cx(barSelect, "!w-[130px]")} value={time} onChange={(v) => setTime(v as TimeOfDay)} options={TIMES} />
            <input
              aria-label="일정 · 상황"
              className={cx(inputCls, "!h-9 !min-h-9 !w-[200px] !py-0 !text-sm")}
              value={schedule}
              onChange={(e) => {
                setSchedule(e.target.value);
                setDirty(true);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing && busy === null) generate();
              }}
              placeholder="일정 · 예: 소개팅"
            />
            <Button size="sm" onClick={generate} loading={busy === "generate"} disabled={busy !== null}>
              {dirty ? "이 조건으로 만들기" : "코디 새로 만들기"}
            </Button>
          </div>
        </div>

        {showPicker && (
          <div className="flex flex-wrap items-start gap-2">
            <RegionPicker onSelect={pickRegion} size="sm" autoFocus={changingRegion} className="w-full max-w-[460px]" />
            {place && (
              <Button variant="subtle" size="sm" onClick={() => setChangingRegion(false)}>
                닫기
              </Button>
            )}
          </div>
        )}

        {noForecast && !showPicker && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="기온 구간">
            <span className="mr-1 text-[13px] font-semibold text-muted">기온</span>
            {TEMP_BANDS.map((b) => (
              <Chip
                key={b.code}
                on={tempBand === b.code}
                onClick={() => {
                  setTempBand(tempBand === b.code ? "" : b.code);
                  setDirty(true);
                }}
              >
                {b.label}
              </Chip>
            ))}
          </div>
        )}
      </section>

      {/* 분위기 + 추구미 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="오늘의 분위기">
          {TODAY_MOODS.map((m) => (
            <Chip
              key={m.code}
              on={moods.includes(m.code)}
              onClick={() => {
                setMoods((v) => toggleIn(v, m.code));
                setDirty(true);
              }}
            >
              {m.label}
            </Chip>
          ))}
        </div>
        {me?.default_style && <span className="text-xs font-semibold text-muted">추구미 · {me.default_style.style_name}</span>}
      </div>

      {/* 추천 1 + 대안, stacked */}
      {busy === "generate" && !result ? (
        <div aria-busy>
          <p role="status" className="flex items-center gap-2 text-[13px] text-muted">
            <Spinner size={14} /> 날씨 확인 · 옷장에서 코디 고르는 중
          </p>
          <LookSkeleton width={112} />
          <LookSkeleton width={84} />
          <LookSkeleton width={84} />
        </div>
      ) : !result ? (
        !error && <EmptyState title="코디 준비 중" />
      ) : outfits.length === 0 ? (
        <div className="flex flex-col gap-3">
          {result.ask || result.message ? (
            // Say why (e.g. "빼기로 한 조건 때문에 쓸 수 있는 상의가 없어요") and offer the same answers as the chat.
            <Banner>
              <span className="block">{result.ask?.question ?? result.message}</span>
              {!!result.ask?.options.length && (
                <span className="mt-3 flex flex-wrap gap-2">
                  {result.ask.options.map((o) => {
                    const relax = RELAX_ANSWERS[o.value];
                    return relax ? (
                      <Button
                        key={o.value}
                        variant="ghost"
                        size="sm"
                        loading={busy === "generate"}
                        onClick={() => run("generate", () => generateOutfits({ ...request(), relax: [relax] }))}
                      >
                        {o.label}
                      </Button>
                    ) : null;
                  })}
                </span>
              )}
            </Banner>
          ) : null}
          {(result.missing?.length || !(result.ask || result.message)) && <MissingNotice missing={result.missing} count={0} />}
        </div>
      ) : (
        <div aria-busy={busy === "generate" || undefined} className={cx("transition-opacity", busy === "generate" && "opacity-50")}>
          <LookRow
            outfit={main}
            rank="추천 1"
            main
            overlay={
              busy &&
              busy !== "generate" && (
                <div role="status" className="absolute inset-0 z-10 grid place-items-center bg-surface/70">
                  <span className="flex items-center gap-2 text-[13px] text-muted">
                    <Spinner /> 다시 짜는 중
                  </span>
                </div>
              )
            }
          >
            <ScoreBreakdown outfit={main} />
            {result.message && <p className="text-[13px] text-muted">{result.message}</p>}
            {outfits.length < 3 && <MissingNotice missing={result.missing} count={outfits.length} />}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <FavoriteButton outfit={main} onChange={updateOutfit} kind="primary" />
              <span className="contents" role="group" aria-label="아쉬운 점">
                {FEEDBACK_CHIPS.map((c) => (
                  <Button key={c.code} variant="ghost" size="sm" onClick={() => feedback(c.code)} loading={busy === c.code} disabled={busy !== null}>
                    {c.label}
                  </Button>
                ))}
              </span>
              <Button variant="subtle" size="sm" onClick={() => feedback("reroll")} loading={busy === "reroll"} disabled={busy !== null}>
                {busy !== "reroll" && <RefreshIcon />}
                다시 짜기
              </Button>
            </div>
          </LookRow>
          {alternatives.length === 0 ? (
            <EmptyState className="mt-6" title="대안 없음" description="옷을 더 등록하면 대안도 보여드려요." />
          ) : (
            alternatives.map((o, i) => (
              <LookRow key={o.id} outfit={o} rank={`대안 ${i + 1}`}>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button variant="ghost" size="sm" onClick={() => setMainIdx(outfits.indexOf(o))} disabled={busy !== null}>
                    메인으로 보기
                  </Button>
                  <FavoriteButton outfit={o} onChange={updateOutfit} kind="ghost" />
                </div>
              </LookRow>
            ))
          )}
        </div>
      )}
    </div>
  );
}
