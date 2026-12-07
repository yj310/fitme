"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Suspense, use, useCallback, useEffect, useState } from "react";
import { ItemEditor } from "@/components/closet/ItemEditModal";
import { ItemThumb } from "@/components/ItemThumb";
import { useAuth } from "@/components/providers/AuthProvider";
import { ButtonLink, EmptyState, ErrorState, LoadingState, pageCls } from "@/components/ui";
import { errorMessage, listItems, listOutfits } from "@/lib/api";
import { cx } from "@/lib/format";
import { label } from "@/lib/taxonomy";
import type { Item, OutfitCard } from "@/lib/types";

/** Option C: one item's own page — photos and roles, tags, and the saved outfits that use it. */
export default function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  // cacheComponents: the id is only known at request time, so reading it needs a Suspense boundary.
  return (
    <Suspense fallback={<LoadingState />}>
      <ItemDetail params={params} />
    </Suspense>
  );
}

function ItemDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { refreshMe } = useAuth();
  const [item, setItem] = useState<Item | null | undefined>(undefined); // undefined: loading, null: not found
  const [error, setError] = useState<string | null>(null);

  // There is no single-item call: load the closet list (all, archived too) and pick this one.
  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await listItems({ active: "all" });
      setItem(r.items.find((i) => i.id === id) ?? null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load
    void load();
  }, [load]);

  return (
    <div className={pageCls}>
      <nav aria-label="위치" className="text-[13px] text-muted">
        <ol className="flex flex-wrap items-center gap-1.5">
          <li>
            <Link href="/closet" className="hover:text-ink hover:underline">
              옷장
            </Link>
          </li>
          {item && (
            <>
              <li aria-hidden>›</li>
              <li>{label("category", item.category)}</li>
              <li aria-hidden>›</li>
              <li aria-current="page" className="font-semibold text-ink">
                {item.name}
              </li>
            </>
          )}
        </ol>
      </nav>

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : item === undefined ? (
        <LoadingState />
      ) : item === null ? (
        <EmptyState
          title="옷장에 없는 옷"
          description="삭제됐거나 주소가 바뀌었어요."
          action={
            <ButtonLink href="/closet" variant="ghost">
              옷장으로
            </ButtonLink>
          }
        />
      ) : (
        <>
          <ItemEditor
            key={item.id}
            item={item}
            layout="page"
            onChanged={(updated) => {
              setItem(updated);
              void refreshMe();
            }}
            onDeleted={() => {
              void refreshMe();
              router.replace("/closet");
            }}
          />
          <div className="my-4 h-px bg-line" aria-hidden />
          <UsedIn itemId={item.id} />
        </>
      )}
    </div>
  );
}

/** Saved outfits that include this item. */
function UsedIn({ itemId }: { itemId: string }) {
  const [outfits, setOutfits] = useState<OutfitCard[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await listOutfits({ favorite: true });
      setOutfits(r.outfits.filter((o) => o.items.some((i) => i.id === itemId)));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [itemId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load
    void load();
  }, [load]);

  return (
    <section aria-labelledby="used-in" className="flex flex-col gap-5">
      <div className="flex items-end justify-between gap-4">
        <h2 id="used-in" className="text-lg font-bold tracking-[-0.02em]">
          이 옷으로 만든 코디
          {outfits && outfits.length > 0 && <span className="ml-2 text-[15px] font-medium tracking-normal text-muted">{outfits.length}</span>}
        </h2>
        <Link href="/saved" className="text-xs font-semibold text-muted hover:text-ink">
          전체 보기
        </Link>
      </div>
      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !outfits ? (
        <LoadingState />
      ) : outfits.length === 0 ? (
        <p className="text-sm text-muted">이 옷이 들어간 저장한 코디 없음</p>
      ) : (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-7 md:grid-cols-3 lg:grid-cols-4">
          {outfits.map((o) => {
            const pieces = o.items.slice(0, 4);
            return (
              <li key={o.id} className="flex min-w-0 flex-col gap-2.5">
                <div className="grid aspect-square grid-cols-2 grid-rows-2 gap-0.5">
                  {pieces.map((p) => (
                    <ItemThumb
                      key={p.id}
                      src={p.image_url}
                      alt={p.name}
                      subcategory={p.subcategory}
                      color={p.color}
                      fill
                      className={cx(p.id === itemId && "outline-2 -outline-offset-2 outline-ink")}
                    />
                  ))}
                </div>
                <div className="flex flex-col gap-0.5">
                  {o.occasion && <span className="text-xs font-semibold text-muted">{o.occasion}</span>}
                  <h3 className="clamp-2 text-[15px] leading-[1.35] font-bold">{o.title}</h3>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
