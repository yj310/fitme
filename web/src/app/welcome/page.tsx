"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@/components/AppShell";
import { onboardingDone, useAuth } from "@/components/providers/AuthProvider";
import { Banner, Button, Spinner } from "@/components/ui";
import { devSession, errorMessage } from "@/lib/api";
import { isDev } from "@/lib/env";
import { getSupabase } from "@/lib/supabase";

// The project's own sample photos (docs/design/screens/img), copied to public/welcome/.
const MOSAIC = ["beige-trench-coat", "navy-knit", "light-wide-denim", "white-sneakers", "ivory-knit", "black-loafers"];

const FEATURES = [
  "내 옷 사진을 올리면 AI가 태그를 정리해요",
  "상황·날씨·추구미에 맞춰 코디 3개를 골라요",
  "“슬랙스 빼줘” 한마디로 다시 짜요",
];

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 shrink-0" aria-hidden>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function KakaoSymbol() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
      <path
        fill="#000000"
        d="M12 3C6.48 3 2 6.48 2 10.78c0 2.78 1.86 5.22 4.66 6.6-.15.52-.97 3.36-1 3.58 0 0-.02.17.09.24.11.06.24.01.24.01.32-.04 3.7-2.42 4.28-2.83.56.08 1.14.12 1.73.12 5.52 0 10-3.48 10-7.72S17.52 3 12 3Z"
      />
    </svg>
  );
}

export default function WelcomePage() {
  const { status, me, configError } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (status === "signed_in" && me) router.replace(onboardingDone(me) ? "/chat" : "/onboarding");
  }, [status, me, router]);

  const kakao = async () => {
    setBusy("kakao");
    setError(null);
    try {
      const { error: err } = await getSupabase().auth.signInWithOAuth({
        provider: "kakao",
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
          // Only nickname + profile image. No email (spec F11, 11.1).
          scopes: "profile_nickname profile_image",
        },
      });
      if (err) throw err;
    } catch (e) {
      setError(errorMessage(e) || "카카오 로그인을 시작하지 못했어요.");
      setBusy(null);
    }
  };

  const devLogin = async (account: "a" | "b") => {
    setBusy(account);
    setError(null);
    try {
      const tokens = await devSession(account);
      const { error: err } = await getSupabase().auth.setSession(tokens);
      if (err) throw err;
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="grid min-h-screen bg-bg md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      {/* Studio White 시작 A: photo mosaic left, sign-in right. Decorative, so the photos have no alt. */}
      <div aria-hidden className="grid h-[38vh] grid-cols-3 grid-rows-2 gap-[2px] md:sticky md:top-0 md:h-screen">
        {MOSAIC.map((f) => (
          <div key={f} className="relative overflow-hidden bg-tile">
            <Image src={`/welcome/${f}.webp`} alt="" fill sizes="(min-width: 768px) 18vw, 33vw" className="object-cover" />
          </div>
        ))}
      </div>

      <section className="flex flex-col justify-center px-6 py-12 sm:px-12 lg:px-[72px] lg:py-16">
        <div className="flex w-full max-w-[440px] flex-col gap-[22px]">
          <Logo />
          <h1 className="text-[28px] font-bold leading-[1.25] lg:text-[34px]">
            내 옷장으로 오늘 입을 옷을
            <br />
            같이 골라드려요
          </h1>
          <ul className="flex flex-col gap-3 text-[15px]">
            {FEATURES.map((f) => (
              <li key={f} className="flex items-start gap-2.5">
                <CheckIcon />
                {f}
              </li>
            ))}
          </ul>
          {configError && <Banner tone="danger">{configError}</Banner>}
          {error && <Banner tone="danger">{error}</Banner>}
          <button
            type="button"
            onClick={kakao}
            disabled={busy !== null || Boolean(configError)}
            aria-busy={busy === "kakao" || undefined}
            className="inline-flex h-[52px] w-full items-center justify-center gap-2.5 rounded-[6px] bg-[#FEE500] text-[16px] font-bold text-black/85 disabled:opacity-60"
          >
            {busy === "kakao" ? <Spinner size={18} /> : <KakaoSymbol />}
            카카오로 계속하기
          </button>
          <p className="text-xs leading-relaxed text-muted">
            옷 사진과 선택 입력한 신체 정보는 코디 추천에만 사용해요. 설정에서 언제든 전부 삭제할 수 있어요.
            <br />
            기본 무료 AI는 사용량 제한이 있고, 입력 내용이 AI 제공사의 제품 개선에 쓰일 수 있어요.
          </p>
          {isDev && (
            <div className="flex flex-col gap-2 border-t border-line pt-4">
              <span className="text-xs font-semibold text-warn">개발 모드 전용</span>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="ghost" size="sm" loading={busy === "a"} disabled={busy !== null} onClick={() => devLogin("a")}>
                  테스트 계정 A
                </Button>
                <Button variant="ghost" size="sm" loading={busy === "b"} disabled={busy !== null} onClick={() => devLogin("b")}>
                  테스트 계정 B
                </Button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
