"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ApiError, QUOTA_MESSAGE, deleteItem, errorMessage, patchItem, tagItem, uploadImage } from "@/lib/api";
import { cx } from "@/lib/format";
import { resizeForUpload } from "@/lib/image";
import { autoName, label } from "@/lib/taxonomy";
import type { Item, PhotoRef, PhotoRole } from "@/lib/types";
import { ItemThumb } from "../ItemThumb";
import { Badge, Banner, Button, Modal } from "../ui";
import { PHOTO_ROLES, photoLabel } from "./photoLabel";
import { TagForm, tagsChanged, type TagDraft } from "./TagForm";

const MAX_PHOTOS = 8; // main + 7 extras (the API keeps the main photo's role in the same list)

/** One photo in the editor: saved (path) or picked just now (file, uploaded on save). */
interface EditPhoto {
  key: string;
  url: string;
  path: string | null;
  file?: File;
  role: PhotoRole;
  other_color: boolean;
}

function initialPhotos(item: Item): EditPhoto[] {
  const main: EditPhoto[] = item.image_path
    ? [{ key: item.image_path, url: item.image_url ?? "", path: item.image_path, role: item.main_role ?? "product", other_color: false }]
    : [];
  return [
    ...main,
    ...item.photos.map((p) => ({ key: p.path, url: p.url ?? "", path: p.path, role: p.role, other_color: p.other_color })),
  ];
}

async function uploadPending(list: EditPhoto[]): Promise<EditPhoto[]> {
  const out: EditPhoto[] = [];
  for (const p of list) {
    if (p.path || !p.file) {
      out.push(p);
      continue;
    }
    const { blob, contentType } = await resizeForUpload(p.file);
    out.push({ ...p, path: await uploadImage(blob, contentType), file: undefined });
  }
  return out;
}

function refs(list: EditPhoto[]): PhotoRef[] {
  return list.filter((p) => p.path).map((p) => ({ path: p.path!, role: p.role, other_color: p.other_color && p.role !== "worn" }));
}

function toDraft(item: Item): TagDraft {
  return {
    category: item.category,
    subcategory: item.subcategory,
    color: item.color,
    pattern: item.pattern,
    fit: item.fit,
    material: item.material,
    seasons: item.seasons,
    style_tags: item.style_tags,
    formality: item.formality,
    warmth: item.warmth,
    name: item.name,
    nameEdited: true,
    brand: item.brand ?? "",
    size_label: item.size_label ?? "",
    memo: item.memo ?? "",
  };
}

export const tagSourceLabel = (s: Item["tag_source"]) => (s === "ai" ? "AI 태그" : s === "user_edited" ? "AI 태그 + 수정" : "직접 입력");

/** Option A: quick edit in a centred window over the closet. '상세 보기' opens the full page (option C). */
export function ItemEditModal({
  item,
  onClose,
  onChanged,
  onDeleted,
}: {
  item: Item | null;
  onClose: () => void;
  onChanged: (item: Item) => void;
  onDeleted: (id: string) => void;
}) {
  return (
    <Modal open={Boolean(item)} title="옷 정보" onClose={onClose} width={880}>
      {item && <ItemEditor key={item.id} item={item} layout="modal" onDone={onClose} onChanged={onChanged} onDeleted={onDeleted} />}
    </Modal>
  );
}

/**
 * Photos + tags editor shared by the quick-edit window and the item page.
 * `modal`: 300px gallery, closes on save. `page`: 400px gallery, stays open and says what was saved.
 */
