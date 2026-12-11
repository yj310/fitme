"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, QUOTA_MESSAGE, createItem, errorMessage, tagItem, uploadImage } from "@/lib/api";
import { resizeForUpload } from "@/lib/image";
import { autoName } from "@/lib/taxonomy";
import type { Item, Measurements, PhotoRef, PhotoRole, TagSuggestion } from "@/lib/types";
import { draftFromTags, emptyDraft, tagsChanged, type TagDraft } from "./TagForm";

export const MAX_FILES = 10;

/** From a shopping page: the colour option the user picked wins over the photo (it may show another colour). */
export type ImportPrefill = Partial<Pick<TagDraft, "brand" | "size_label" | "memo" | "color">>;

function withPrefill(draft: TagDraft, prefill: ImportPrefill): TagDraft {
  const next = { ...draft, ...prefill };
  if (prefill.color && !draft.nameEdited) next.name = autoName(prefill.color, next.subcategory);
  return next;
}

/** An extra photo of the same item (shop import or added by hand). */
export interface ExtraPhoto {
  file: File;
  role: PhotoRole;
  other_color: boolean;
  previewUrl: string;
  path: string | null;
}

export interface QueueEntry {
  id: string;
  previewUrl: string;
  file: File;
  status: "waiting" | "processing" | "ready" | "upload_failed" | "saving" | "saved" | "skipped";
  path: string | null;
  aiTags: TagSuggestion | null;
  confidence: Record<string, number>;
  draft: TagDraft;
  /** Filled in from a shopping page (feedback #20); kept over the AI's suggestion. */
  prefill: ImportPrefill;
  /** What the main photo shows (for the AI): a shop product photo by default. */
  mainRole: PhotoRole;
  extras: ExtraPhoto[];
  /** Shop product name (import only): a hint for the AI. */
  hint?: string;
  /** Shop import only: the size table's numbers for the size bought, and the product page. */
  measurements?: Measurements;
  sourceUrl?: string;
  /** Tagging failed (or quota) → manual form. */
  taggingError: string | null;
  error: string | null;
}

/**
 * Photos → resize (1024 WebP) → signed upload → AI tagging, one at a time.
 * The user reviews entries in order while later ones keep processing.
 */
