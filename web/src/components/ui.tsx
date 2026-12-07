"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { cx } from "@/lib/format";

type ButtonVariant = "primary" | "ghost" | "subtle" | "danger";
type ButtonSize = "md" | "sm";

/* Studio White: 44px buttons (small 36px), 2px corners, black primary. */
const buttonBase =
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-[2px] border border-transparent font-semibold whitespace-nowrap transition-colors disabled:opacity-40";
const buttonSizes: Record<ButtonSize, string> = {
  md: "h-11 px-5 text-[15px]",
  sm: "h-9 px-3.5 text-sm",
};
const buttonVariants: Record<ButtonVariant, string> = {
  primary: "bg-accent text-accent-ink hover:opacity-85",
  ghost: "border-line-strong bg-surface text-ink hover:bg-fill",
  subtle: "text-ink hover:bg-fill",
  danger: "border-danger bg-surface text-danger hover:bg-danger-soft",
};
export const buttonCls = (variant: ButtonVariant = "primary", size: ButtonSize = "md") =>
  cx(buttonBase, buttonSizes[size], buttonVariants[variant]);

export function Button({
  variant = "primary",
  size = "md",
  className,
  loading,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize; loading?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      disabled={props.disabled || loading}
      aria-busy={loading || undefined}
      className={cx(buttonCls(variant, size), className)}
    >
      {loading && <Spinner size={16} />}
      {children}
    </button>
  );
}

export function ButtonLink({
  href,
  variant = "primary",
  size = "md",
  className,
  children,
}: {
  href: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Link href={href} className={cx(buttonCls(variant, size), className)}>
      {children}
    </Link>
  );
}

export function Card({
  className,
  children,
  as: Tag = "section",
  ...rest
}: { className?: string; children: React.ReactNode; as?: "section" | "div" | "article" } & React.HTMLAttributes<HTMLElement>) {
  return (
    <Tag
      {...rest}
      className={cx("flex min-w-0 flex-col gap-3 rounded-[2px] border border-line bg-surface px-5 py-5", className)}
    >
      {children}
    </Tag>
  );
}

export function CardTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 text-base font-bold">
      <h2 className="flex items-center gap-2">{children}</h2>
      {right}
    </div>
  );
}

export function Chip({
  on,
  onClick,
  children,
  className,
  title,
  disabled,
}: {
  on?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
  className?: string;
  title?: string;
  disabled?: boolean;
}) {
  const cls = cx(
    "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[2px] border px-3.5 text-sm font-medium whitespace-nowrap transition-colors disabled:opacity-40",
    on ? "border-accent bg-accent text-accent-ink" : "border-[#e0e0e0] bg-surface text-ink dark:border-line-strong",
    onClick && !on && "hover:border-ink",
    className,
  );
  if (!onClick) return <span className={cls}>{children}</span>;
  return (
    <button type="button" className={cls} aria-pressed={on} onClick={onClick} title={title} disabled={disabled}>
      {children}
    </button>
  );
}

export function Badge({
  tone = "accent",
  children,
  className,
}: {
  tone?: "accent" | "good" | "warn" | "muted" | "danger";
  children: React.ReactNode;
  className?: string;
}) {
  const tones = {
    accent: "bg-accent-soft text-accent",
    good: "bg-good-soft text-good",
    warn: "bg-warn-soft text-warn",
    muted: "bg-tile text-muted",
    danger: "bg-danger-soft text-danger",
  };
  return (
    <span className={cx("inline-block rounded-[2px] px-2 py-0.5 text-[11px] font-bold whitespace-nowrap", tones[tone], className)}>
      {children}
    </span>
  );
}

