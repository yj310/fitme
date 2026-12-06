"use client";

import { useState } from "react";
import { Banner, Button, Spinner } from "../ui";
import { TagForm } from "./TagForm";
import type { UploadQueue } from "./useUploadQueue";
import { photoLabel } from "./photoLabel";

/** Right-side "새 옷 태그 확인 n / N" panel (spec 6.3 ③). */
export function TagReviewPanel({ queue, onClose }: { queue: UploadQueue; onClose?: () => void }) {
  const { current, position, total, notice } = queue;
  // '건너뛰기' read as "skip this step" but threw the photo away (feedback #18): removing now asks first.
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const readyCount = queue.pending.filter((e) => e.status === "ready").length;

  if (!current) {
    return (
      <aside className="flex flex-col gap-3 rounded-[14px] border border-line bg-surface p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-[13.5px] font-semibold">새 옷 태그 확인</h2>
          <span className="font-mono text-xs text-muted">
            {total} / {total}
          </span>
        </div>
        <p className="text-[13px] text-good">✓ 올린 옷을 모두 확인했어요.</p>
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
  return (
    <aside aria-label="새 옷 태그 확인" className="flex flex-col gap-3 rounded-[14px] border border-line bg-surface p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-[13.5px] font-semibold">새 옷 태그 확인</h2>
        <span className="font-mono text-xs text-muted">
          {position} / {total}
        </span>
      </div>
      {notice && <Banner>{notice}</Banner>}
      <div className="relative aspect-square overflow-hidden rounded-[12px] bg-tile">
        {/* Local preview (object URL) of the photo being reviewed. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={current.previewUrl} alt="올린 옷 사진" className="h-full w-full object-cover" />
        {busy && (
          <div className="absolute inset-0 grid place-items-center bg-surface/70 text-[13px] text-muted">
            <span className="flex items-center gap-2">
              <Spinner /> {current.status === "waiting" ? "대기 중" : "AI가 태그를 보고 있어요"}
            </span>
          </div>
        )}
      </div>

      {current.extras.length > 0 && (
        <ul className="grid grid-cols-4 gap-1.5" aria-label="함께 올린 사진">
          {current.extras.map((x) => (
            <li key={x.previewUrl} className="flex flex-col gap-0.5 text-[10.5px] text-muted">
              <span className="block aspect-square overflow-hidden rounded-[8px] bg-tile">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={x.previewUrl} alt="" className="h-full w-full object-cover" />
              </span>
              <span className="truncate">{photoLabel(x.role, x.other_color)}</span>
            </li>
          ))}
        </ul>
      )}

      {current.status === "upload_failed" ? (
        <>
          <Banner tone="danger">{current.error}</Banner>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="ghost" onClick={() => queue.skip(current.id)}>
              이 사진 빼기
            </Button>
            <Button onClick={() => queue.retryUpload(current.id)}>다시 올리기</Button>
          </div>
        </>
      ) : busy ? (
        <div className="flex flex-col gap-2" aria-hidden>
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="skeleton h-7" />
          ))}
        </div>
      ) : (
        <>
          {current.taggingError && <Banner>{current.taggingError}</Banner>}
          {!current.taggingError && Object.values(current.confidence).some((v) => v < 0.6) && (
            <p className="text-xs text-warn">주황 테두리(확인 필요) 항목을 먼저 확인해 주세요.</p>
          )}
          <TagForm
            compact
            value={current.draft}
            onChange={(d) => queue.setDraft(current.id, d)}
            confidence={current.taggingError ? undefined : current.confidence}
          />
          {current.error && <Banner tone="danger">{current.error}</Banner>}
          {confirmRemove === current.id ? (
            <div className="flex flex-col gap-2 rounded-[10px] bg-danger-soft p-3 text-[13px] text-danger">
              <p>이 사진은 옷장에 넣지 않아요. 뺄까요?</p>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="ghost" onClick={() => setConfirmRemove(null)}>
                  취소
                </Button>
                <Button
                  variant="danger"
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
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" onClick={() => setConfirmRemove(current.id)} disabled={current.status === "saving"}>
                이 사진 빼기
              </Button>
              <Button onClick={() => void queue.save(current.id)} loading={current.status === "saving"}>
                이대로 저장
              </Button>
            </div>
          )}
          {readyCount > 1 && (
            <Button variant="subtle" onClick={() => void queue.saveAll()} disabled={current.status === "saving"} className="text-xs">
              확인한 걸로 치고 남은 {readyCount}장 모두 저장
            </Button>
          )}
        </>
      )}
    </aside>
  );
}
