"use client";

// Shared pieces of 피드백 in Studio White: hairline greys, 2px corners, status colour only on badges.

import { MessageSquare, Plus, RefreshCw, type LucideProps } from "lucide-react";
import { useState } from "react";
import { cx } from "@/lib/format";
import type { BoardComment, BoardImage, BoardKind, BoardStatus } from "@/lib/types";
import { Modal } from "../ui";
import { KIND, STATUS, when } from "./meta";

const KIND_ICON: Record<BoardKind, React.ComponentType<LucideProps>> = { bug: RefreshCw, idea: Plus, etc: MessageSquare };

export function KindIcon({ kind, size = 14, className }: { kind: BoardKind; size?: number; className?: string }) {
  const Icon = KIND_ICON[kind];
  return <Icon aria-hidden size={size} strokeWidth={1.75} className={cx("shrink-0", className)} />;
}

export function StatusChip({ status, small, className }: { status: BoardStatus; small?: boolean; className?: string }) {
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-[2px] font-bold whitespace-nowrap",
        small ? "px-[7px] py-[3px] text-[11px] leading-none" : "h-[26px] px-2.5 text-[12.5px]",
        STATUS[status].chip,
        className,
      )}
    >
      {STATUS[status].label}
    </span>
  );
}

export function KindChip({ kind }: { kind: BoardKind }) {
  return (
    <span className="inline-flex h-[26px] items-center gap-1 rounded-[2px] bg-fill px-2.5 text-[12.5px] font-semibold whitespace-nowrap text-ink">
      <KindIcon kind={kind} size={13} />
      {KIND[kind].label}
    </span>
  );
}

/** Thumbnails that open full size. */
export function BoardImages({ images, size = 64 }: { images: BoardImage[]; size?: number }) {
  const [open, setOpen] = useState<string | null>(null);
  const shown = images.filter((i) => i.url);
  if (!shown.length) return null;
  return (
    <>
      <ul className="flex flex-wrap gap-2">
        {shown.map((im) => (
          <li key={im.path}>
            <button
              type="button"
              onClick={() => setOpen(im.url)}
              className="block cursor-zoom-in overflow-hidden rounded-[2px] border border-line bg-fill"
              style={{ width: size, height: size }}
              aria-label="사진 크게 보기"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
              <img src={im.url!} alt="" className="h-full w-full object-cover" />
            </button>
          </li>
        ))}
      </ul>
      <Modal open={open !== null} title="사진" onClose={() => setOpen(null)} width={960}>
        {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
        {open && <img src={open} alt="" className="mx-auto max-h-[75vh] w-auto" />}
      </Modal>
    </>
  );
}

/** One admin answer, as in 내가 보낸 피드백: grey block, FITME on top. */
export function AnswerBlock({ comment }: { comment: BoardComment }) {
  return (
    <div className="flex flex-col gap-1 rounded-[2px] bg-fill px-3 py-2.5 text-[13px] text-ink">
      <b className="font-bold">FITME</b>
      {comment.body && <p className="whitespace-pre-wrap">{comment.body}</p>}
      <BoardImages images={comment.images} size={56} />
    </div>
  );
}

/**
 * Replies and status changes, oldest first. `authorName` labels the author's own comments.
 * `onWhite` is kept for callers that draw the timeline on a grey block: author replies get a white fill there.
 */
export function Timeline({ comments, authorName, onWhite }: { comments: BoardComment[]; authorName: string; onWhite?: boolean }) {
  if (!comments.length) return null;
  return (
    <ol className="flex flex-col gap-3">
      {comments.map((c) => (
        <li key={c.id} className="text-sm">
          <span className="text-[13px] text-muted">
            <b className="font-bold text-ink">{c.is_admin ? "FITME" : authorName}</b> · {when(c.created_at)}
          </span>
          {c.kind === "status" && c.status ? (
            <span className="ml-2 inline-flex items-center gap-1.5 text-[13px] text-muted">
              상태 변경 <StatusChip status={c.status} small />
            </span>
          ) : (
            <div
              className={cx(
                "mt-1.5 flex w-fit max-w-full flex-col gap-2 rounded-[2px] px-3.5 py-2.5 text-[14px] text-ink",
                c.is_admin ? "bg-fill" : onWhite ? "border border-line bg-surface" : "border border-line",
              )}
            >
              {c.body && <p className="whitespace-pre-wrap">{c.body}</p>}
              <BoardImages images={c.images} size={72} />
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
