"use client";

import { useCallback, useEffect, useState } from "react";
import { AccessoryLine, FavoriteButton, OutfitPieces } from "@/components/OutfitCards";
import { TryOnButton } from "@/components/TryOn";
import { ButtonLink, Chip, EmptyState, ErrorState, PageHeader, Select, pageCls } from "@/components/ui";
import { errorMessage, listOutfits } from "@/lib/api";
import { shortDate } from "@/lib/format";
import type { OutfitCard } from "@/lib/types";

type Sort = "recent" | "score";
const SORTS: { code: Sort; label: string }[] = [
  { code: "recent", label: "최근순" },
  { code: "score", label: "점수순" },
];

const sorted = (list: OutfitCard[], sort: Sort) =>
  [...list].sort((a, b) => (sort === "score" ? b.score - a.score : b.created_at.localeCompare(a.created_at)));

/** How many outfits each occasion has, counted from the unfiltered list. */
const countByOccasion = (list: OutfitCard[]) =>
  list.reduce<Record<string, number>>((acc, o) => {
    if (o.occasion) acc[o.occasion] = (acc[o.occasion] ?? 0) + 1;
    return acc;
  }, {});

export default function SavedPage() {
  const [outfits, setOutfits] = useState<OutfitCard[] | null>(null);
  const [occasions, setOccasions] = useState<string[]>([]);
  const [counts, setCounts] = useState<{ total: number; by: Record<string, number> } | null>(null);
  const [occasion, setOccasion] = useState<string>("");
  const [sort, setSort] = useState<Sort>("recent");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (occ: string) => {
    setError(null);
    setOutfits(null);
    try {
      const r = await listOutfits({ favorite: true, occasion: occ || undefined });
      setOutfits(r.outfits);
      if (!occ) {
        setOccasions(r.occasions);
        setCounts({ total: r.outfits.length, by: countByOccasion(r.outfits) });
      }
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch when the filter changes
    void load(occasion);
  }, [load, occasion]);

  // Unfavoriting removes the row right away (spec F08: 즉시 반영).
  const onChange = (o: OutfitCard) => {
    if (o.is_favorite) return;
    setOutfits((list) => list?.filter((x) => x.id !== o.id) ?? null);
    setCounts((c) =>
      c && {
        total: Math.max(0, c.total - 1),
        by: o.occasion ? { ...c.by, [o.occasion]: Math.max(0, (c.by[o.occasion] ?? 1) - 1) } : c.by,
      },
    );
  };

  const count = (n: number | undefined) => (n ? <small className="text-xs font-semibold opacity-60">{n}</small> : null);

  return (
    <div className={pageCls}>
      <PageHeader
        title="저장한 코디"
        sub={outfits ? `${outfits.length}개` : undefined}
        right={
          <Select
            ariaLabel="정렬"
            className="!h-9 !min-h-9 !w-[150px] !pl-3 !text-sm"
            value={sort}
            onChange={(v) => setSort(v as Sort)}
            options={SORTS}
          />
        }
      />
      {occasions.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="상황 필터">
          <Chip on={!occasion} onClick={() => setOccasion("")}>
            전체 {count(counts?.total)}
          </Chip>
          {occasions.map((o) => (
            <Chip key={o} on={occasion === o} onClick={() => setOccasion(o)}>
              {o} {count(counts?.by[o])}
            </Chip>
          ))}
        </div>
      )}
      {error ? (
        <ErrorState message={error} onRetry={() => load(occasion)} />
      ) : !outfits ? (
        <div className="border-t border-ink" aria-busy>
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-7 border-b border-line py-5" aria-hidden>
              <div className="grid grid-cols-4 gap-2">
                {Array.from({ length: 4 }).map((_, k) => (
                  <div key={k} className="skeleton aspect-[3/4] w-24" />
                ))}
              </div>
              <div className="flex flex-col gap-2">
                <div className="skeleton h-3 w-24" />
                <div className="skeleton h-5 w-2/5" />
                <div className="skeleton h-4 w-1/2" />
              </div>
              <div className="skeleton size-10" />
            </div>
          ))}
        </div>
      ) : outfits.length === 0 ? (
        <EmptyState
          title={occasion ? `‘${occasion}’ 코디 없음` : "저장한 코디 없음"}
          description="코디의 ♥를 누르면 여기에 모여요. 저장한 코디는 다음 추천에 반영돼요."
          action={<ButtonLink href="/today">오늘의 코디</ButtonLink>}
        />
      ) : (
        <ul className="border-t border-ink">
          {sorted(outfits, sort).map((o) => {
            const meta = [o.occasion, shortDate(o.target_date ?? o.created_at)].filter(Boolean).join(" · ");
            return (
              <li key={o.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-7 border-b border-line py-5">
                <OutfitPieces outfit={o} width={96} />
                <div className="flex flex-col gap-1.5">
                  {meta && <span className="text-xs font-semibold text-muted">{meta}</span>}
                  <h3 className="text-[17px] font-bold">{o.title}</h3>
                  {o.reasons[0] && <p className="text-sm text-muted">{o.reasons[0]}</p>}
                  <AccessoryLine outfit={o} />
                </div>
                <div className="flex items-center gap-2">
                  <TryOnButton outfit={o} />
                  <FavoriteButton outfit={o} onChange={onChange} kind="icon" />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
