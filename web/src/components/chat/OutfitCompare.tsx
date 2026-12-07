"use client";

import { useState } from "react";
import { ItemThumb } from "@/components/ItemThumb";
import { MissingNotice } from "@/components/OutfitCards";
import { buttonCls } from "@/components/ui";
import { errorMessage, setFavorite } from "@/lib/api";
import { cx } from "@/lib/format";
import type { OutfitCard, OutfitsEvent } from "@/lib/types";

function HeartIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z" />
    </svg>
  );
}

/** Full-width 36px save toggle for a comparison card (same API as FavoriteButton). */
function SaveButton({ outfit, onChange }: { outfit: OutfitCard; onChange?: (o: OutfitCard) => void }) {
  const [on, setOn] = useState(outfit.is_favorite);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Keep in sync when the parent passes a new outfit or the agent saves it ("favorite" event).
  const [seen, setSeen] = useState({ id: outfit.id, fav: outfit.is_favorite });
  if (seen.id !== outfit.id || seen.fav !== outfit.is_favorite) {
    setSeen({ id: outfit.id, fav: outfit.is_favorite });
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

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        aria-pressed={on}
        aria-label={on ? `${outfit.rank}번 코디 저장 해제` : `${outfit.rank}번 코디 저장`}
        onClick={() => void toggle()}
        disabled={busy}
        aria-busy={busy || undefined}
        className={cx(buttonCls(on ? "primary" : "ghost", "sm"), "w-full")}
      >
        <HeartIcon filled={on} />
        {on ? "저장됨" : "저장"}
      </button>
      {error && <span className="text-xs text-danger">{error}</span>}
    </div>
  );
}

/** One of the three side-by-side cards: rank and score, 2×2 photos, title, first reason, save. */
function CompareCard({ outfit, onChange }: { outfit: OutfitCard; onChange?: (o: OutfitCard) => void }) {
  const items = outfit.items.slice(0, 4);
  return (
    <article className="flex min-w-0 flex-col gap-2.5 border border-line p-3" aria-label={`${outfit.rank}번 코디`}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-bold tracking-[0.04em] text-muted">{outfit.rank}</span>
        <b className="text-[15px] font-bold" aria-label={`점수 ${Math.round(outfit.score)}점`}>
          {Math.round(outfit.score)}
        </b>
      </div>
      {/* Tiny thumbnails: photos only, names stay in the alt text. */}
      <div className="grid grid-cols-2 gap-1">
        {items.map((i) => (
          <ItemThumb key={i.id} src={i.image_url} alt={i.name} subcategory={i.subcategory} color={i.color} rounded="rounded-none" />
        ))}
      </div>
      <h3 className="clamp-2 text-sm leading-[1.35] font-bold">{outfit.title}</h3>
      {outfit.reasons[0] && <p className="clamp-2 text-[13px] leading-[1.45] text-muted">{outfit.reasons[0]}</p>}
      <div className="mt-auto">
        <SaveButton outfit={outfit} onChange={onChange} />
      </div>
    </article>
  );
}

/** Chat result in the comparison layout: a caption line, then the outfits as 3 cards side by side. */
export function OutfitCompare({ result, onChange }: { result: OutfitsEvent; onChange?: (o: OutfitCard) => void }) {
  return (
    <section className="flex flex-col gap-2.5" aria-label="추천 코디">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <h2 className="text-[15px] font-bold">{result.title}</h2>
        <span className="text-xs font-semibold text-muted">
          v{result.version}
          {result.label ? ` · ${result.label}` : ""}
        </span>
      </div>
      <MissingNotice missing={result.missing} count={result.outfits.length} />
      {result.outfits.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          {result.outfits.map((o) => (
            <CompareCard key={o.id} outfit={o} onChange={onChange} />
          ))}
        </div>
      )}
      {result.outfits.length > 0 && <p className="text-xs text-muted">점수 = 스타일 일치 · 조화 · 상황 · 개인 선호</p>}
    </section>
  );
}
