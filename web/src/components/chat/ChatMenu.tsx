"use client";

import { useEffect, useId, useRef, useState } from "react";
import { cx } from "@/lib/format";
import { DotsIcon, EditIcon, PinIcon, TrashIcon } from "./icons";

/**
 * ⋯ menu of one chat: 이름 바꾸기 · 고정/고정 해제 · 삭제.
 * Keyboard: Enter/Space/↓ opens and focuses the first item, ↑↓ Home End move, Esc closes back to the
 * trigger, Tab or a click outside closes.
 */
export function ChatMenu({
  label,
  pinned,
  onRename,
  onPin,
  onDelete,
  triggerClassName,
  onOpenChange,
}: {
  /** Accessible name of the trigger, e.g. "'출근룩' 메뉴". */
  label: string;
  pinned: boolean;
  onRename: () => void;
  onPin: () => void;
  onDelete: () => void;
  triggerClassName?: string;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpenRaw] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const setOpen = (v: boolean) => {
    setOpenRaw(v);
    onOpenChange?.(v);
  };
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };
  const menuItems = () => Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);

  useEffect(() => {
    if (!open) return;
    menuItems()[0]?.focus();
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) {
        setOpenRaw(false);
        onOpenChange?.(false);
      }
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, onOpenChange]);

  const onMenuKey = (e: React.KeyboardEvent) => {
    const list = menuItems();
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    const go = (n: number) => {
      e.preventDefault();
      list[(n + list.length) % list.length]?.focus();
    };
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === "ArrowDown") go(i + 1);
    else if (e.key === "ArrowUp") go(i - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(list.length - 1);
    else if (e.key === "Tab") close(false);
  };

  const pick = (fn: () => void) => {
    close(false);
    fn();
  };

  const item = "flex h-10 w-full items-center gap-2.5 px-3.5 text-left text-sm whitespace-nowrap hover:bg-fill focus-visible:bg-fill focus-visible:outline-none";

  return (
    <div ref={wrapRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        title="더 보기"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={triggerClassName}
      >
        <DotsIcon />
      </button>
      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKey}
          className="absolute top-full right-0 z-30 mt-1 flex min-w-[150px] flex-col rounded-[2px] border border-line bg-surface py-0 shadow-[0_12px_30px_rgba(0,0,0,.12)]"
        >
          <button type="button" role="menuitem" tabIndex={-1} className={item} onClick={() => pick(onRename)}>
            <EditIcon size={16} />
            이름 바꾸기
          </button>
          <button type="button" role="menuitem" tabIndex={-1} className={cx(item, "border-t border-line")} onClick={() => pick(onPin)}>
            <PinIcon size={16} />
            {pinned ? "고정 해제" : "고정"}
          </button>
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={cx(item, "border-t border-line text-danger")}
            onClick={() => pick(onDelete)}
          >
            <TrashIcon size={16} />
            삭제
          </button>
        </div>
      )}
    </div>
  );
}
