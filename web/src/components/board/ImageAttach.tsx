"use client";

// Pictures for 피드백: click to pick, drag & drop, or paste a screenshot (⌘/Ctrl+V).
// Images are resized in the browser and uploaded to the private 'board' bucket only when the post is sent.

import { ImagePlus, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { uploadBoardImage } from "@/lib/api";
import { cx } from "@/lib/format";
import { resizeForUpload } from "@/lib/image";

export const MAX_IMAGES = 5;
const MAX_SIDE = 1600; // screenshots need to stay readable

export interface Attached {
  id: string;
  blob: Blob;
  url: string;
  /** set for the automatic screen capture */
  label?: string;
}

export function useImageAttach(max = MAX_IMAGES) {
  const [items, setItems] = useState<Attached[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const add = useCallback(
    (files: Iterable<Blob>, label?: string) => {
      const list = [...files].filter((f) => f.type.startsWith("image/"));
      if (!list.length) return;
      setItems((cur) => {
        const room = max - cur.length;
        if (list.length > room) setNote(`사진 최대 ${max}장`);
        else setNote(null);
        return [...cur, ...list.slice(0, Math.max(0, room)).map((blob) => ({ id: crypto.randomUUID(), blob, url: URL.createObjectURL(blob), label }))];
      });
    },
    [max],
  );

  const remove = useCallback((id: string) => {
    setItems((cur) => {
      const gone = cur.find((x) => x.id === id);
      if (gone) URL.revokeObjectURL(gone.url);
      return cur.filter((x) => x.id !== id);
    });
    setNote(null);
  }, []);

  const clear = useCallback(() => {
    itemsRef.current.forEach((x) => URL.revokeObjectURL(x.url));
    setItems([]);
    setNote(null);
  }, []);

  useEffect(() => () => itemsRef.current.forEach((x) => URL.revokeObjectURL(x.url)), []);

  /** Spread on the area that should accept ⌘/Ctrl+V. */
  const onPaste = useCallback(
    (e: React.ClipboardEvent) => {
      const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
      if (files.length) {
        e.preventDefault();
        add(files);
      }
    },
    [add],
  );

  return { items, add, remove, clear, onPaste, note, max };
}

export type ImageAttachState = ReturnType<typeof useImageAttach>;

/** Resize and upload every attached picture; returns storage paths in order. */
export async function uploadAttached(items: Attached[]): Promise<string[]> {
  const paths: string[] = [];
  for (const it of items) {
    const { blob, contentType } = await resizeForUpload(it.blob, MAX_SIDE);
    paths.push(await uploadBoardImage(blob, contentType));
  }
  return paths;
}

/** Studio White: one 44px hairline row (pick, drop or paste) and thumbnails. `tone` is kept for older callers. */
export function AttachArea({ state, label = "사진 첨부" }: { state: ImageAttachState; tone?: "fill" | "white"; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const full = state.items.length >= state.max;
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        disabled={full}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          state.add(e.dataTransfer.files);
        }}
        title="끌어다 놓기 · 클릭 · ⌘/Ctrl+V"
        className={cx(
          "flex h-11 w-full items-center gap-2 rounded-[2px] border px-3.5 text-sm text-muted transition-colors disabled:cursor-not-allowed disabled:opacity-50",
          over ? "border-ink bg-fill" : "border-line bg-surface hover:border-line-strong",
        )}
      >
        <ImagePlus aria-hidden size={16} strokeWidth={1.75} className="text-ink" />
        <span className="font-semibold text-ink">{label}</span>
        <span className="hidden text-xs sm:inline">끌어다 놓기 · ⌘/Ctrl+V</span>
        <span className="ml-auto text-[13px] tabular-nums">
          {state.items.length}/{state.max}
        </span>
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files) state.add(e.target.files);
          e.target.value = "";
        }}
      />
      {state.items.length > 0 && <Thumbs items={state.items} onRemove={state.remove} />}
      {state.note && <span className="text-xs text-danger">{state.note}</span>}
    </div>
  );
}

function Thumbs({ items, onRemove }: { items: Attached[]; onRemove: (id: string) => void }) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {items.map((it) => (
        <li key={it.id} className="relative h-[58px] w-[76px] overflow-hidden rounded-[2px] border border-line bg-fill">
          {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
          <img src={it.url} alt="" className="h-full w-full object-cover" />
          {it.label && <span className="absolute inset-x-0 bottom-0 bg-black/55 py-px text-center text-[10.5px] text-white">{it.label}</span>}
          <button
            type="button"
            aria-label="사진 빼기"
            onClick={() => onRemove(it.id)}
            className="absolute top-1 right-1 grid size-[18px] place-items-center rounded-full bg-black/60 text-white"
          >
            <X aria-hidden size={11} strokeWidth={2.5} />
          </button>
        </li>
      ))}
    </ul>
  );
}
