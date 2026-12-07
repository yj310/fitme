"use client";

import { useState } from "react";
import { cx } from "@/lib/format";
import { Banner, Button, Spinner } from "../ui";
import { LOW_CONFIDENCE, TagForm } from "./TagForm";
import type { UploadQueue } from "./useUploadQueue";
import { photoLabel } from "./photoLabel";

/**
 * Right-side "새 옷 태그 확인 n / N" panel (spec 6.3 ③; Studio White 옷 등록 안 A).
 * Borderless and padding-free by default: the closet's 400px review column draws the left hairline,
 * white background and 24px padding. Pass `framed` where nothing frames it (e.g. onboarding).
 */
export function TagReviewPanel({
  queue,
  onClose,
  framed = false,
  className,
}: {
  queue: UploadQueue;
  onClose?: () => void;
  /** Draw its own hairline box and padding, for a parent that gives none. */
  framed?: boolean;
  className?: string;
}) {
  const { current, position, total, notice } = queue;
  // '건너뛰기' read as "skip this step" but threw the photo away (feedback #18): removing now asks first.
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const readyCount = queue.pending.filter((e) => e.status === "ready").length;
  const shell = cx(
    "@container flex min-w-0 flex-col gap-3.5",
    framed && "rounded-[2px] border border-line bg-surface p-5",
    className,
  );

  const header = (n: number) => (
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-[15px] font-bold">새 옷 태그 확인</h2>
      <span className="text-xs font-semibold text-muted tabular-nums">
        {n} / {total}
      </span>
    </div>
  );
  // Two buttons side by side when there is room; stacked in a narrow column so labels never overflow.
  const pair = "grid grid-cols-1 gap-2.5 @2xs:grid-cols-2";

  if (!current) {
    return (
      <aside aria-label="새 옷 태그 확인" className={shell}>
        {header(total)}
        <p role="status" className="text-sm font-semibold">
          ✓ 올린 옷 모두 확인 완료
        </p>
        {onClose && (
          <Button
            variant="ghost"
            onClick={() => {
              queue.clearDone();
              onClose();
            }}
          >
            닫기
          </Button>
        )}
      </aside>
    );
  }

  const busy = current.status === "waiting" || current.status === "processing";
  const lowCount = current.taggingError
    ? 0
    : Object.values(current.confidence).filter((v) => v < LOW_CONFIDENCE).length;

  return (
    <aside aria-label="새 옷 태그 확인" className={shell}>
      {header(position)}
      {notice && <Banner>{notice}</Banner>}
      <div className="relative aspect-square overflow-hidden bg-tile">
        {/* Local preview (object URL) of the photo being reviewed. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={current.previewUrl} alt="올린 옷 사진" className="h-full w-full object-cover" />
        {busy && (
          <div role="status" className="absolute inset-0 grid place-items-center bg-surface/75 text-sm font-semibold">
            <span className="flex items-center gap-2">
              <Spinner /> {current.status === "waiting" ? "대기 중" : "AI 태그 확인 중"}
            </span>
          </div>
        )}
      </div>

      {current.extras.length > 0 && (
        // Small thumbnails carry no captions; the role rides on alt / title.
        <ul className="flex flex-wrap gap-1.5" aria-label={`함께 올린 사진 ${current.extras.length}장`}>
          {current.extras.map((x) => {
            const label = photoLabel(x.role, x.other_color);
            return (
              <li key={x.previewUrl} title={label} className="size-14 overflow-hidden bg-tile">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={x.previewUrl} alt={label} className="h-full w-full object-cover" />
              </li>
            );
          })}
        </ul>
      )}

      {current.status === "upload_failed" ? (
        <>
          <Banner tone="danger">{current.error}</Banner>
          <div className={pair}>
            <Button variant="ghost" className="!px-3" onClick={() => queue.skip(current.id)}>
              이 사진 빼기
            </Button>
            <Button className="!px-3" onClick={() => queue.retryUpload(current.id)}>
              다시 올리기
            </Button>
          </div>
        </>
      ) : busy ? (
        <div className="flex flex-col gap-3.5" aria-hidden>
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex flex-col gap-1.5">
              <div className="skeleton h-3.5 w-16" />
              <div className="skeleton h-11" />
            </div>
          ))}
        </div>
      ) : (
        <>
          {current.taggingError && <Banner>{current.taggingError}</Banner>}
          {lowCount > 0 && <p className="text-xs font-bold text-warn">확인 필요 {lowCount}개</p>}
          <TagForm
            compact
            value={current.draft}
            onChange={(d) => queue.setDraft(current.id, d)}
            confidence={current.taggingError ? undefined : current.confidence}
          />
          {current.error && <Banner tone="danger">{current.error}</Banner>}
          {confirmRemove === current.id ? (
            <div role="group" aria-label="사진 빼기 확인" className="flex flex-col gap-3 border border-line-strong p-4">
              <div>
                <p className="text-sm font-bold">이 사진 빼기</p>
                <p className="text-[13px] text-muted">옷장에 저장하지 않아요.</p>
              </div>
              <div className={pair}>
                <Button variant="ghost" className="!px-3" onClick={() => setConfirmRemove(null)}>
                  취소
                </Button>
                <Button
                  variant="danger"
                  className="!px-3"
                  onClick={() => {
                    queue.skip(current.id);
                    setConfirmRemove(null);
                  }}
                >
                  빼기
                </Button>
              </div>
            </div>
          ) : (
            <div className={pair}>
              <Button
                variant="ghost"
                className="!px-3"
                onClick={() => setConfirmRemove(current.id)}
                disabled={current.status === "saving"}
              >
                이 사진 빼기
              </Button>
              <Button className="!px-3" onClick={() => void queue.save(current.id)} loading={current.status === "saving"}>
                이대로 저장
              </Button>
            </div>
          )}
          {readyCount > 1 && (
            <Button
              variant="subtle"
              size="sm"
              onClick={() => void queue.saveAll()}
              disabled={current.status === "saving"}
              className="!h-auto min-h-9 py-1.5 !whitespace-normal"
            >
              확인한 걸로 치고 남은 {readyCount}장 모두 저장
            </Button>
          )}
        </>
      )}
    </aside>
  );
}