export function Spinner({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className="animate-spin" aria-hidden>
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity=".25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function LoadingState({ label = "불러오는 중이에요", className }: { label?: string; className?: string }) {
  return (
    <div role="status" className={cx("flex items-center justify-center gap-2 py-10 text-muted", className)}>
      <Spinner />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  className,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("flex flex-col items-center gap-2 rounded-[2px] border border-dashed border-line-strong px-6 py-12 text-center", className)}>
      <p className="font-semibold">{title}</p>
      {description && <p className="text-sm text-muted">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
  className,
}: {
  message: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div role="alert" className={cx("flex flex-col items-center gap-3 rounded-[2px] bg-danger-soft px-6 py-6 text-center text-danger", className)}>
      <p className="font-semibold">⚠ {message}</p>
      {onRetry && (
        <Button variant="ghost" onClick={onRetry}>
          다시 시도
        </Button>
      )}
    </div>
  );
}

export function Banner({
  tone = "warn",
  children,
  onClose,
}: {
  tone?: "warn" | "good" | "accent" | "danger";
  children: React.ReactNode;
  onClose?: () => void;
}) {
  const tones = {
    warn: "bg-warn-soft text-warn",
    good: "bg-good-soft text-good",
    accent: "bg-accent-soft text-accent",
    danger: "bg-danger-soft text-danger",
  };
  return (
    <div role="status" className={cx("flex items-start justify-between gap-3 rounded-[2px] px-4 py-3 text-sm", tones[tone])}>
      <div className="min-w-0">{children}</div>
      {onClose && (
        <button type="button" onClick={onClose} aria-label="닫기" className="-my-1 grid size-7 shrink-0 place-items-center text-base font-semibold">
          ×
        </button>
      )}
    </div>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  width = 560,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  width?: number;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
    // A page kept alive in the background (cacheComponents keeps the previous route hidden) must
    // not leave its modal in the top layer: an open modal dialog makes the new page unclickable.
    return () => {
      if (d.open) d.close();
    };
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto rounded-[2px] border border-line bg-surface p-0 text-ink shadow-[0_30px_80px_rgba(0,0,0,.25)] backdrop:bg-black/40"
      style={{ width: `min(${width}px, calc(100vw - 32px))` }}
    >
      {open && (
        <div className="flex max-h-[85vh] flex-col">
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-line pr-3 pl-6">
            <h2 className="text-[17px] font-bold">{title}</h2>
            <button type="button" onClick={onClose} aria-label="닫기" className="grid size-10 place-items-center text-xl text-ink">
              ×
            </button>
          </div>
          <div className="overflow-y-auto px-6 py-5">{children}</div>
        </div>
      )}
    </dialog>
  );
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="flex flex-col gap-1.5 text-[13px]">
      <span className="font-semibold text-muted">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

/* 44px tall fields (textareas grow from there), 2px corners. */
export const inputCls =
  "min-h-11 w-full rounded-[2px] border border-[#dadada] bg-surface px-3.5 py-2.5 text-[15px] font-medium text-ink placeholder:font-normal placeholder:text-muted dark:border-line-strong";

/* Selects carry no vertical padding (the 44px/36px height centres the text); `inputCls`'s py-2.5 would
   leave a 36px select only 14px for a 20px line and cut the text. */
export const selectCls =
  "fm-select h-11 w-full rounded-[2px] border border-[#dadada] bg-surface px-3.5 text-[15px] font-medium text-ink dark:border-line-strong";

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(inputCls, props.className)} />;
}

export function Select({
  value,
  onChange,
  options,
  placeholder,
  className,
  ariaLabel,
  invalid,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { code: string | number; label: string }[];
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
  invalid?: boolean;
}) {
  return (
    <select
      aria-label={ariaLabel}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cx(selectCls, invalid && "border-warn", className)}
    >
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => (
        <option key={String(o.code)} value={String(o.code)}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** Page body padding used by every signed-in screen. */
export const pageCls = "mx-auto flex w-full max-w-[1360px] flex-col gap-5 px-10 pt-8 pb-28";

export function PageHeader({ title, right, sub }: { title: string; right?: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-wrap items-baseline gap-3">
        <h1 className="text-2xl font-bold">{title}</h1>
        {sub && <span className="text-[15px] font-medium text-muted">{sub}</span>}
      </div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
}

/** Toggle membership in a list, optionally capped. */
export function toggleIn<T>(list: T[], v: T, max?: number): T[] {
  if (list.includes(v)) return list.filter((x) => x !== v);
  if (max && list.length >= max) return list;
  return [...list, v];
}
