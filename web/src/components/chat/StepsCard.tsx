"use client";

import { useState } from "react";
import { cx, seconds } from "@/lib/format";
import type { Step } from "@/lib/types";
import { Spinner } from "../ui";

/** Short noun labels for the agent's tools; unknown tools fall back to their name. */
const TOOL_LABELS: Record<string, string> = {
  parse_request: "요청 이해",
  get_user_profile: "내 정보",
  get_style_profile: "추구미",
  save_feedback: "피드백 반영",
  get_weather: "날씨",
  search_wardrobe: "옷장 검색",
  swap_item: "옷 바꾸기",
  generate_outfits: "코디 짜기",
  validate_outfit: "코디 확인",
  score_outfits: "점수 매기기",
  answer_question: "답변",
  save_favorite: "코디 저장",
};

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function CrossIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

/** Agent execution steps (spec F09), Studio White: a compact list on a hairline left rule, collapsible. */
export function StepsCard({
  steps,
  run,
  running,
}: {
  steps: Step[];
  run?: { steps: number; ms: number };
  running: boolean;
}) {
  const [open, setOpen] = useState(true);
  if (!steps.length && !running) return null;
  const header = run
    ? `${run.steps}단계 · ${seconds(run.ms)}`
    : running
      ? `진행 중 · ${steps.length}단계`
      : `${steps.length}단계`;
  return (
    <div className="flex flex-col gap-1.5 self-start border-l-2 border-line pl-3 text-[13px] text-muted">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex items-center gap-1.5 self-start text-left text-xs font-semibold text-muted hover:text-ink"
      >
        {running && !run && <Spinner size={12} />}
        <span>{header}</span>
        <span aria-hidden>{open ? "▴" : "▾"}</span>
        <span className="sr-only">{open ? "접기" : "펼치기"}</span>
      </button>
      {open && steps.length > 0 && (
        <ul className="flex flex-col gap-[5px]">
          {steps.map((s, i) => {
            const name = TOOL_LABELS[s.tool] ?? s.tool;
            return (
              <li key={`${s.tool}-${i}`} className="flex items-start gap-2" title={s.tool}>
                <span
                  className={cx(
                    "mt-[3px] grid size-[15px] shrink-0 place-items-center",
                    s.status === "done" && "text-ink",
                    s.status === "failed" && "text-danger",
                    s.status === "running" && "text-muted",
                  )}
                  role="img"
                  aria-label={s.status === "done" ? "완료" : s.status === "failed" ? "실패" : "진행 중"}
                >
                  {s.status === "done" ? <CheckIcon /> : s.status === "failed" ? <CrossIcon /> : <Spinner size={12} />}
                </span>
                <span className={cx("min-w-0", s.status === "failed" && "text-danger")}>
                  {name}
                  {s.summary && ` · ${s.summary}`}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
