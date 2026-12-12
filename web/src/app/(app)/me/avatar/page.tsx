"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/providers/AuthProvider";
import { Banner, Button, LoadingState, PageHeader, inputCls, pageCls } from "@/components/ui";
import { createAvatar, deleteAvatarImage, editAvatar, errorMessage, getAvatar, uploadImage, setCurrentAvatar } from "@/lib/api";
import { cx } from "@/lib/format";
import { resizeForUpload } from "@/lib/image";
import type { AvatarImage, AvatarState } from "@/lib/types";

/**
 * 내 아바타 (2026-12-11): start from a photo (or an AI image of me) plus my body info, or from body info
 * only, then refine it by chatting ("허리 더 잘록하게"). Every version is kept; one is current and is what
 * 입어 보기 dresses. Drawn with the user's own Gemini/OpenAI key.
 */
export default function AvatarPage() {
  const { me } = useAuth();
  const [state, setState] = useState<AvatarState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      setState(await getAvatar());
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load
    void load();
  }, [load]);

  const run = async (label: string, job: () => Promise<unknown>) => {
    setBusy(label);
    setError(null);
    try {
      await job();
      await load();
      setCreating(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  if (!state) return <div className={pageCls}>{error ? <Banner tone="danger">{error}</Banner> : <LoadingState />}</div>;
  const current = state.versions.find((v) => v.is_current) ?? state.versions[0];
  const body = [
    me?.height_cm ? `키 ${me.height_cm}cm` : null,
    ...Object.entries(me?.usual_sizes ?? {}).map(([k, v]) => (v ? `${k} ${v}` : null)),
  ].filter(Boolean);

  return (
    <div className={pageCls}>
      <PageHeader
        title="내 아바타"
        sub={state.engine ? state.engine.label : undefined}
        right={
          current && !creating ? (
            <Button variant="ghost" size="sm" onClick={() => setCreating(true)} disabled={!!busy}>
              새로 만들기
            </Button>
          ) : null
        }
      />
      {!state.engine && (
        <Banner tone="warn">
          이미지 생성에는 Gemini 또는 OpenAI 키(결제 사용 중) 필요 ·{" "}
          <Link href="/settings" className="font-semibold underline underline-offset-4">
            AI 연결
          </Link>
        </Banner>
      )}
      {error && <Banner tone="danger">{error}</Banner>}
      {busy && (
        <Banner tone="accent">
          {busy} · 이미지 만드는 중, 최대 1분
        </Banner>
      )}

      {!current || creating ? (
        <CreateOptions body={body as string[]} disabled={!state.engine || !!busy} onCreate={run} onCancel={current ? () => setCreating(false) : undefined} />
      ) : (
        <Editor state={state} current={current} busy={!!busy} onRun={run} />
      )}
    </div>
  );
}

function CreateOptions({
  body,
  disabled,
  onCreate,
  onCancel,
}: {
  body: string[];
  disabled: boolean;
  onCreate: (label: string, job: () => Promise<unknown>) => Promise<void>;
  onCancel?: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [notePhoto, setNotePhoto] = useState("");
  const [noteBody, setNoteBody] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const pick = (f: File | null) => {
    setFile(f);
    setPreview((old) => {
      if (old) URL.revokeObjectURL(old);
      return f ? URL.createObjectURL(f) : null;
    });
  };

  const fromPhoto = () =>
    onCreate("사진으로 만들기", async () => {
      if (!file) throw new Error("사진을 골라 주세요.");
      const { blob, contentType } = await resizeForUpload(file);
      const path = await uploadImage(blob, contentType);
      await createAvatar({ mode: "photo", photo_path: path, note: notePhoto.trim() || undefined });
    });
  const fromBody = () =>
    onCreate("신체 정보로 만들기", () => createAvatar({ mode: "body", note: noteBody.trim() || undefined }));

  const box = "flex flex-col gap-4 border border-line p-6";
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-5 md:grid-cols-2">
        <section className={box} aria-labelledby="mk-photo">
          <div>
            <h2 id="mk-photo" className="text-[17px] font-bold">
              사진으로 만들기
            </h2>
            <p className="mt-1 text-sm text-muted">내 전신 사진 또는 다른 AI로 만든 내 이미지 1장 + 내 신체 정보</p>
          </div>
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="grid aspect-[3/4] w-40 place-items-center overflow-hidden border border-dashed border-line-strong bg-fill text-sm text-muted"
          >
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element -- local preview of the picked file
              <img src={preview} alt="고른 사진" className="h-full w-full object-cover" />
            ) : (
              "사진 고르기"
            )}
          </button>
          <input ref={input} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0] ?? null)} />
          <textarea
            className={cx(inputCls, "min-h-20 resize-none")}
            maxLength={300}
            placeholder="추가 요청 (선택) · 예: 머리는 지금처럼, 표정은 자연스럽게"
            value={notePhoto}
            onChange={(e) => setNotePhoto(e.target.value)}
          />
          <Button onClick={() => void fromPhoto()} disabled={disabled || !file} className="self-start">
            이 사진으로 만들기
          </Button>
        </section>

        <section className={box} aria-labelledby="mk-body">
          <div>
            <h2 id="mk-body" className="text-[17px] font-bold">
              신체 정보로 만들기
            </h2>
            <p className="mt-1 text-sm text-muted">사진 없이 키·체형·치수로 비슷한 체형의 아바타</p>
          </div>
          <div className="flex flex-wrap gap-2 text-sm">
            {body.length ? (
              body.map((b) => (
                <span key={b} className="bg-fill px-3 py-1.5">
                  {b}
                </span>
              ))
            ) : (
              <span className="text-muted">신체 정보 없음 · 내 프로필에서 입력하면 더 정확해요</span>
            )}
          </div>
          <textarea
            className={cx(inputCls, "min-h-20 resize-none")}
            maxLength={300}
            placeholder="원하는 모습 (선택) · 예: 20대 여성, 긴 생머리"
            value={noteBody}
            onChange={(e) => setNoteBody(e.target.value)}
          />
          <Button onClick={() => void fromBody()} disabled={disabled} className="mt-auto self-start">
            신체 정보로 만들기
          </Button>
        </section>
      </div>
      {onCancel && (
        <Button variant="subtle" size="sm" onClick={onCancel} className="self-start">
          취소
        </Button>
      )}
      <p className="text-xs text-muted">올린 사진과 만든 이미지는 나만 볼 수 있는 저장소에 보관돼요. 연결한 내 키로 만들어요.</p>
    </div>
  );
}

