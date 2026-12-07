"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ImportModal } from "@/components/closet/ImportModal";
import { ItemEditModal } from "@/components/closet/ItemEditModal";
import { TagReviewPanel } from "@/components/closet/TagReviewPanel";
import { MAX_FILES, useUploadQueue } from "@/components/closet/useUploadQueue";
import { ItemThumb } from "@/components/ItemThumb";
import { useAuth } from "@/components/providers/AuthProvider";
import { Button, Chip, EmptyState, ErrorState, PageHeader, pageCls, toggleIn } from "@/components/ui";
import { errorMessage, listItems } from "@/lib/api";
import { readImportHash, takePendingImport } from "@/lib/bookmarklet";
import { cx, shortDate } from "@/lib/format";
import { CATEGORIES, COLORS, SEASONS, colorHex, label, labels } from "@/lib/taxonomy";
import type { Category, ImportedProduct, Item, ItemCounts } from "@/lib/types";

/* ───────── view mode (크게 / 작게 / 목록), kept in localStorage ───────── */

type View = "big" | "small" | "list";
const VIEW_KEY = "fitme.closet.view";
const VIEWS: { v: View; label: string; d: string }[] = [
  { v: "big", label: "크게 보기", d: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" },
  {
    v: "small",
    label: "작게 보기",
    d: "M4 4h4v4H4zM10 4h4v4h-4zM16 4h4v4h-4zM4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4zM4 16h4v4H4zM10 16h4v4h-4zM16 16h4v4h-4z",
  },
  { v: "list", label: "목록으로 보기", d: "M4 6h3M4 12h3M4 18h3M10 6h10M10 12h10M10 18h10" },
];
const viewListeners = new Set<() => void>();
function readView(): View {
  try {
    const v = window.localStorage.getItem(VIEW_KEY);
    return v === "small" || v === "list" ? v : "big";
  } catch {
    return "big";
  }
}
function writeView(v: View) {
  try {
    window.localStorage.setItem(VIEW_KEY, v);
  } catch {
    // Private mode: the choice just lasts for this visit.
  }
  viewListeners.forEach((l) => l());
}
function subscribeView(l: () => void) {
  viewListeners.add(l);
  window.addEventListener("storage", l);
  return () => {
    viewListeners.delete(l);
    window.removeEventListener("storage", l);
  };
}
function useView(): View {
  return useSyncExternalStore(subscribeView, readView, () => "big");
}

/** How many items a shelf shows before '전체 보기' (about one row). */
const SHELF_LIMIT: Record<View, number> = { big: 5, small: 8, list: 5 };

function Icon({ d, size = 20 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}
const ICON_LINK = "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1";
const ICON_PLUS = "M12 5v14M5 12h14";
const ICON_MORE = "M9 6l6 6-6 6";

function ViewToggle({ view }: { view: View }) {
  return (
    <div role="group" aria-label="보기 방식" className="inline-flex shrink-0 rounded-[2px] border border-[#dadada] dark:border-line-strong">
      {VIEWS.map((o, i) => (
        <button
          key={o.v}
          type="button"
          aria-pressed={view === o.v}
          aria-label={o.label}
          title={o.label}
          onClick={() => writeView(o.v)}
          className={cx(
            "grid h-9 w-10 place-items-center",
            i > 0 && "border-l border-[#dadada] dark:border-line-strong",
            view === o.v ? "bg-ink text-bg" : "bg-surface text-[#9a9a9a] hover:text-ink",
          )}
        >
          <Icon d={o.d} />
        </button>
      ))}
    </div>
  );
}

/* ───────── item views ───────── */

function metaLine(i: Item) {
  return `${label("category", i.category)}${i.fit && i.fit !== "none" ? ` · ${label("fit", i.fit)}` : ""}`;
}

function Items({ list, view, onOpen }: { list: Item[]; view: View; onOpen: (i: Item) => void }) {
  if (view === "list") {
    return (
      <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="text-left text-xs font-semibold text-muted">
            <th scope="col" className="w-20 border-b border-ink px-3 py-2.5 font-semibold">
              사진
            </th>
            <th scope="col" className="border-b border-ink px-3 py-2.5 font-semibold">
              이름
            </th>
            <th scope="col" className="border-b border-ink px-3 py-2.5 font-semibold whitespace-nowrap">
              카테고리
            </th>
            <th scope="col" className="border-b border-ink px-3 py-2.5 font-semibold">
              핏
            </th>
            <th scope="col" className="border-b border-ink px-3 py-2.5 font-semibold">
              색
            </th>
            <th scope="col" className="border-b border-ink px-3 py-2.5 font-semibold">
              계절
            </th>
            <th scope="col" className="border-b border-ink px-3 py-2.5 font-semibold">
              등록
            </th>
            <th scope="col" className="w-12 border-b border-ink px-3 py-2.5">
              <span className="sr-only">상세</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {list.map((i) => (
            <tr key={i.id} onClick={() => onOpen(i)} className={cx("cursor-pointer hover:bg-fill", !i.is_active && "text-muted")}>
              <td className="border-b border-line px-3 py-2.5 align-middle">
                <ItemThumb src={i.image_url} alt="" subcategory={i.subcategory} color={i.color} aspect="portrait" className={cx("!w-14", !i.is_active && "opacity-60")} />
              </td>
              <td className="border-b border-line px-3 py-2.5 align-middle font-semibold">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpen(i);
                  }}
                  className="clamp-2 text-left"
                >
                  {i.name}
                </button>
                {!i.is_active && <span className="block text-xs font-semibold text-muted">보관</span>}
              </td>
              <td className="border-b border-line px-3 py-2.5 align-middle whitespace-nowrap">{label("category", i.category)}</td>
              <td className="border-b border-line px-3 py-2.5 align-middle whitespace-nowrap">
                {i.fit && i.fit !== "none" ? label("fit", i.fit) : "—"}
              </td>
              <td className="border-b border-line px-3 py-2.5 align-middle whitespace-nowrap">
                <span aria-hidden className="mr-1.5 inline-block size-2.5 rounded-full border border-black/15 align-[-1px]" style={{ background: colorHex(i.color) }} />
                {label("color", i.color)}
              </td>
              <td className="border-b border-line px-3 py-2.5 align-middle whitespace-nowrap">{labels("season", i.seasons).join("·") || "—"}</td>
              <td className="border-b border-line px-3 py-2.5 align-middle whitespace-nowrap text-muted">{shortDate(i.created_at)}</td>
              <td className="border-b border-line px-1 py-2.5 align-middle">
                <Link
                  href={`/closet/${encodeURIComponent(i.id)}`}
                  onClick={(e) => e.stopPropagation()}
                  aria-label={`${i.name} 상세 보기`}
                  title="상세 보기"
                  className="grid size-10 place-items-center text-ink hover:bg-fill"
                >
                  <Icon d={ICON_MORE} size={18} />
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    );
  }

  if (view === "small") {
    return (
      <ul className="grid grid-cols-3 gap-x-2.5 gap-y-5 @lg:grid-cols-4 @2xl:grid-cols-5 @3xl:grid-cols-6 @5xl:grid-cols-8">
        {list.map((i) => (
          <li key={i.id} className="min-w-0">
            <button type="button" onClick={() => onOpen(i)} className="flex w-full flex-col text-left">
              <ItemThumb src={i.image_url} alt="" subcategory={i.subcategory} color={i.color} className={cx("w-full", !i.is_active && "opacity-60")} />
              <span className="clamp-2 mt-2 text-[13px] leading-[1.4] font-medium text-ink">{i.name}</span>
            </button>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-8 @lg:grid-cols-3 @3xl:grid-cols-4 @5xl:grid-cols-5">
      {list.map((i) => (
        <li key={i.id} className="min-w-0">
          <button type="button" onClick={() => onOpen(i)} className="flex w-full flex-col text-left">
            <ItemThumb src={i.image_url} alt="" subcategory={i.subcategory} color={i.color} aspect="portrait" className={cx(!i.is_active && "opacity-60")} />
            <span className="clamp-2 mt-2.5 text-sm leading-[1.4] font-semibold text-ink">{i.name}</span>
            <span className="mt-0.5 text-[13px] text-muted">
              {metaLine(i)}
              {!i.is_active ? " · 보관" : ""}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Skeleton({ view }: { view: View }) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-8 @lg:grid-cols-3 @3xl:grid-cols-4 @5xl:grid-cols-5" aria-busy>
      {Array.from({ length: 10 }).map((_, i) => (
        <div key={i} className="flex flex-col gap-2">
          <div className={cx("skeleton", view === "small" ? "aspect-square" : "aspect-[3/4]")} />
          <div className="skeleton h-3 w-3/4" />
        </div>
      ))}
    </div>
  );
}

/* ───────── page ───────── */

export default function ClosetPage() {
  const { refreshMe } = useAuth();
  const view = useView();
  const [items, setItems] = useState<Item[] | null>(null);
  const [counts, setCounts] = useState<ItemCounts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<Category | "all">("all");
  const [colors, setColors] = useState<string[]>([]);
  const [seasons, setSeasons] = useState<string[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [moreFilters, setMoreFilters] = useState(false);
  const [editing, setEditing] = useState<Item | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [handedOver, setHandedOver] = useState<ImportedProduct | null>(null);

  // 'FITME에 담기' bookmarklet hand-off: /closet#import=… (feedback #20). Read once, then drop the hash.
  useEffect(() => {
    const read = () => {
      let p: ImportedProduct | null;
      if (window.location.hash.startsWith("#import=")) {
        p = readImportHash(window.location.hash);
        history.replaceState(null, "", window.location.pathname + window.location.search);
      } else {
        p = takePendingImport();
      }
      if (p) {
        setHandedOver(p);
        setImportOpen(true);
      }
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  // Load the whole closet once and filter on the client: instant for 200 items (spec F03 < 1s).
  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await listItems({ active: "all" });
      setItems(r.items);
      setCounts(r.counts);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load
    void load();
  }, [load]);

  const onSaved = useCallback(
    (item: Item) => {
      setItems((list) => (list ? [item, ...list] : [item]));
      setCounts((c) =>
        c ? { ...c, all: c.all + 1, [item.category]: c[item.category] + 1 } : c,
      );
      void refreshMe();
    },
    [refreshMe],
  );
  const queue = useUploadQueue(onSaved);

  const pick = (files: FileList | null) => {
    if (!files?.length) return;
    queue.addFiles(files);
    setPanelOpen(true);
  };

  const visible = useMemo(() => {
    if (!items) return [];
    return items.filter(
      (i) =>
        (showArchived ? !i.is_active : i.is_active) &&
        (category === "all" || i.category === category) &&
        (!colors.length || colors.includes(i.color)) &&
        (!seasons.length || i.seasons.some((s) => seasons.includes(s))),
    );
  }, [items, category, colors, seasons, showArchived]);

  // '전체' shows one shelf per category, each about a row long.
  const shelves = useMemo(
    () =>
      CATEGORIES.map((c) => ({ code: c.code, label: c.label, list: visible.filter((i) => i.category === c.code) })).filter(
        (s) => s.list.length > 0,
      ),
    [visible],
  );

  const replace = (updated: Item) => {
    setItems((list) => list?.map((i) => (i.id === updated.id ? updated : i)) ?? null);
    void load();
    void refreshMe();
  };
  const removed = (id: string) => {
    setItems((list) => list?.filter((i) => i.id !== id) ?? null);
    void load();
    void refreshMe();
  };

  const filtersActive = colors.length > 0 || seasons.length > 0;
  const count = (n: number | undefined) => (n === undefined ? null : <small className="text-xs font-semibold opacity-60">{n}</small>);

  return (
    <div className={cx("grid min-h-full", panelOpen && "grid-cols-[minmax(0,1fr)_400px]")}>
      <div className="relative min-w-0">
        <div className={cx(pageCls, "@container")}>
          <PageHeader
            title="옷장"
            sub={counts ? `${counts.all}벌` : undefined}
            right={
              <>
                <Button variant="ghost" onClick={() => setImportOpen(true)} title="쇼핑몰 상품 페이지 주소로 사진과 옵션을 가져와요">
                  <Icon d={ICON_LINK} />
                  쇼핑몰 주소로 가져오기
                </Button>
                {/* One button for one or many photos: the two were easy to confuse (feedback #17). */}
                <Button onClick={() => fileRef.current?.click()} title={`사진을 한 번에 ${MAX_FILES}장까지 고를 수 있어요`}>
                  <Icon d={ICON_PLUS} />옷 등록
                </Button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  multiple
                  hidden
                  aria-label="옷 사진 고르기 (여러 장 가능)"
                  onChange={(e) => {
                    pick(e.target.files);
                    e.target.value = "";
                  }}
                />
              </>
            }
          />

          <div className="flex flex-col gap-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="카테고리">
                <Chip on={category === "all"} onClick={() => setCategory("all")}>
                  전체 {count(counts?.all)}
                </Chip>
                {CATEGORIES.map((c) => (
                  <Chip key={c.code} on={category === c.code} onClick={() => setCategory(c.code)}>
                    {c.label} {count(counts?.[c.code])}
                  </Chip>
                ))}
                <span className="mx-1 h-5 w-px bg-line" aria-hidden />
                <Chip on={moreFilters || filtersActive} onClick={() => setMoreFilters((v) => !v)}>
                  색·계절{filtersActive ? <small className="text-xs font-semibold opacity-60">{colors.length + seasons.length}</small> : null}
                </Chip>
                <Chip on={showArchived} onClick={() => setShowArchived((v) => !v)} title="보관한 옷은 코디 추천에서 빠져요">
                  보관 {count(counts?.archived)}
                </Chip>
              </div>
              <ViewToggle view={view} />
            </div>

            {moreFilters && (
              <div className="flex flex-col gap-3 border-y border-line py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-12 text-[13px] font-bold">계절</span>
                  {SEASONS.map((s) => (
                    <Chip key={s.code} on={seasons.includes(s.code)} onClick={() => setSeasons((v) => toggleIn(v, s.code))}>
                      {s.label}
                    </Chip>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-12 text-[13px] font-bold">색</span>
                  {COLORS.map((c) => (
                    <Chip key={c.code} on={colors.includes(c.code)} onClick={() => setColors((v) => toggleIn(v, c.code))}>
                      <span aria-hidden className="inline-block size-2.5 rounded-full border border-black/15" style={{ background: c.hex }} />
                      {c.label}
                    </Chip>
                  ))}
                </div>
                {filtersActive && (
                  <div>
                    <Button
                      variant="subtle"
                      size="sm"
                      onClick={() => {
                        setColors([]);
                        setSeasons([]);
                      }}
                    >
                      필터 지우기
                    </Button>
                  </div>
                )}
              </div>
            )}
            {showArchived && (
              // What 보관 does was unclear (feedback #11).
              <p className="text-[13px] text-muted">
                보관한 옷은 옷장에 남지만 코디 추천에서 빠져요. 다시 추천받으려면 옷을 눌러 &lsquo;보관 해제&rsquo;를 고르세요.
              </p>
            )}
          </div>

          {error ? (
            <ErrorState message={error} onRetry={load} />
          ) : !items ? (
            <Skeleton view={view} />
          ) : items.length === 0 ? (
            <EmptyState
              title="옷을 등록하면 코디를 받을 수 있어요"
              description={`사진을 한 번에 ${MAX_FILES}장까지 올릴 수 있어요. 최소 권장: 상의 5 · 하의 3 · 신발 2`}
              action={<Button onClick={() => fileRef.current?.click()}>옷 사진 올리기</Button>}
            />
          ) : visible.length === 0 ? (
            <EmptyState
              title={showArchived ? "보관한 옷이 없어요" : "조건에 맞는 옷이 없어요"}
              description={showArchived ? "철 지난 옷이나 당분간 안 입을 옷을 보관하면 추천에서 빠져요." : "필터를 바꿔 보세요."}
            />
          ) : category === "all" ? (
            <div className="flex flex-col gap-6">
              {shelves.map((s, k) => (
                <section key={s.code} aria-labelledby={`shelf-${s.code}`} className={cx("flex flex-col gap-3", k > 0 && "border-t border-line pt-6")}>
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 id={`shelf-${s.code}`} className="text-[17px] font-bold tracking-[-0.02em]">
                      {s.label} <span className="ml-1 text-sm font-medium tracking-normal text-muted">{s.list.length}</span>
                    </h2>
                    <button
                      type="button"
                      onClick={() => setCategory(s.code)}
                      className="text-[13px] font-semibold text-muted hover:text-ink"
                      aria-label={`${s.label} 전체 보기`}
                    >
                      전체 보기
                    </button>
                  </div>
                  <Items list={s.list.slice(0, SHELF_LIMIT[view])} view={view} onOpen={setEditing} />
                </section>
              ))}
            </div>
          ) : (
            <Items list={visible} view={view} onOpen={setEditing} />
          )}
        </div>
        {/* Option A: the closet stays in view, dimmed, while the review panel is open. */}
        {panelOpen && <div aria-hidden className="pointer-events-none absolute inset-0 bg-bg/55" />}
      </div>

      {panelOpen && (
        <div className="sticky top-0 h-[calc(100dvh-4rem)] self-start overflow-y-auto border-l border-line bg-surface p-6">
          <TagReviewPanel queue={queue} onClose={() => setPanelOpen(false)} />
        </div>
      )}

      <ImportModal
        open={importOpen}
        initial={handedOver}
        onClose={() => setImportOpen(false)}
        onPicked={(file, prefill, photos) => {
          queue.addFiles([file], prefill, photos);
          setPanelOpen(true);
        }}
      />
      <ItemEditModal item={editing} onClose={() => setEditing(null)} onChanged={replace} onDeleted={removed} />
    </div>
  );
}
