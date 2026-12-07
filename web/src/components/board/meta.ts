import type { BoardKind, BoardStatus } from "@/lib/types";

/**
 * Studio White: status colour only on a small badge, a dot and text. Labels follow the decided
 * feedback flow (받음 · 검토 중 · 반영됨); 보류 is admin-only in practice.
 */
export const STATUS: Record<BoardStatus, { label: string; chip: string; dot: string; text: string }> = {
  new: { label: "받음", chip: "bg-fill text-muted", dot: "bg-st-new", text: "text-ink" },
  doing: { label: "검토 중", chip: "bg-st-doing-soft text-st-doing", dot: "bg-st-doing", text: "text-st-doing" },
  done: { label: "반영됨", chip: "bg-st-done-soft text-st-done", dot: "bg-st-done", text: "text-st-done" },
  hold: { label: "보류", chip: "bg-st-hold-soft text-st-hold", dot: "bg-st-hold", text: "text-st-hold" },
};
export const STATUS_ORDER: BoardStatus[] = ["new", "doing", "done", "hold"];

/** Icons for each kind live in parts.tsx (KindIcon). */
export const KIND: Record<BoardKind, { label: string; desc: string }> = {
  bug: { label: "오류 신고", desc: "작동 안 함, 화면 깨짐" },
  idea: { label: "기능 제안", desc: "새 기능, 개선 요청" },
  etc: { label: "기타 의견", desc: "칭찬, 질문" },
};
export const KIND_ORDER: BoardKind[] = ["bug", "idea", "etc"];

const PAGES: [string, string][] = [
  ["/onboarding", "온보딩"],
  ["/chat", "대화"],
  ["/closet", "옷장"],
  ["/today", "오늘의 코디"],
  ["/saved", "저장한 코디"],
  ["/me", "내 프로필"],
  ["/settings", "설정"],
  ["/admin", "피드백 관리"],
];

/** Screens a user can pick in 오류 신고 → 화면. */
export const PAGE_CHOICES: string[] = PAGES.filter(([p]) => p !== "/admin").map(([, l]) => l);

/** "옷장" for /closet; the path itself for anything else. */
export function pageLabel(pathname: string): string {
  return PAGES.find(([p]) => pathname === p || pathname.startsWith(`${p}/`))?.[1] ?? pathname;
}

/** OS and browser only — nothing that identifies the person. */
export function deviceParts(ua: string = typeof navigator === "undefined" ? "" : navigator.userAgent): { os: string; browser: string } {
  const os = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Mac OS X/.test(ua)
          ? "Mac"
          : /Windows/.test(ua)
            ? "Windows"
            : /Linux/.test(ua)
              ? "Linux"
              : "기타";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /SamsungBrowser/.test(ua)
      ? "삼성 인터넷"
      : /KAKAOTALK/i.test(ua)
        ? "카카오톡"
        : /Firefox\//.test(ua)
          ? "Firefox"
          : /Chrome\//.test(ua)
            ? "Chrome"
            : /Safari\//.test(ua)
              ? "Safari"
              : "브라우저";
  return { os, browser };
}

/** "iPhone · Safari · 390×844" — a short device summary sent with a post. */
export function deviceLabel(ua?: string): string {
  const { os, browser } = deviceParts(ua);
  const w = typeof window === "undefined" ? "" : ` · ${window.innerWidth}×${window.innerHeight}`;
  return `${os} · ${browser}${w}`;
}

export function when(iso: string): string {
  const d = new Date(iso);
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return "방금";
  if (mins < 60) return `${mins}분 전`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)}시간 전`;
  return `${d.getMonth() + 1}.${String(d.getDate()).padStart(2, "0")}`;
}

/** "12월 6일" */
export function dayLabel(iso: string): string {
  const d = new Date(iso);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}