export function useUploadQueue(onSaved: (item: Item) => void) {
  const [entries, setEntries] = useState<QueueEntry[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const working = useRef(false);
  const entriesRef = useRef<QueueEntry[]>([]);

  useEffect(() => {
    entriesRef.current = entries;
  }, [entries]);

  const update = useCallback((id: string, patch: Partial<QueueEntry>) => {
    setEntries((list) => list.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  }, []);

  const pump = useCallback(async () => {
    if (working.current) return;
    working.current = true;
    try {
      for (;;) {
        const next = entriesRef.current.find((e) => e.status === "waiting");
        if (!next) break;
        update(next.id, { status: "processing" });
        entriesRef.current = entriesRef.current.map((e) => (e.id === next.id ? { ...e, status: "processing" } : e));
        let path: string;
        try {
          const { blob, contentType } = await resizeForUpload(next.file);
          path = await uploadImage(blob, contentType);
        } catch (e) {
          update(next.id, { status: "upload_failed", error: errorMessage(e) });
          continue;
        }
        // Extra photos: one that fails to upload is left out rather than failing the item.
        const extras: ExtraPhoto[] = [];
        for (const x of next.extras) {
          try {
            const { blob, contentType } = await resizeForUpload(x.file);
            extras.push({ ...x, path: await uploadImage(blob, contentType) });
          } catch {
            URL.revokeObjectURL(x.previewUrl);
          }
        }
        update(next.id, { extras });
        entriesRef.current = entriesRef.current.map((e) => (e.id === next.id ? { ...e, extras } : e));
        try {
          const r = await tagItem(path, {
            main_role: next.mainRole,
            photos: photoRefs(extras).slice(0, 4),
            ...(next.hint ? { hint: next.hint } : {}),
          });
          update(next.id, {
            status: "ready",
            path,
            aiTags: r.tags,
            confidence: r.confidence ?? {},
            draft: withPrefill(draftFromTags(r.tags, r.name), next.prefill),
          });
        } catch (e) {
          const quota = e instanceof ApiError && e.code === "FREE_QUOTA_EXCEEDED";
          update(next.id, {
            status: "ready",
            path,
            taggingError: quota ? QUOTA_MESSAGE : "AI 태그를 받지 못했어요. 직접 입력해 주세요.",
          });
        }
      }
    } finally {
      working.current = false;
    }
  }, [update]);

  const addFiles = useCallback(
    (
      files: FileList | File[],
      prefill: ImportPrefill = {},
      photos: {
        mainRole?: PhotoRole;
        extras?: Omit<ExtraPhoto, "previewUrl" | "path">[];
        hint?: string;
        measurements?: Measurements;
        sourceUrl?: string;
      } = {},
    ) => {
      const list = Array.from(files).filter((f) => f.type.startsWith("image/"));
      if (!list.length) return;
      const active = entriesRef.current.filter((e) => !["saved", "skipped"].includes(e.status)).length;
      const room = Math.max(0, MAX_FILES - active);
      if (list.length > room) setNotice(`한 번에 최대 ${MAX_FILES}장까지 올릴 수 있어요. ${room}장만 추가했어요.`);
      else setNotice(null);
      const added: QueueEntry[] = list.slice(0, room).map((file) => ({
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        previewUrl: URL.createObjectURL(file),
        file,
        status: "waiting",
        path: null,
        aiTags: null,
        confidence: {},
        draft: withPrefill(emptyDraft(), prefill),
        prefill,
        mainRole: photos.mainRole ?? "product",
        hint: list.length === 1 ? photos.hint?.slice(0, 200) : undefined,
        measurements: list.length === 1 ? photos.measurements : undefined,
        sourceUrl: list.length === 1 ? photos.sourceUrl : undefined,
        // extras belong to one item: only with a single photo
        extras:
          list.length === 1
            ? (photos.extras ?? []).map((x) => ({ ...x, previewUrl: URL.createObjectURL(x.file), path: null }))
            : [],
        taggingError: null,
        error: null,
      }));
      entriesRef.current = [...entriesRef.current, ...added];
      setEntries(entriesRef.current);
      void pump();
    },
    [pump],
  );

  const setDraft = useCallback((id: string, draft: TagDraft) => update(id, { draft }), [update]);

  const skip = useCallback((id: string) => update(id, { status: "skipped" }), [update]);

  const retryUpload = useCallback(
    (id: string) => {
      entriesRef.current = entriesRef.current.map((e) => (e.id === id ? { ...e, status: "waiting", error: null } : e));
      setEntries(entriesRef.current);
      void pump();
    },
    [pump],
  );

  const save = useCallback(
    async (id: string) => {
      const e = entriesRef.current.find((x) => x.id === id);
      if (!e || !e.path) return;
      update(id, { status: "saving", error: null });
      const d = e.draft;
      const tag_source = e.aiTags ? (tagsChanged(e.aiTags, d) ? "user_edited" : "ai") : "manual";
      try {
        const item = await createItem({
          image_path: e.path,
          name: d.name.trim() || undefined,
          category: d.category,
          subcategory: d.subcategory,
          color: d.color,
          pattern: d.pattern,
          fit: d.fit,
          material: d.material,
          seasons: d.seasons,
          style_tags: d.style_tags,
          formality: d.formality,
          warmth: d.warmth,
          brand: d.brand.trim() || null,
          size_label: d.size_label.trim() || null,
          memo: d.memo.trim() || null,
          tag_confidence: e.confidence,
          tag_source,
          ...(e.extras.some((x) => x.path) ? { photos: photoRefs(e.extras) } : {}),
          ...(e.mainRole !== "product" ? { main_role: e.mainRole } : {}),
          ...(e.measurements ? { measurements: e.measurements } : {}),
          ...(e.sourceUrl ? { source_url: e.sourceUrl } : {}),
        });
        update(id, { status: "saved" });
        onSaved(item);
      } catch (err) {
        update(id, { status: "ready", error: errorMessage(err) });
      }
    },
    [onSaved, update],
  );

  // Feedback #18: save every photo that is ready, with the AI's tags as they are.
  const saveAll = useCallback(async () => {
    for (const e of entriesRef.current.filter((x) => x.status === "ready")) await save(e.id);
  }, [save]);

  const clearDone = useCallback(() => {
    for (const e of entriesRef.current) {
      if (e.status === "saved" || e.status === "skipped") {
        URL.revokeObjectURL(e.previewUrl);
        e.extras.forEach((x) => URL.revokeObjectURL(x.previewUrl));
      }
    }
    entriesRef.current = entriesRef.current.filter((e) => e.status !== "saved" && e.status !== "skipped");
    setEntries(entriesRef.current);
  }, []);

  const pending = entries.filter((e) => e.status !== "saved" && e.status !== "skipped");
  const current = pending[0] ?? null;
  const total = entries.length;
  const position = current ? entries.indexOf(current) + 1 : total;

  return { entries, pending, current, total, position, notice, addFiles, setDraft, skip, save, saveAll, retryUpload, clearDone };
}

export type UploadQueue = ReturnType<typeof useUploadQueue>;

function photoRefs(extras: ExtraPhoto[]): PhotoRef[] {
  return extras.filter((x) => x.path).map((x) => ({ path: x.path!, role: x.role, other_color: x.other_color }));
}
