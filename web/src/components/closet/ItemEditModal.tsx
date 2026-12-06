"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, QUOTA_MESSAGE, deleteItem, errorMessage, patchItem, tagItem, uploadImage } from "@/lib/api";
import { cx } from "@/lib/format";
import { resizeForUpload } from "@/lib/image";
import { autoName } from "@/lib/taxonomy";
import type { Item, PhotoRef, PhotoRole } from "@/lib/types";
import { ItemThumb } from "../ItemThumb";
import { Badge, Banner, Button, Chip, Modal } from "../ui";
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
    <Modal open={Boolean(item)} title="옷 정보" onClose={onClose} width={720}>
      {item && <Body key={item.id} item={item} onClose={onClose} onChanged={onChanged} onDeleted={onDeleted} />}
    </Modal>
  );
}

function Body({
  item,
  onClose,
  onChanged,
  onDeleted,
}: {
  item: Item;
  onClose: () => void;
  onChanged: (item: Item) => void;
  onDeleted: (id: string) => void;
}) {
  const [draft, setDraft] = useState<TagDraft>(() => toDraft(item));
  // photos[0] is the main photo
  const [photos, setPhotos] = useState<EditPhoto[]>(() => initialPhotos(item));
  const [photosChanged, setPhotosChanged] = useState(false);
  const [tagNote, setTagNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const save = async () => {
    setBusy("save");
    setError(null);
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
      onChanged(updated);
      onClose();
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
    try {
      const updated = await patchItem(item.id, { is_active: !item.is_active });
      onChanged(updated);
      onClose();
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
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(null);
    }
  };

  return (
    <div className="grid grid-cols-[220px_minmax(0,1fr)] gap-5">
      <div className="flex flex-col gap-2">
        <ItemThumb src={photos[0]?.url || item.image_url} alt={item.name} subcategory={item.subcategory} color={item.color} />
        <PhotoManager
          photos={photos}
          onChange={(next) => {
            setPhotos(next);
            setPhotosChanged(true);
          }}
          onRetag={retag}
          retagging={busy === "retag"}
          disabled={busy !== null}
        />
        <div className="flex flex-wrap gap-1">
          {!item.is_active && <Badge tone="muted">보관 중</Badge>}
          <Badge tone="muted">
            {item.tag_source === "ai" ? "AI 태그" : item.tag_source === "user_edited" ? "AI 태그 + 수정" : "직접 입력"}
          </Badge>
        </div>
        <p className="text-xs text-muted">보관한 옷은 코디 추천에서 빠져요.</p>
      </div>
      <div className="flex flex-col gap-3">
        {tagNote && <Banner tone="good">{tagNote}</Banner>}
        <TagForm value={draft} onChange={setDraft} />
        {error && <Banner tone="danger">{error}</Banner>}
        {confirmDelete ? (
          <div className="flex flex-col gap-2 rounded-[10px] bg-danger-soft p-3 text-[13px] text-danger">
            <p>이 옷과 사진을 삭제할까요? 되돌릴 수 없어요.</p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                취소
              </Button>
              <Button variant="danger" onClick={remove} loading={busy === "delete"}>
                삭제
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap justify-between gap-2">
            <div className="flex gap-2">
              <Button variant="ghost" onClick={toggleArchive} loading={busy === "archive"} disabled={busy !== null}>
                {item.is_active ? "보관하기" : "보관 해제"}
              </Button>
              <Button variant="subtle" onClick={() => setConfirmDelete(true)} disabled={busy !== null}>
                삭제
              </Button>
            </div>
            <Button onClick={save} loading={busy === "save"} disabled={busy !== null}>
              저장
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function PhotoManager({
  photos,
  onChange,
  onRetag,
  retagging,
  disabled,
}: {
  photos: EditPhoto[];
  onChange: (p: EditPhoto[]) => void;
  onRetag: () => void;
  retagging: boolean;
  disabled: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const extras = photos.slice(1);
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

  return (
    <div className="flex flex-col gap-2">
      {photos[0] && (
        <label className="flex items-center gap-2 text-[11.5px] text-muted">
          대표 사진
          <select
            aria-label="대표 사진 종류"
            value={photos[0].role}
            disabled={disabled}
            onChange={(e) => set(photos[0].key, { role: e.target.value as PhotoRole })}
            className="min-w-0 flex-1 rounded-[6px] border border-line-strong bg-surface px-1 py-0.5 text-[11px] text-ink"
          >
            {PHOTO_ROLES.map((r) => (
              <option key={r.code} value={r.code}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {extras.length > 0 && (
        <ul className="grid grid-cols-3 gap-1.5" aria-label="다른 사진">
          {extras.map((p) => (
            <li key={p.key} className="flex flex-col gap-1">
              <span className="relative block aspect-square overflow-hidden rounded-[8px] bg-tile">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt={photoLabel(p.role, p.other_color)} className="h-full w-full object-cover" />
                <button
                  type="button"
                  aria-label="이 사진 빼기"
                  onClick={() => remove(p.key)}
                  disabled={disabled}
                  className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-black/55 text-[12px] leading-none text-white"
                >
                  ×
                </button>
              </span>
              <select
                aria-label="사진 종류"
                value={p.role}
                disabled={disabled}
                onChange={(e) => set(p.key, { role: e.target.value as PhotoRole })}
                className="w-full rounded-[6px] border border-line-strong bg-surface px-1 py-0.5 text-[11px]"
              >
                {PHOTO_ROLES.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.label}
                  </option>
                ))}
              </select>
              <div className="flex items-center justify-between gap-1">
                {p.role !== "worn" ? (
                  <Chip on={p.other_color} onClick={() => set(p.key, { other_color: !p.other_color })} className="!px-1.5 !py-0 !text-[10.5px]">
                    다른 색
                  </Chip>
                ) : (
                  <span />
                )}
                {!p.other_color && (
                  <button type="button" className="text-[10.5px] text-muted underline" onClick={() => makeMain(p.key)} disabled={disabled}>
                    대표로
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-1.5">
        <Button
          variant="ghost"
          className="!px-2.5 !py-1 text-xs"
          onClick={() => fileRef.current?.click()}
          disabled={disabled || photos.length >= MAX_PHOTOS}
          title="직접 입은 사진을 올리면 AI가 가장 먼저 참고해요"
        >
          + 사진 추가
        </Button>
        {photos.length > 0 && (
          <Button variant="subtle" className={cx("!px-2.5 !py-1 text-xs")} onClick={onRetag} loading={retagging} disabled={disabled}>
            AI 태그 다시 받기
          </Button>
        )}
      </div>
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
      <p className="text-[11px] text-muted">
        &lsquo;내가 입은&rsquo; 사진은 AI가 가장 먼저 참고해요. 색이 다른 사진은 &lsquo;다른 색&rsquo;으로 표시해 주세요.
      </p>
    </div>
  );
}