export function ItemEditor({
  item,
  layout,
  onDone,
  onChanged,
  onDeleted,
}: {
  item: Item;
  layout: "modal" | "page";
  /** Called after a successful save, archive or delete (the modal closes here). */
  onDone?: () => void;
  onChanged: (item: Item) => void;
  onDeleted: (id: string) => void;
}) {
  const [draft, setDraft] = useState<TagDraft>(() => toDraft(item));
  // photos[0] is the main photo
  const [photos, setPhotos] = useState<EditPhoto[]>(() => initialPhotos(item));
  const [photosChanged, setPhotosChanged] = useState(false);
  const [tagNote, setTagNote] = useState<string | null>(null);
  const [doneNote, setDoneNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isPage = layout === "page";

  const finish = (note: string) => {
    if (isPage) setDoneNote(note);
    onDone?.();
  };

  const save = async () => {
    setBusy("save");
    setError(null);
    setDoneNote(null);
    try {
      const changed = tagsChanged(item, draft);
      let photoPatch = {};
      if (photosChanged) {
        const up = await uploadPending(photos);
        setPhotos(up);
        photoPatch = up.length ? { image_path: up[0].path!, main_role: up[0].role, photos: refs(up.slice(1)) } : {};
      }
      const updated = await patchItem(item.id, {
        ...photoPatch,
        name: draft.name.trim() || undefined,
        category: draft.category,
        subcategory: draft.subcategory,
        color: draft.color,
        pattern: draft.pattern,
        fit: draft.fit,
        material: draft.material,
        seasons: draft.seasons,
        style_tags: draft.style_tags,
        formality: draft.formality,
        warmth: draft.warmth,
        brand: draft.brand.trim() || null,
        size_label: draft.size_label.trim() || null,
        memo: draft.memo.trim() || null,
        ...(changed && item.tag_source === "ai" ? { tag_source: "user_edited" as const } : {}),
      });
      setPhotosChanged(false);
      setTagNote(null);
      onChanged(updated);
      finish("저장 완료");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  // Ask the AI again with every photo ('내가 입은' first). Fills the form; nothing is saved until 저장.
  const retag = async () => {
    if (!photos.length) return;
    setBusy("retag");
    setError(null);
    setTagNote(null);
    setDoneNote(null);
    try {
      const up = await uploadPending(photos);
      setPhotos(up);
      const r = await tagItem(up[0].path!, { main_role: up[0].role, photos: refs(up.slice(1)).slice(0, 4) });
      setDraft((d) => ({ ...d, ...r.tags, name: d.nameEdited ? d.name : autoName(r.tags.color, r.tags.subcategory) }));
      setTagNote("AI가 사진을 다시 보고 태그를 채웠어요. 확인하고 저장해 주세요.");
    } catch (e) {
      setError(e instanceof ApiError && e.code === "FREE_QUOTA_EXCEEDED" ? QUOTA_MESSAGE : errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const toggleArchive = async () => {
    setBusy("archive");
    setError(null);
    setDoneNote(null);
    try {
      const updated = await patchItem(item.id, { is_active: !item.is_active });
      onChanged(updated);
      finish(updated.is_active ? "보관 해제 완료" : "보관 완료");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    setBusy("delete");
    setError(null);
    try {
      await deleteItem(item.id);
      onDeleted(item.id);
      onDone?.();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(null);
    }
  };

  const fit = draft.fit && draft.fit !== "none" ? label("fit", draft.fit) : "";
  const cap = [label("category", draft.category), fit, tagSourceLabel(item.tag_source)].filter(Boolean).join(" · ");

  return (
    <div className={cx("grid items-start", isPage ? "grid-cols-[400px_minmax(0,1fr)] gap-12" : "grid-cols-[300px_minmax(0,1fr)] gap-7")}>
      <Gallery
        item={item}
        photos={photos}
        columns={isPage ? 4 : 3}
        onChange={(next) => {
          setPhotos(next);
          setPhotosChanged(true);
        }}
        onRetag={retag}
        retagging={busy === "retag"}
        disabled={busy !== null}
      />

      <div className="flex min-w-0 flex-col gap-[18px]">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1">
            <span className="flex flex-wrap items-center gap-2 text-xs font-semibold text-muted">
              {cap}
              {!item.is_active && <Badge tone="muted">보관 중</Badge>}
            </span>
            <h2 className={cx("font-bold tracking-[-0.02em]", isPage ? "text-[26px] leading-tight" : "text-[22px] leading-snug")}>
              {draft.name.trim() || item.name}
            </h2>
          </div>
          {!isPage && (
            <Link
              href={`/closet/${encodeURIComponent(item.id)}`}
              className="mt-0.5 inline-flex h-9 shrink-0 items-center gap-1 px-1 text-sm font-semibold text-ink underline underline-offset-4 hover:opacity-70"
            >
              상세 보기
            </Link>
          )}
        </div>

        {tagNote && <Banner tone="good">{tagNote}</Banner>}
        {doneNote && (
          <Banner tone="good" onClose={() => setDoneNote(null)}>
            {doneNote}
          </Banner>
        )}
        <TagForm value={draft} onChange={setDraft} />
        <ShopInfo item={item} />
        {error && <Banner tone="danger">{error}</Banner>}

        <div className="border-t border-line pt-4">
          {confirmDelete ? (
            <div role="alert" className="flex flex-col gap-3 border border-danger p-4 text-sm text-danger">
              <p className="font-semibold">삭제하면 이 옷과 사진을 되돌릴 수 없어요.</p>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                  취소
                </Button>
                <Button variant="danger" size="sm" onClick={remove} loading={busy === "delete"}>
                  삭제
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="subtle" size="sm" onClick={() => setConfirmDelete(true)} disabled={busy !== null}>
                  삭제
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={toggleArchive}
                  loading={busy === "archive"}
                  disabled={busy !== null}
                  title="보관한 옷은 코디 추천에서 빠져요"
                >
                  {item.is_active ? "보관하기" : "보관 해제"}
                </Button>
              </div>
              <Button onClick={save} loading={busy === "save"} disabled={busy !== null}>
                저장
              </Button>
            </div>
          )}
          <p className="mt-2 text-xs text-muted">보관한 옷은 코디 추천에서 빠져요.</p>
        </div>
      </div>
    </div>
  );
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

/** Big photo on top, every photo below with its role ('대표' first), then 사진 추가 and AI 태그 다시 받기. */
function Gallery({
  item,
  photos,
  columns,
  onChange,
  onRetag,
  retagging,
  disabled,
}: {
  item: Item;
  photos: EditPhoto[];
  columns: 3 | 4;
  onChange: (p: EditPhoto[]) => void;
  onRetag: () => void;
  retagging: boolean;
  disabled: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [viewKey, setViewKey] = useState<string | null>(null);
  const shown = photos.find((p) => p.key === viewKey) ?? photos[0];
  // Previews of photos picked in this window are object URLs: free them when the window closes.
  const live = useRef(photos);
  useEffect(() => {
    live.current = photos;
  }, [photos]);
  useEffect(() => () => live.current.forEach((p) => p.file && URL.revokeObjectURL(p.url)), []);

  const set = (key: string, patch: Partial<EditPhoto>) => onChange(photos.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  const remove = (key: string) => {
    const p = photos.find((x) => x.key === key);
    if (p?.file) URL.revokeObjectURL(p.url);
    onChange(photos.filter((x) => x.key !== key));
  };
  const makeMain = (key: string) => {
    const p = photos.find((x) => x.key === key);
    if (p) onChange([{ ...p, other_color: false }, ...photos.filter((x) => x.key !== key)]);
  };
  const add = (files: FileList | null) => {
    const room = MAX_PHOTOS - photos.length;
    const list = Array.from(files ?? []).filter((f) => f.type.startsWith("image/")).slice(0, room);
    if (!list.length) return;
    onChange([
      ...photos,
      ...list.map((file) => {
        const url = URL.createObjectURL(file);
        return { key: url, url, path: null, file, role: "worn" as PhotoRole, other_color: false };
      }),
    ]);
  };

  const roleSelect =
    "fm-select h-8 w-full rounded-[2px] border border-[#dadada] bg-surface pl-2 !pr-6 text-xs font-medium text-ink ![background-position:right_8px_center] disabled:opacity-40 dark:border-line-strong";

  return (
    <div className="flex flex-col gap-2">
      <ItemThumb
        key={shown?.url || item.image_url || "none"}
        src={shown?.url || item.image_url}
        alt={shown ? `${item.name} · ${photoLabel(shown.role, shown.other_color)}` : item.name}
        subcategory={item.subcategory}
        color={item.color}
        aspect="portrait"
      />

      <ul className={cx("grid gap-1.5", columns === 4 ? "grid-cols-4" : "grid-cols-3")} aria-label="사진">
        {photos.map((p, i) => {
          const main = i === 0;
          const name = photoLabel(p.role, p.other_color);
          return (
            <li key={p.key} className="flex min-w-0 flex-col gap-1">
              <span className="relative block">
                <button
                  type="button"
                  onClick={() => setViewKey(p.key)}
                  aria-label={`${main ? "대표 · " : ""}${name} 사진 크게 보기`}
                  aria-pressed={shown?.key === p.key}
                  className={cx(
                    "block aspect-square w-full overflow-hidden bg-tile",
                    shown?.key === p.key && "outline-2 -outline-offset-2 outline-ink",
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt="" className="h-full w-full object-cover" />
                </button>
                {main && (
                  <span className="pointer-events-none absolute top-0 left-0 flex h-5 items-center bg-ink px-1.5 text-[11px] font-bold text-bg">
                    대표
                  </span>
                )}
                {!main && (
                  <button
                    type="button"
                    aria-label="이 사진 빼기"
                    onClick={() => remove(p.key)}
                    disabled={disabled}
                    className="absolute top-1 right-1 grid size-6 place-items-center rounded-full bg-black/60 text-sm leading-none text-white disabled:opacity-40"
                  >
                    ×
                  </button>
                )}
              </span>
              <select
                aria-label={main ? "대표 사진 종류" : "사진 종류"}
                value={p.role}
                disabled={disabled}
                onChange={(e) => set(p.key, { role: e.target.value as PhotoRole })}
                className={roleSelect}
              >
                {PHOTO_ROLES.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.label}
                  </option>
                ))}
              </select>
              {!main && (
                <div className="flex flex-wrap items-center justify-between gap-1">
                  {p.role !== "worn" ? (
                    <button
                      type="button"
                      aria-pressed={p.other_color}
                      onClick={() => set(p.key, { other_color: !p.other_color })}
                      disabled={disabled}
                      className={cx(
                        "inline-flex h-6 items-center rounded-[2px] border px-1.5 text-[11px] font-semibold whitespace-nowrap disabled:opacity-40",
                        p.other_color ? "border-ink bg-ink text-bg" : "border-[#e0e0e0] text-muted hover:border-ink dark:border-line-strong",
                      )}
                    >
                      다른 색
                    </button>
                  ) : (
                    <span />
                  )}
                  {!p.other_color && (
                    <button
                      type="button"
                      className="h-6 text-[11px] font-semibold text-muted underline underline-offset-2 hover:text-ink disabled:opacity-40"
                      onClick={() => makeMain(p.key)}
                      disabled={disabled}
                    >
                      대표로
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
        <li className="flex min-w-0 flex-col gap-1">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={disabled || photos.length >= MAX_PHOTOS}
            title="직접 입은 사진을 올리면 AI가 가장 먼저 참고해요"
            className="grid aspect-square w-full place-items-center bg-tile text-ink hover:bg-fill disabled:opacity-40"
          >
            <PlusIcon />
            <span className="sr-only">사진 추가</span>
          </button>
          <span aria-hidden className="text-[11px] text-muted">
            사진 추가
          </span>
        </li>
      </ul>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-label="옷 사진 더하기"
        onChange={(e) => {
          add(e.target.files);
          e.target.value = "";
        }}
      />

      {photos.length > 0 && (
        <Button variant="ghost" size="sm" className="mt-1 w-full" onClick={onRetag} loading={retagging} disabled={disabled}>
          AI 태그 다시 받기
        </Button>
      )}
      <p className="text-xs text-muted">
        &lsquo;내가 입은&rsquo; 사진은 AI가 가장 먼저 참고해요. 색이 다른 사진은 &lsquo;다른 색&rsquo;으로 표시해 주세요.
      </p>
    </div>
  );
}

/** What a shop import brought along: the garment's measurements for the owned size, and the page. */
function ShopInfo({ item }: { item: Item }) {
  const m = item.measurements;
  const entries = m ? Object.entries(m.values) : [];
  if (!entries.length && !item.source_url) return null;
  let host = "";
  try {
    host = item.source_url ? new URL(item.source_url).hostname.replace(/^www\./, "") : "";
  } catch {
    host = "";
  }
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-4">
      {entries.length > 0 && (
        <>
          <span className="text-[13px] font-semibold text-muted">
            실측 · {m?.size} <span className="font-medium">· cm</span>
          </span>
          <dl className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2">
            {entries.map(([k, v]) => (
              <div key={k} className="flex flex-col bg-fill px-3 py-2">
                <dt className="text-xs text-muted">{k}</dt>
                <dd className="text-[15px] font-semibold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {item.source_url && /^https?:\/\//.test(item.source_url) && (
        <a href={item.source_url} target="_blank" rel="noopener noreferrer" className="self-start text-sm font-semibold underline underline-offset-4">
          상품 페이지 · {host} ↗
        </a>
      )}
    </div>
  );
}
