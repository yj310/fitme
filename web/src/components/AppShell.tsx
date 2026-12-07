"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { hasPendingImport, stashImportHash } from "@/lib/bookmarklet";
import { cx } from "@/lib/format";
import { onboardingDone, useAuth } from "./providers/AuthProvider";
import { FeedbackButton } from "./board/FeedbackButton";
import { DevBand } from "./DevBand";
import { ErrorState, LoadingState } from "./ui";

const NAV = [
  { href: "/chat", label: "대화" },
  { href: "/closet", label: "옷장", count: true },
  { href: "/today", label: "오늘의 코디" },
  { href: "/saved", label: "저장한 코디" },
  { href: "/me", label: "내 프로필" },
];

export function Logo({ className }: { className?: string }) {
  return <span className={cx("text-[19px] font-extrabold tracking-[0.28em] text-ink", className)}>FITME</span>;
}

function GearIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </svg>
  );
}

/** Guards the signed-in app: logged out → /welcome, onboarding not finished → /onboarding. */
export function AppShell({ children }: { children: React.ReactNode }) {
  const { status, me, meError, refreshMe } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const showFeedback = !pathname.startsWith("/admin");

  useEffect(() => {
    if (status === "signed_out") {
      stashImportHash();
      router.replace("/welcome");
    } else if (status === "signed_in" && me && !onboardingDone(me)) router.replace("/onboarding");
    // A 'FITME에 담기' hand-off kept while signing in finishes in the closet.
    else if (status === "signed_in" && me && pathname !== "/closet" && hasPendingImport()) router.replace("/closet");
  }, [status, me, router, pathname]);

  if (status !== "signed_in" || (!me && !meError)) {
    return (
      <div className="grid min-h-screen place-items-center">
        <LoadingState />
      </div>
    );
  }
  if (!me) {
    return (
      <div className="grid min-h-screen place-items-center px-4">
        <ErrorState message={meError ?? "프로필을 불러오지 못했어요."} onRetry={() => void refreshMe()} />
      </div>
    );
  }

  const navLink = (on: boolean) =>
    cx(
      "inline-flex h-16 items-center gap-1.5 px-3.5 whitespace-nowrap",
      on ? "font-bold text-ink shadow-[inset_0_-2px_0_var(--ink)]" : "font-medium text-muted hover:text-ink",
    );
  const isOn = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <div className="flex h-screen min-w-[1024px] flex-col bg-bg">
      <DevBand />
      <header className="flex h-16 shrink-0 items-center gap-1 border-b border-line bg-surface px-10">
        <Link href="/chat" className="mr-8">
          <Logo />
        </Link>
        <nav aria-label="주 메뉴" className="flex items-center gap-1">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={isOn(n.href) ? "page" : undefined} className={navLink(isOn(n.href))}>
              {n.label}
              {"count" in n && n.count && <span className="text-[13px] font-semibold text-muted">{me.closet_count}</span>}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          {me.is_admin && (
            <Link href="/admin/feedback" aria-current={isOn("/admin/feedback") ? "page" : undefined} className={navLink(isOn("/admin/feedback"))}>
              피드백 관리
            </Link>
          )}
          <Link
            href="/settings"
            aria-label="설정"
            title="설정"
            aria-current={isOn("/settings") ? "page" : undefined}
            className={cx("grid size-10 place-items-center rounded-[2px]", isOn("/settings") ? "bg-fill text-ink" : "text-ink hover:bg-fill")}
          >
            <GearIcon />
          </Link>
        </div>
      </header>
      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto">{children}</main>
      {showFeedback && <FeedbackButton />}
    </div>
  );
}
