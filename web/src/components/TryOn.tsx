"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { errorMessage, getTryons, makeTryon } from "@/lib/api";
import type { AvatarImage, OutfitCard } from "@/lib/types";
import { Banner, Button, Modal, Spinner } from "./ui";

/** 입어 보기: my current avatar wearing a saved outfit, drawn with my own Gemini/OpenAI key. */
export function TryOnButton({ outfit }: { outfit: OutfitCard }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        입어 보기
      </Button>
      {open && <TryOnModal outfit={outfit} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Big view with earlier results and "다시 입혀 보기". `onMade` hears about each new image. */
export function TryOnModal({
  outfit,
  onClose,
  onMade,
}: {
  outfit: OutfitCard;
  onClose: () => void;
  onMade?: (img: AvatarImage) => void;
}) {
  const [list, setList] = useState<AvatarImage[] | null>(null);
  const [shown, setShown] = useState<AvatarImage | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ code?: string; message: string } | null>(null);

  useEffect(() => {
    let alive = true;
    getTryons(outfit.id)
      .then((r) => {
        if (!alive) return;
        setList(r.tryons);
        setShown(r.tryons[0] ?? null);
      })
      .catch((e) => alive && setError({ message: errorMessage(e) }));
    return () => {
      alive = false;
    };
  }, [outfit.id]);

  const make = async () => {
    setBusy(true);
    setError(null);
    try {
      const img = await makeTryon(outfit.id);
      setList((l) => [img, ...(l ?? [])]);
      setShown(img);
      onMade?.(img);
    } catch (e) {
      const code = (e as { code?: string }).code;
      setError({ code, message: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open title={`입어 보기 · ${outfit.title}`} onClose={onClose} width={760}>
      <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_220px]">
        <div className="relative mx-auto grid aspect-[2/3] w-full max-w-[48vh] place-items-center overflow-hidden bg-tile">
          {busy ? (
            <span className="flex flex-col items-center gap-3 text-sm text-muted">
              <Spinner />
              입히는 중 · 최대 1분
            </span>
          ) : shown?.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
            <img src={shown.image_url} alt={`${outfit.title} 입은 모습`} className="absolute inset-0 h-full w-full object-contain" />
          ) : (
            <span className="px-6 text-center text-sm text-muted">{list === null ? "불러오는 중" : "아직 입혀 본 이미지 없음"}</span>
          )}
        </div>
        <div className="flex flex-col gap-4">
          <Button onClick={() => void make()} loading={busy}>
            {list?.length ? "다시 입혀 보기" : "입혀 보기"}
          </Button>
          {error && (
            <Banner tone="danger">
              {error.message}
              {error.code === "NO_AVATAR" && (
                <>
                  {" "}
                  <Link href="/me/avatar" className="font-semibold underline underline-offset-4">
                    내 아바타 만들기
                  </Link>
                </>
              )}
            </Banner>
          )}
          {list && list.length > 1 && (
            <div className="grid grid-cols-3 gap-2">
              {list.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setShown(t)}
                  aria-label="이전 결과 보기"
                  className={`aspect-[2/3] overflow-hidden bg-tile ${shown?.id === t.id ? "outline-2 outline-ink" : ""}`}
                >
                  {t.image_url && (
                    // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                    <img src={t.image_url} alt="" className="h-full w-full object-cover" />
                  )}
                </button>
              ))}
            </div>
          )}
          <p className="text-xs text-muted">지금 아바타에 이 코디 옷 사진들을 입혀요. 연결한 내 키(Gemini·OpenAI)로 만들어요.</p>
        </div>
      </div>
    </Modal>
  );
}
