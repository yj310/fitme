"use client";

import { useState } from "react";
import { errorMessage } from "@/lib/api";
import type { ChatSummary } from "@/lib/types";
import { ChatMenu } from "./ChatMenu";
import { RenameField, chatTitle } from "./ChatHistoryPanel";
import { EditIcon } from "./icons";

/** "12월 7일 · 코디 3". */
function barMeta(c: ChatSummary): string {
  const d = new Date(c.updated_at);
  return [`${d.getMonth() + 1}월 ${d.getDate()}일`, c.outfit_count ? `코디 ${c.outfit_count}` : null].filter(Boolean).join(" · ");
}

/** 64px bar over the messages: the chat's title (pencil renames), its date and outfit count, ⋯ menu. */
export function ChatTitleBar({
  chat,
  onRename,
  onPin,
  onDeleteAsk,
}: {
  /** null: a new chat that has no messages yet. */
  chat: ChatSummary | null;
  onRename: (title: string) => Promise<unknown>;
  onPin: (pinned: boolean) => Promise<unknown>;
  onDeleteAsk: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = chatTitle(chat);

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-line px-8">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {editing && chat ? (
          <RenameField
            initial={chat.title ?? ""}
            className="max-w-[480px] text-[15px]"
            onCancel={() => setEditing(false)}
            onSave={(t) => {
              setEditing(false);
              void run(() => onRename(t));
            }}
          />
        ) : (
          <>
            <h1 className="clamp-2 min-w-0 text-lg leading-snug font-bold" title={title}>
              {title}
            </h1>
            {chat && (
              <button
                type="button"
                onClick={() => setEditing(true)}
                aria-label="이름 바꾸기"
                title="이름 바꾸기"
                className="grid size-9 shrink-0 place-items-center rounded-[2px] border border-line text-muted hover:border-line-strong hover:text-ink"
              >
                <EditIcon size={16} />
              </button>
            )}
            {chat && <span className="shrink-0 text-[13px] font-medium whitespace-nowrap text-muted">{barMeta(chat)}</span>}
          </>
        )}
        {error && (
          <span role="alert" className="shrink-0 text-[13px] text-danger">
            {error}
          </span>
        )}
      </div>
      {chat && (
        <ChatMenu
          label="이 대화 메뉴"
          pinned={chat.pinned}
          onRename={() => setEditing(true)}
          onPin={() => void run(() => onPin(!chat.pinned))}
          onDelete={onDeleteAsk}
          triggerClassName="grid size-9 place-items-center rounded-[2px] border border-line-strong bg-surface text-ink hover:bg-fill"
        />
      )}
    </div>
  );
}
