"use client";

import { useEffect, useState } from "react";
import { ApiError, errorMessage, importImage, importPage } from "@/lib/api";
import { bookmarkletHref } from "@/lib/bookmarklet";
import { cx } from "@/lib/format";
import { colorFromOption } from "@/lib/taxonomy";
import type { ImportedProduct, PhotoRole } from "@/lib/types";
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
  const [url, setUrl] = useState("");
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
        { mainRole: main.role, extras, hint: product.title },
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

  return (
    <Modal open={open} title="쇼핑몰 주소로 가져오기" onClose={onClose} width={640}>
      <div className="flex flex-col gap-4">
        {!product ? (
          <form
            noValidate
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void read();
            }}
          >
            <label htmlFor="import-url" className="text-[13px] font-medium text-muted">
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
            {error && <Banner tone={blocked ? "warn" : "danger"}>{error.message}</Banner>}
          </form>
        ) : (
          <>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-muted">
                  {product.brand ? `${product.brand} · ` : ""}
                  {product.host}
                </p>
                <p className="font-semibold">{product.title || "상품"}</p>
              </div>
              <Button variant="subtle" className="shrink-0" onClick={reset}>
                다른 주소
              </Button>
            </div>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-[13px] font-medium">산 옵션의 사진을 골라 주세요</legend>
              <p className="-mt-1 text-xs text-muted">
                여러 장 골라도 돼요(최대 {MAX_PICK}장). 색이 다른 사진은 &lsquo;다른 색&rsquo;으로 표시하면 핏 참고로만 써요.
              </p>
              <div className="grid grid-cols-4 gap-2">
                {photos.map((p) => {
                  const sel = picked.find((x) => x.url === p.url);
                  const isMain = main?.url === p.url;
                  return (
                    <div key={p.url} className="flex flex-col gap-1">
                      <button
                        type="button"
                        aria-pressed={!!sel}
                        aria-label={p.label || "상품 사진"}
                        onClick={() => toggle(p.url)}
                        className={cx(
                          "relative flex flex-col gap-1 rounded-[10px] border-2 p-1 text-left text-[11.5px]",
                          sel ? "border-accent" : "border-transparent hover:border-line-strong",
                        )}
                      >
                        <span className="block aspect-square overflow-hidden rounded-[8px] bg-tile">
                          {/* Shop photos are shown straight from the shop, with no referrer. */}
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={p.url} alt="" referrerPolicy="no-referrer" loading="lazy" className="h-full w-full object-cover" />
                        </span>
                        {sel && (
                          <span className="absolute left-2 top-2 rounded bg-accent px-1.5 py-px text-[10.5px] font-semibold text-accent-ink">
                            {isMain ? "대표" : sel.other ? "다른 색" : "같은 색"}
                          </span>
                        )}
                        {p.label && <span className="truncate px-0.5">{p.label}</span>}
                      </button>
                      {sel && (
                        <div className="flex flex-wrap items-center gap-1 px-0.5">
                          <Chip on={sel.role === "product"} onClick={() => change(p.url, { role: "product" })} className="!px-2 !py-0.5 !text-[11px]">
                            상품
                          </Chip>
                          <Chip on={sel.role === "model"} onClick={() => change(p.url, { role: "model" })} className="!px-2 !py-0.5 !text-[11px]">
                            모델
                          </Chip>
                          {!isMain && (
                            <Chip on={sel.other} onClick={() => change(p.url, { other: !sel.other })} className="!px-2 !py-0.5 !text-[11px]">
                              다른 색
                            </Chip>
                          )}
                          {!isMain && !sel.other && (
                            <button type="button" className="text-[11px] text-muted underline" onClick={() => makeMain(p.url)}>
                              대표로
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </fieldset>

            {product.option_groups.map((g) => (
              <div key={g.name} className="flex flex-col gap-1.5">
                <span className="text-[13px] font-medium">
                  {g.name} <span className="font-normal text-muted">(선택)</span>
                </span>
                <div className="flex flex-wrap gap-1.5">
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

            {error && <Banner tone="danger">{error.message}</Banner>}
            <div className="flex items-center justify-end gap-2">
              <span className="mr-auto text-xs text-muted">
                {picked.length && !main ? "색이 같은 사진을 한 장 이상 골라 주세요." : "다음 단계에서 AI가 종류·색을 채우고, 확인 후 저장해요."}
              </span>
              <Button variant="ghost" onClick={onClose}>
                취소
              </Button>
              <Button onClick={() => void add()} loading={adding} disabled={!main}>
                {picked.length > 1 ? `사진 ${picked.length}장으로 등록` : "이 옷 등록"}
              </Button>
            </div>
          </>
        )}

        {!product && <BookmarkletHelp highlight={!!blocked} />}
      </div>
    </Modal>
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
    <section className={cx("flex flex-col gap-2 rounded-[12px] border p-3 text-[13px]", highlight ? "border-warn bg-warn-soft" : "border-line")}>
      <p className="font-semibold">무신사·쿠팡처럼 주소로 안 열리는 쇼핑몰</p>
      <p className="text-muted">
        아래 버튼을 브라우저 북마크바로 끌어다 놓으세요. 쇼핑몰 상품 페이지에서 그 북마크를 누르면, 보고 있는 페이지의 사진과 옵션을 FITME로 가져와요.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <a
          ref={(el) => {
            if (el && href) el.setAttribute("href", href);
          }}
          onClick={(e) => e.preventDefault()}
          draggable
          title="북마크바로 끌어다 놓으세요"
          className="inline-flex cursor-grab items-center gap-1.5 rounded-[10px] border border-dashed border-accent bg-accent-soft px-3.5 py-2 text-[13px] font-semibold text-accent"
        >
          ♥ FITME에 담기
        </a>
        <span className="text-xs text-muted">북마크바가 안 보이면 ⌘/Ctrl + Shift + B · PC 브라우저에서 쓸 수 있어요</span>
      </div>
    </section>
  );
}
