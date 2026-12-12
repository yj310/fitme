"use client";

import { useState } from "react";
import { errorMessage, setFavorite } from "@/lib/api";
import { cx } from "@/lib/format";
import { label } from "@/lib/taxonomy";
import type { MissingCategory, OutfitCard, OutfitItem } from "@/lib/types";
import { ItemThumb } from "./ItemThumb";
import { Banner, buttonCls } from "./ui";

const HEART = "M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z";

export function HeartIcon({ filled, size = 18 }: { filled?: boolean; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      <path d={HEART} />
    </svg>
  );
}

/**
 * Save / unsave an outfit.
 * - `kind="chip"` (default): the small pill used by the older cards (`size` sm / md).
 * - `kind="primary"`: a 36px black button, "저장" / "저장됨" (today's main look).
 * - `kind="ghost"`: a 36px text button with a heart (alternatives).
 * - `kind="icon"`: a 40px heart only (saved-outfit rows).
 */
export function FavoriteButton({
  outfit,
  onChange,
  size = "sm",
  kind = "chip",
}: {
  outfit: OutfitCard;
  onChange?: (o: OutfitCard) => void;
  size?: "sm" | "md";
  kind?: "chip" | "primary" | "ghost" | "icon";
}) {
  const [on, setOn] = useState(outfit.is_favorite);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Keep in sync when the parent passes a new outfit object.
  const [seenId, setSeenId] = useState(outfit.id);
  if (seenId !== outfit.id) {
    setSeenId(outfit.id);
    setOn(outfit.is_favorite);
  }

  const toggle = async () => {
    const next = !on;
    setOn(next);
    setBusy(true);
    setError(null);
    try {
      const r = await setFavorite(outfit.id, next);
      setOn(r.is_favorite);
      onChange?.({ ...outfit, is_favorite: r.is_favorite });
    } catch (e) {
      setOn(!next);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const cls =
    kind === "primary"
      ? buttonCls(on ? "ghost" : "primary", "sm")
      : kind === "ghost"
        ? buttonCls("subtle", "sm")
        : kind === "icon"
          ? "grid size-10 shrink-0 place-items-center rounded-[2px] text-ink transition-colors hover:bg-fill disabled:opacity-40"
          : cx(
              "inline-flex items-center gap-1 rounded-[2px] border font-semibold transition-colors",
              size === "sm" ? "h-7 px-2 text-xs" : "h-9 px-3 text-[13px]",
              on ? "border-ink bg-surface text-ink" : "border-line-strong bg-surface text-muted hover:text-ink",
            );

  return (
    <span className="inline-flex flex-col items-end">
      <button
        type="button"
        aria-pressed={on}
        aria-label={on ? "저장 해제" : "코디 저장"}
        title={on ? "저장 해제" : "저장"}
        onClick={toggle}
        disabled={busy}
        aria-busy={busy}
        className={cls}
      >
        {kind === "chip" ? (
          <>
            <span aria-hidden>{on ? "♥" : "♡"}</span>
            {size === "md" && (on ? "저장됨" : "저장")}
          </>
        ) : (
          <>
            <HeartIcon filled={on} size={kind === "icon" ? 20 : 16} />
            {kind !== "icon" && (on ? "저장됨" : "저장")}
          </>
        )}
      </button>
      {error && <span className="mt-1 text-[11px] text-danger">{error}</span>}
    </span>
  );
}

export function OutfitThumbs({ outfit, max = 4, className }: { outfit: OutfitCard; max?: number; className?: string }) {
  const items = outfit.items.slice(0, max);
  return (
    <div className={cx("grid gap-1.5", className)} style={{ gridTemplateColumns: `repeat(${Math.max(items.length, 3)}, minmax(0, 1fr))` }}>
      {items.map((i) => (
        <ItemThumb key={i.id} src={i.image_url} alt={i.name} subcategory={i.subcategory} color={i.color} rounded="rounded-[2px]" />
      ))}
    </div>
  );
}

/** Bags and accessories are an optional finishing touch, shown as a line under the outfit. */
const isExtra = (i: OutfitItem) => i.role === "bag" || i.role === "accessory";

/**
 * The outfit's clothes side by side as small 3:4 photos (Studio White `pieces()`), so the whole look reads at a glance.
 * `width` is each photo's width in px. Names wrap to two lines under photos 60px and wider; smaller ones carry none.
 */
export function OutfitPieces({
  outfit,
  width = 112,
  labels,
  className,
}: {
  outfit: OutfitCard;
  width?: number;
  labels?: boolean;
  className?: string;
}) {
  const clothes = outfit.items.filter((i) => !isExtra(i));
  const items = clothes.length ? clothes : outfit.items;
  const named = (labels ?? true) && width >= 60;
  return (
    <ul
      aria-label="코디 구성"
      className={cx("grid gap-2", className)}
      style={{ gridTemplateColumns: `repeat(${items.length}, ${width}px)` }}
    >
      {items.map((i) => (
        <li key={i.id} className="min-w-0">
          <div className="aspect-[3/4]">
            <ItemThumb src={i.image_url} alt={i.name} subcategory={i.subcategory} color={i.color} rounded="rounded-none" fill />
          </div>
          {named && (
            <span aria-hidden className="clamp-2 mt-1.5 text-xs leading-[1.4] text-muted">
              {i.name}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** "소품 · 블랙 숄더백, 실버 목걸이": the bag / accessory added to the outfit, if any. */
export function AccessoryLine({ outfit, className }: { outfit: OutfitCard; className?: string }) {
  const extras = outfit.items.filter(isExtra);
  if (!extras.length) return null;
  return (
    <p className={cx("text-[13px] text-muted", className)}>
      <span className="font-semibold">소품</span> · {extras.map((i) => i.name).join(", ")}
    </p>
  );
}

/** Compact card for the chat result panel. */
export function CompactOutfitCard({ outfit, onChange }: { outfit: OutfitCard; onChange?: (o: OutfitCard) => void }) {
  return (
    <article className="flex flex-col gap-2 rounded-[2px] border border-line bg-surface p-3">
      <OutfitThumbs outfit={outfit} />
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="clamp-2 text-[13px] font-semibold">
            {outfit.rank} · {outfit.title}
          </h3>
          {outfit.reasons[0] && <p className="clamp-2 text-xs text-muted">{outfit.reasons[0]}</p>}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <ScoreText score={outfit.score} />
          <FavoriteButton outfit={outfit} onChange={onChange} />
        </div>
      </div>
    </article>
  );
}

export function ScoreText({ score, large }: { score: number; large?: boolean }) {
  return (
    <span
      className={cx("font-bold tracking-[-0.03em] text-ink tabular-nums", large ? "text-2xl" : "text-[15px]")}
      aria-label={`점수 ${Math.round(score)}점`}
    >
      {Math.round(score)}
    </span>
  );
}

/** Big score on the right of a look: "86" with "점" under it. */
export function ScoreBig({ score, size = 40 }: { score: number; size?: number }) {
  return (
    <p className="text-right leading-none font-bold tracking-[-0.03em] tabular-nums">
      <span className="sr-only">점수 </span>
      <span style={{ fontSize: size }}>{Math.round(score)}</span>
      <span className="mt-1.5 block text-xs font-semibold tracking-normal text-muted">
        점
      </span>
    </p>
  );
}

export function ScoreBreakdown({ outfit }: { outfit: OutfitCard }) {
  const d = outfit.score_detail;
  const rows: [string, number][] = [
    ["스타일 일치", d.style],
    ["조화", d.harmony],
    ["상황", d.situation],
    ["개인 선호", d.preference],
  ];
  return (
    <dl className="grid grid-cols-4 gap-3 text-xs text-muted">
      {rows.map(([k, v]) => (
        <div key={k} className="flex flex-col gap-[5px]">
          <div className="flex items-baseline gap-1">
            <dt>{k}</dt>
            <dd className="tabular-nums">{Math.round(v)}</dd>
          </div>
          <span aria-hidden className="block h-[3px] bg-line">
            <span className="block h-full bg-ink" style={{ width: `${Math.max(0, Math.min(100, v))}%` }} />
          </span>
        </div>
      ))}
    </dl>
  );
}

/** Grid card for saved outfits / alternatives. */
export function OutfitGridCard({
  outfit,
  onChange,
  heading,
  showMeta,
  action,
}: {
  outfit: OutfitCard;
  onChange?: (o: OutfitCard) => void;
  heading?: string;
  showMeta?: boolean;
  /** A button for the footer, on the left of the heart (e.g. "메인으로 보기"). */
  action?: React.ReactNode;
}) {
  return (
    <article className="flex flex-col gap-2.5 rounded-[2px] border border-line bg-surface p-4">
      <OutfitThumbs outfit={outfit} />
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          {heading && <p className="text-xs font-bold text-muted">{heading}</p>}
          <h3 className="text-[15px] font-bold">{outfit.title}</h3>
          {outfit.reasons[0] && <p className="clamp-2 text-[13px] text-muted">{outfit.reasons[0]}</p>}
        </div>
        <ScoreText score={outfit.score} />
      </div>
      <div className="flex items-center justify-between gap-2 text-xs text-muted">
        {action ?? <span>{showMeta && [outfit.occasion, outfit.target_date].filter(Boolean).join(" · ")}</span>}
        <FavoriteButton outfit={outfit} onChange={onChange} />
      </div>
    </article>
  );
}

export function MissingNotice({ missing, count }: { missing?: MissingCategory[]; count: number }) {
  // Fewer than three cards with nothing short in the closet means a filter (weather, exclusions, 추구미)
  // narrowed it: the message says which. Blaming the closet there sent users to add clothes for nothing.
  if (!missing?.length && count > 0) return null;
  const text = (missing ?? [])
    .filter((m) => m.have < m.need)
    .map((m) => `${label("category", m.category)} ${m.need - m.have}벌 더`)
    .join(", ");
  return (
    <Banner>
      {count === 0 ? "지금 옷장으로는 코디를 만들 수 없어요." : `옷장이 부족해서 ${count}개만 만들었어요.`}
      {text && <> {text} 등록하면 더 다양하게 골라드릴게요.</>}
      <span className="block text-xs opacity-80">최소 권장: 상의 5 · 하의 3 · 신발 2</span>
    </Banner>
  );
}