function Editor({
  state,
  current,
  busy,
  onRun,
}: {
  state: AvatarState;
  current: AvatarImage;
  busy: boolean;
  onRun: (label: string, job: () => Promise<unknown>) => Promise<void>;
}) {
  const [msg, setMsg] = useState("");
  const [shown, setShown] = useState<AvatarImage>(current);
  const composing = useRef(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- follow the newest current version
    setShown(current);
  }, [current]);

  const send = () => {
    const text = msg.trim();
    if (!text || busy) return;
    setMsg("");
    void onRun("다듬기", () => editAvatar(shown.id, text));
  };
  const history = [...state.versions].reverse();

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
      <div className="flex flex-col gap-3">
        <div className="relative mx-auto aspect-[2/3] w-full max-w-[48vh] overflow-hidden bg-tile">
          {shown.image_url && (
            // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
            <img src={shown.image_url} alt="내 아바타" className="absolute inset-0 h-full w-full object-contain" />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {shown.is_current ? (
            <span className="text-sm font-semibold">✓ 지금 아바타 · 입어 보기에 사용</span>
          ) : (
            <Button size="sm" onClick={() => void onRun("버전 바꾸기", () => setCurrentAvatar(shown.id))} disabled={busy}>
              이 버전 사용
            </Button>
          )}
          {!shown.is_current && (
            <Button
              size="sm"
              variant="subtle"
              disabled={busy}
              onClick={() => void onRun("삭제", () => deleteAvatarImage(shown.id))}
            >
              삭제
            </Button>
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <h2 className="text-[17px] font-bold">대화로 다듬기</h2>
        <ol className="flex flex-col gap-3">
          {history.map((v, i) => (
            <li key={v.id} className="flex flex-col gap-2">
              {v.prompt && v.source === "edit" && (
                <p className="self-end bg-bubble px-4 py-2.5 text-sm text-bubble-ink">{v.prompt}</p>
              )}
              <button
                type="button"
                onClick={() => setShown(v)}
                className={cx(
                  "flex items-center gap-3 self-start border p-2 pr-4 text-left text-sm",
                  shown.id === v.id ? "border-ink" : "border-line hover:border-line-strong",
                )}
              >
                <span className="block h-20 w-15 shrink-0 overflow-hidden bg-tile">
                  {v.image_url && (
                    // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                    <img src={v.image_url} alt="" className="h-full w-full object-cover" />
                  )}
                </span>
                <span className="flex flex-col">
                  <b className="font-semibold">
                    버전 {i + 1}
                    {v.is_current && " · 사용 중"}
                  </b>
                  <span className="text-muted">
                    {v.source === "photo" ? "사진으로 만듦" : v.source === "body" ? "신체 정보로 만듦" : "다듬음"}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ol>
        <div className="flex gap-2 border-t border-line pt-4">
          <input
            className={inputCls}
            maxLength={300}
            placeholder="예: 머리를 어깨까지, 허리를 더 잘록하게, 피부톤 조금 밝게"
            value={msg}
            onChange={(e) => setMsg(e.target.value)}
            onCompositionStart={() => (composing.current = true)}
            onCompositionEnd={() => (composing.current = false)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !composing.current && !e.nativeEvent.isComposing) send();
            }}
            aria-label="아바타 다듬기 요청"
          />
          <Button onClick={send} disabled={busy || !msg.trim() || !state.engine}>
            보내기
          </Button>
        </div>
        <p className="text-xs text-muted">고른 버전을 기준으로 바꿔요. 새 버전은 자동으로 지금 아바타가 돼요.</p>
      </div>
    </div>
  );
}
