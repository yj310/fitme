"use client";

import { useEffect, useState } from "react";
import { ApiError, errorMessage, importImage, importPage } from "@/lib/api";
import { bookmarkletHref } from "@/lib/bookmarklet";
import { cx } from "@/lib/format";
import { colorFromOption } from "@/lib/taxonomy";
import type { ImportedProduct, Measurements, PhotoRole, SizeTable } from "@/lib/types";
import { Banner, Button, Chip, Modal, TextInput } from "../ui";
import type { ImportPrefill } from "./useUploadQueue";

/**
 * 'Add from a shopping link' (feedback #20): paste a product URL → pick the photo of the option you
 * bought (and its size/colour) → the photo joins the normal upload + AI tag review with brand, size and
 * the product name already filled in. Shops that refuse our server use the 'FITME에 담기' bookmarklet,
 * which hands the product over as `initial`.
 */
export function ImportModal({
  open,
  initial,
  onClose,
  onPicked,
}: {
  open: boolean;
  initial: ImportedProduct | null;
  onClose: () => void;
  onPicked: (file: File, prefill: ImportPrefill, photos: PickedPhotos) => void;
}) {
  const [url, setUrl] = useState(initial?.url ?? "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [product, setProduct] = useState<ImportedProduct | null>(initial);
  // Picked photos in the order chosen; the first one not marked '다른 색' is the main photo.
  const [picked, setPicked] = useState<Picked[]>([]);
  const [options, setOptions] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState(false);

  // A new hand-off from the bookmarklet replaces whatever was open.
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setProduct(initial);
    if (initial) setUrl(initial.url);
    setPicked([]);
    setOptions({});
    setError(null);
  }

  const reset = () => {
    setProduct(null);
    setPicked([]);
    setOptions({});
    setError(null);
  };

  const read = async () => {
    // People paste "www.29cm.co.kr/…" without the scheme: assume https.
    const typed = url.trim();
    if (!typed) return;
    const full = /^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`;
    setUrl(full);
    setLoading(true);
    setError(null);
    try {
      const p = await importPage(full);
      setProduct(p);
      setPicked([]);
      setOptions({});
    } catch (e) {
      setError({ code: e instanceof ApiError ? e.code : "", message: errorMessage(e) });
    } finally {
      setLoading(false);
    }
  };

  const photos = product ? photoChoices(product) : [];
  const main = picked.find((p) => !p.other) ?? null;

  const toggle = (url: string) =>
    setPicked((list) =>
      list.some((p) => p.url === url)
        ? list.filter((p) => p.url !== url)
        : list.length >= MAX_PICK
          ? list
          : [...list, { url, role: "product", other: false }],
    );
  const change = (url: string, patch: Partial<Picked>) =>
    setPicked((list) => list.map((p) => (p.url === url ? { ...p, ...patch } : p)));
  const makeMain = (url: string) =>
    setPicked((list) => {
      const it = list.find((p) => p.url === url);
      return it ? [{ ...it, other: false }, ...list.filter((p) => p.url !== url)] : list;
    });

  const add = async () => {
    if (!product || !main) return;
    setAdding(true);
    setError(null);
    try {
      const ordered = [main, ...picked.filter((p) => p !== main)];
      const files = await Promise.allSettled(ordered.map((p) => importImage(p.url, product.url)));
      if (files[0].status === "rejected") throw files[0].reason;
      // An extra photo the shop won't hand over is left out; the main one is required.
      const extras = ordered.slice(1).flatMap((p, i) => {
        const f = files[i + 1];
        return f.status === "fulfilled" ? [{ file: f.value, role: p.role, other_color: p.other }] : [];
      });
      const chosen = photos.find((p) => p.url === main.url);
      const size = options["사이즈"] ?? "";
      const others = Object.entries(options)
        .filter(([k]) => k !== "사이즈")
        .map(([k, v]) => `${k} ${v}`);
      const memo = [product.title, chosen?.label, ...others].filter(Boolean).join(" · ");
      // The picked colour option, else the photo's label, else the colour shops put in the name's last [ ] ("[블루/스트라이프]").
      const bracket = product.title.match(/\[([^\]]{1,30})\]\s*$/)?.[1] ?? "";
      const color =
        colorFromOption(options["색상"] ?? "") || colorFromOption(chosen?.label ?? "") || colorFromOption(bracket);
      onPicked(
        files[0].value,
        {
          brand: product.brand.slice(0, 40),
          size_label: size.slice(0, 20),
          memo: memo.slice(0, 200),
          ...(color ? { color } : {}),
        },
        {
          mainRole: main.role,
          extras,
          hint: product.title,
          measurements: measurementsFor(product.size_table, size),
          sourceUrl: product.url,
        },
      );
      reset();
      setUrl("");
      onClose();
    } catch (e) {
      setError({ code: e instanceof ApiError ? e.code : "", message: errorMessage(e) });
    } finally {
      setAdding(false);
    }
  };

  const blocked = error && ["IMPORT_BLOCKED", "IMPORT_NOTHING"].includes(error.code) && !product;

  // Before a product is read the modal holds only the address row; once it is, photos go left and
  // the options panel right (Studio White 쇼핑몰 가져오기 · 시안 4 상세 패널형).
  return (
    <Modal open={open} title="쇼핑몰 주소로 가져오기" onClose={onClose} width={product ? 1040 : 640}>
      <div className="flex flex-col gap-5">
        <form
          noValidate
          className="flex flex-col gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void read();
          }}
        >
          <label htmlFor="import-url" className="text-[13px] font-semibold text-muted">
            상품 페이지 주소
          </label>
          <div className="flex gap-2">
            <TextInput
              id="import-url"
              type="text"
              inputMode="url"
              autoComplete="off"
              placeholder="https://www.29cm.co.kr/products/…"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="min-w-0 flex-1"
            />
            <Button type="submit" loading={loading} disabled={!url.trim()}>
              불러오기
            </Button>
          </div>
          {error && !product && (
            <div className="mt-1.5">
              <Banner tone={blocked ? "warn" : "danger"}>{error.message}</Banner>
            </div>
          )}
        </form>

        {product ? (
          <div className="grid items-start gap-7 md:grid-cols-[minmax(0,1fr)_360px]">
            <div className="flex min-w-0 flex-col gap-4">
              <div className="flex items-center gap-3.5 border-b border-line pb-4">
                <span className="h-20 w-16 shrink-0 overflow-hidden bg-tile">
                  {photos[0] && (
                    // Shop photos are shown straight from the shop, with no referrer.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={photos[0].url} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-muted">
                    {product.brand ? `${product.brand} · ` : ""}
                    {product.host}
                  </p>
                  <p className="clamp-2 text-[17px] leading-snug font-bold">{product.title || "상품"}</p>
                </div>
                <Button variant="subtle" size="sm" onClick={reset}>
                  다른 주소
                </Button>
              </div>

              <section role="group" aria-labelledby="import-photos" className="@container flex min-w-0 flex-col gap-3">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <h3 id="import-photos" className="text-[15px] font-bold">
                    구매 옵션 사진 선택
                  </h3>
                  <span className="text-xs font-semibold text-muted tabular-nums">
                    {picked.length} / {MAX_PICK}장
                  </span>
                </div>
                <p className="-mt-1.5 text-xs text-muted">여러 장 선택 가능 · &lsquo;다른 색&rsquo; 사진은 핏 참고용</p>
                <div className="grid grid-cols-3 gap-x-2.5 gap-y-4 @md:grid-cols-4">
                  {photos.map((p) => {
                    const sel = picked.find((x) => x.url === p.url);
                    const isMain = main?.url === p.url;
                    const full = !sel && picked.length >= MAX_PICK;
                    return (
                      <div key={p.url} className="flex min-w-0 flex-col gap-1.5">
                        <button
                          type="button"
                          aria-pressed={!!sel}
                          aria-label={p.label || "상품 사진"}
                          aria-disabled={full || undefined}
                          onClick={() => toggle(p.url)}
                          className={cx("group relative block aspect-[3/4] overflow-hidden bg-tile", full && "cursor-not-allowed opacity-50")}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={p.url} alt="" referrerPolicy="no-referrer" loading="lazy" className="h-full w-full object-cover" />
                          <span
                            aria-hidden
                            className={cx(
                              "pointer-events-none absolute inset-0",
                              sel ? "shadow-[inset_0_0_0_2px_var(--ink)]" : "group-hover:shadow-[inset_0_0_0_1px_var(--ink)]",
                            )}
                          />
                          {sel && (
                            <span className="absolute top-0 left-0 flex h-[22px] items-center bg-accent px-2 text-[11px] font-bold text-accent-ink">
                              {isMain ? "대표" : sel.other ? "다른 색" : "같은 색"}
                            </span>
                          )}
                        </button>
                        {p.label && <span className="clamp-2 text-xs leading-snug text-muted">{p.label}</span>}
                        {sel && (
                          <div className="flex flex-col gap-1">
                            <div role="group" aria-label="사진 종류" className="flex gap-1">
                              <Mini on={sel.role === "product"} onClick={() => change(p.url, { role: "product" })}>
                                상품
                              </Mini>
                              <Mini on={sel.role === "model"} onClick={() => change(p.url, { role: "model" })}>
                                모델
                              </Mini>
                            </div>
                            {!isMain && (
                              <div className="flex gap-1">
                                <Mini on={sel.other} onClick={() => change(p.url, { other: !sel.other })}>
                                  다른 색
                                </Mini>
                                {!sel.other && <Mini onClick={() => makeMain(p.url)}>대표로</Mini>}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>

            <aside
              aria-label="옵션"
              className="flex flex-col gap-5 border-t border-line pt-5 md:sticky md:top-0 md:border-t-0 md:border-l md:pt-0 md:pl-7"
            >
              {product.outdated && (
                <div className="flex flex-col gap-2">
                  <Banner tone="warn">예전 &apos;FITME에 담기&apos; 버튼 · 실측 사이즈 미포함. 아래 새 버튼을 북마크바에 다시 끌어다 놓기</Banner>
                  <BookmarkletHelp highlight />
                </div>
              )}
              {sizeGroups(product.option_groups, product.size_table).map((g) => (
                <div key={g.name} role="group" aria-label={g.name} className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-semibold text-muted">
                    {g.name} <span className="font-medium">· 선택</span>
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {(g.name === "사이즈" ? sortSizes(g.values) : g.values).map((v) => (
                      <Chip
                        key={v}
                        on={options[g.name] === v}
                        onClick={() =>
                          setOptions((o) => {
                            const next = { ...o };
                            if (next[g.name] === v) delete next[g.name];
                            else next[g.name] = v;
                            return next;
                          })
                        }
                      >
                        {v}
                      </Chip>
                    ))}
                  </div>
                </div>
              ))}

              {product.size_table && <SizeTableView table={product.size_table} size={options["사이즈"] ?? ""} />}

              {error && <Banner tone="danger">{error.message}</Banner>}
              <div className="flex flex-wrap items-center justify-end gap-2">
                <span className={cx("mr-auto w-full text-[13px]", picked.length && !main ? "font-semibold text-warn" : "text-muted")}>
                  {picked.length && !main ? "같은 색 사진 1장 이상 필요" : "다음 단계에서 AI가 종류·색을 채워요"}
                </span>
                <Button variant="subtle" onClick={onClose}>
                  취소
                </Button>
                <Button onClick={() => void add()} loading={adding} disabled={!main}>
                  {picked.length > 1 ? `사진 ${picked.length}장으로 등록` : "이 옷 등록"}
                </Button>
              </div>
            </aside>
          </div>
        ) : (
          <BookmarkletHelp highlight={!!blocked} />
        )}
      </div>
    </Modal>
  );
}

/** 28px role toggle under a picked shop photo (상품 / 모델, 다른 색, 대표로). */
function Mini({ on, onClick, children }: { on?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on === undefined ? undefined : on}
      onClick={onClick}
      className={cx(
        "flex h-7 min-w-0 flex-1 items-center justify-center rounded-[2px] border px-1 text-xs font-semibold whitespace-nowrap",
        on ? "border-ink text-ink" : "border-[#e0e0e0] text-muted hover:border-ink hover:text-ink dark:border-line-strong",
      )}
    >
      {children}
    </button>
  );
}

const MAX_PICK = 6;

interface Picked {
  url: string;
  role: "product" | "model";
  other: boolean;
}

export interface PickedPhotos {
  mainRole: PhotoRole;
  extras: { file: File; role: PhotoRole; other_color: boolean }[];
  /** The shop's product name, passed to the AI as a hint. */
  hint?: string;
  /** The size table's numbers for the size picked (or the only size). */
  measurements?: Measurements;
  /** The product page, kept with the item. */
  sourceUrl?: string;
}

/** A shop with a size table but no size option still lets you pick the size you bought. */
function sizeGroups(groups: ImportedProduct["option_groups"], table?: SizeTable | null) {
  if (!table || table.rows.length < 2 || groups.some((g) => g.name === "사이즈")) return groups;
  return [...groups, { name: "사이즈", values: table.rows.map((r) => r.size) }];
}

const norm = (v: string) => v.replace(/\s+/g, "").toUpperCase();

/** The row for the picked size ("M", "m", "M(95)" …); a one-size table (OS, FREE) needs no pick. */
function sizeRow(table: SizeTable | null | undefined, size: string) {
  if (!table) return undefined;
  if (table.rows.length === 1) return table.rows[0];
  const want = norm(size);
  if (!want) return undefined;
  return table.rows.find((r) => norm(r.size) === want) ?? table.rows.find((r) => norm(r.size).startsWith(want));
}

function measurementsFor(table: SizeTable | null | undefined, size: string): Measurements | undefined {
  const row = sizeRow(table, size);
  if (!table || !row) return undefined;
  const values: Record<string, number> = {};
  table.columns.forEach((c, i) => {
    const v = row.values[i];
    if (v !== null && v !== undefined) values[c] = v;
  });
  return Object.keys(values).length ? { size: row.size, unit: "cm", values } : undefined;
}

function SizeTableView({ table, size }: { table: SizeTable; size: string }) {
  const row = sizeRow(table, size);
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] font-semibold text-muted">
        실측 <span className="font-medium">· cm</span>
      </span>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[13px] tabular-nums">
          <thead>
            <tr>
              <th className="border-b border-ink px-2 py-1.5 text-left font-semibold whitespace-nowrap text-muted">사이즈</th>
              {table.columns.map((c) => (
                <th key={c} className="border-b border-ink px-2 py-1.5 text-right font-semibold whitespace-nowrap text-muted">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((r) => (
              <tr key={r.size} className={cx(r === row && "bg-fill font-semibold")}>
                <td className="border-b border-line px-2 py-1.5 whitespace-nowrap">{r.size}</td>
                {r.values.map((v, i) => (
                  <td key={i} className="border-b border-line px-2 py-1.5 text-right">
                    {v ?? "–"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <span className="text-xs text-muted">{row ? `${row.size} 실측 저장` : "사이즈 선택 시 실측 저장"}</span>
    </div>
  );
}

const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "XXXL", "3XL", "4XL"];

/** Shops list sizes in stock order (230, 240, 220 …): show them small to large when we can tell. */
function sortSizes(values: string[]): string[] {
  if (values.every((v) => /^\d+(\.\d+)?$/.test(v))) return [...values].sort((a, b) => Number(a) - Number(b));
  if (values.every((v) => SIZE_ORDER.includes(v.toUpperCase())))
    return [...values].sort((a, b) => SIZE_ORDER.indexOf(a.toUpperCase()) - SIZE_ORDER.indexOf(b.toUpperCase()));
  return values;
}

function photoChoices(p: ImportedProduct): { url: string; label: string }[] {
  const out: { url: string; label: string }[] = [];
  for (const v of p.variants) if (v.image && !out.some((o) => o.url === v.image)) out.push({ url: v.image, label: v.label });
  for (const u of p.images) if (!out.some((o) => o.url === u)) out.push({ url: u, label: "" });
  return out.slice(0, 24);
}

function BookmarkletHelp({ highlight }: { highlight: boolean }) {
  // React refuses javascript: hrefs in JSX, so the link gets its href after mount.
  const [href, setHref] = useState<string | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- needs window.location, client only
    setHref(bookmarkletHref(window.location.origin));
  }, []);

  return (
    <section
      className={cx(
        "flex flex-col gap-2 border p-4 text-[13px]",
        highlight ? "border-ink bg-fill" : "border-line",
      )}
    >
      <p className="text-sm font-bold">무신사·쿠팡처럼 주소로 안 열리는 쇼핑몰</p>
      <p className="text-muted">
        아래 버튼을 브라우저 북마크바로 끌어다 놓으세요. 쇼핑몰 상품 페이지에서 그 북마크를 누르면, 보고 있는 페이지의 사진과 옵션을 FITME로 가져와요.
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2">
        <a
          ref={(el) => {
            if (el && href) el.setAttribute("href", href);
          }}
          onClick={(e) => e.preventDefault()}
          draggable
          title="북마크바로 끌어다 놓으세요"
          className="inline-flex h-9 cursor-grab items-center gap-1.5 rounded-[2px] border border-dashed border-ink bg-surface px-3.5 text-sm font-semibold text-ink"
        >
          ♥ FITME에 담기
        </a>
        <span className="text-xs text-muted">북마크바 열기 ⌘/Ctrl + Shift + B · PC 브라우저 전용</span>
      </div>
    </section>
  );
}
