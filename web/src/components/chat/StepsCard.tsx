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

/**
 * Agent execution steps (spec F09). Starts folded as one bordered line, "11단계 · 8.8초 ▸ 과정 보기";
 * while the reply runs it shows the step in progress. Opens into the step list.
 */
export function StepsCard({
  steps,
  run,
  running,
}: {
  steps: Step[];
  run?: { steps: number; ms: number };
  running: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (!steps.length && !running) return null;
  const live = running && !run;
  const last = steps[steps.length - 1];
  const header = run ? `${run.steps}단계 · ${seconds(run.ms)}` : live ? `진행 중 · ${steps.length}단계` : `${steps.length}단계`;
  const failed = steps.some((s) => s.status === "failed");
  return (
    <div className="flex max-w-full flex-col self-start rounded-[2px] border border-line text-[13px] text-muted">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex min-h-9 items-center gap-2 px-3 text-left whitespace-nowrap hover:text-ink"
      >
        <span className={cx("grid size-[15px] shrink-0 place-items-center", failed ? "text-danger" : "text-ink")}>
          {live ? <Spinner size={12} /> : failed ? <CrossIcon /> : <CheckIcon />}
        </span>
        <span className="font-semibold text-ink">{header}</span>
        {live && last && <span>{TOOL_LABELS[last.tool] ?? last.tool}</span>}
        <span aria-hidden>{open ? "▾" : "▸"}</span>
        <span>{open ? "접기" : "과정 보기"}</span>
      </button>
      {open && steps.length > 0 && (
        <ul className="flex flex-col gap-[5px] border-t border-line px-3 py-2.5">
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
