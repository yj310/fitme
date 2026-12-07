"use client";

import { useState } from "react";
import { cx } from "@/lib/format";
import {
  CATEGORIES,
  COLORS,
  FORMALITY,
  MATERIALS,
  PATTERNS,
  SEASONS,
  STYLE_TAGS,
  SUBCATEGORIES,
  WARMTH,
  autoName,
  fitsFor,
} from "@/lib/taxonomy";
import type { Category, TagSuggestion } from "@/lib/types";
import { Chip, inputCls, Select, toggleIn } from "../ui";

export interface TagDraft extends TagSuggestion {
  name: string;
  nameEdited: boolean;
  brand: string;
  size_label: string;
  memo: string;
}

export const LOW_CONFIDENCE = 0.6;

export function emptyDraft(): TagDraft {
  return {
    category: "top",
    subcategory: "tshirt_short",
    color: "white",
    pattern: "solid",
    fit: "regular",
    material: null,
    seasons: [],
    style_tags: [],
    formality: 2,
    warmth: 2,
    name: autoName("white", "tshirt_short"),
    nameEdited: false,
    brand: "",
    size_label: "",
    memo: "",
  };
}

export function draftFromTags(tags: TagSuggestion, name?: string): TagDraft {
  return {
    ...tags,
    material: tags.material ?? null,
    name: name || autoName(tags.color, tags.subcategory),
    nameEdited: false,
    brand: "",
    size_label: "",
    memo: "",
  };
}

/** Which tag fields differ — used to decide tag_source "ai" vs "user_edited". */
export function tagsChanged(a: TagSuggestion, b: TagSuggestion): boolean {
  const keys: (keyof TagSuggestion)[] = [
    "category",
    "subcategory",
    "color",
    "pattern",
    "fit",
    "material",
    "formality",
    "warmth",
  ];
  if (keys.some((k) => (a[k] ?? null) !== (b[k] ?? null))) return true;
  const set = (x: string[]) => [...x].sort().join(",");
  return set(a.seasons) !== set(b.seasons) || set(a.style_tags) !== set(b.style_tags);
}

/** Studio White field: 13px grey label on top (with the AI's '확인 필요' mark), control below. */
function Field({
  label,
  conf,
  group,
  children,
}: {
  label: string;
  conf?: number;
  /** Chip / segment groups get a labelled group instead of a <label>. */
  group?: boolean;
  children: React.ReactNode;
}) {
  const low = isLow(conf);
  const head = (
    <span className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold text-muted">
      {label}
      {low && <ConfMark />}
    </span>
  );
  if (group)
    return (
      <div role="group" aria-label={a11yLabel(label, conf)} className="flex min-w-0 flex-col gap-1.5">
        {head}
        {children}
      </div>
    );
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      {head}
      {children}
    </label>
  );
}

/** The AI was unsure: a small mark next to the label (no cream fill; grey with the warn ink). */
function ConfMark() {
  return <span className="bg-warn-soft px-1.5 text-[11px] leading-[18px] font-bold text-warn">확인 필요</span>;
}

const isLow = (conf?: number) => conf !== undefined && conf < LOW_CONFIDENCE;
const a11yLabel = (label: string, conf?: number) =>
  conf === undefined ? label : `${label}, AI 확신 ${Math.round(conf * 100)}%${isLow(conf) ? ", 확인 필요" : ""}`;

/** Two fields side by side when the form is wide enough; stacked in a narrow column so no select cuts its text. */
const row2 = "grid grid-cols-1 gap-x-2.5 gap-y-3.5 @xs:grid-cols-2";

function Seg({
  value,
  options,
  onChange,
}: {
  value: number;
  options: { code: number; label: string }[];
  onChange: (v: 1 | 2 | 3) => void;
}) {
  return (
    <div className="grid h-11 grid-cols-3 rounded-[2px] border border-ink">
      {options.map((o, i) => (
        <button
          key={o.code}
          type="button"
          aria-pressed={value === o.code}
          onClick={() => onChange(o.code as 1 | 2 | 3)}
          className={cx(
            "min-w-0 px-1 text-sm font-semibold",
            i > 0 && "border-l border-ink",
            value === o.code ? "bg-accent text-accent-ink" : "bg-surface text-ink hover:bg-fill",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function TagForm({
  value,
  onChange,
  confidence,
  showExtras = true,
  compact = false,
}: {
  value: TagDraft;
  onChange: (d: TagDraft) => void;
  confidence?: Record<string, number>;
  showExtras?: boolean;
  /** Show only 카테고리·세부 종류·색·핏·계절; the rest folds under '더 보기' (feedback #18: too much to read). */
  compact?: boolean;
}) {
  const set = (patch: Partial<TagDraft>) => {
    const next = { ...value, ...patch };
    if (!next.nameEdited && (patch.color || patch.subcategory)) next.name = autoName(next.color, next.subcategory);
    onChange(next);
  };
  const c = confidence ?? {};
  // A folded field the AI was unsure about opens the fold, so nothing that needs a look stays hidden.
  const unsure = ["pattern", "style_tags", "formality", "warmth", "material"].some((k) => (c[k] ?? 1) < LOW_CONFIDENCE);
  const [more, setMore] = useState(false);
  const open = !compact || more || unsure;

  const changeCategory = (cat: Category) => {
    const sub = SUBCATEGORIES[cat][0].code;
    const fit = fitsFor(cat)[0]?.code ?? "none";
    set({ category: cat, subcategory: sub, fit });
  };
  const hex = COLORS.find((x) => x.code === value.color)?.hex;

  return (
    <div className="@container flex flex-col gap-3.5">
      <div className={row2}>
        <Field label="카테고리" conf={c.category}>
          <Select
            ariaLabel={a11yLabel("카테고리", c.category)}
            invalid={isLow(c.category)}
            className={isLow(c.category) ? "!border-warn" : undefined}
            value={value.category}
            onChange={(v) => changeCategory(v as Category)}
            options={CATEGORIES}
          />
        </Field>
        <Field label="세부 종류" conf={c.subcategory}>
          <Select
            ariaLabel={a11yLabel("세부 종류", c.subcategory)}
            invalid={isLow(c.subcategory)}
            className={isLow(c.subcategory) ? "!border-warn" : undefined}
            value={value.subcategory}
            onChange={(v) => set({ subcategory: v })}
            options={SUBCATEGORIES[value.category]}
          />
        </Field>
      </div>
      <div className={row2}>
        <Field label="색" conf={c.color}>
          <span className="relative block">
            <span
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 rounded-full border border-black/15"
              style={{ background: hex }}
            />
            <Select
              ariaLabel={a11yLabel("색", c.color)}
              invalid={isLow(c.color)}
              value={value.color}
              onChange={(v) => set({ color: v })}
              options={COLORS}
              className={cx("!pl-10", isLow(c.color) && "!border-warn")}
            />
          </span>
        </Field>
        <Field label="핏" conf={c.fit}>
          <Select
            ariaLabel={a11yLabel("핏", c.fit)}
            invalid={isLow(c.fit)}
            className={isLow(c.fit) ? "!border-warn" : undefined}
            value={value.fit}
            onChange={(v) => set({ fit: v })}
            options={fitsFor(value.category)}
          />
        </Field>
      </div>
      <Field label="계절" conf={c.seasons} group>
        <div className="flex flex-wrap gap-2">
          {SEASONS.map((s) => (
            <Chip key={s.code} on={value.seasons.includes(s.code)} onClick={() => set({ seasons: toggleIn(value.seasons, s.code) })}>
              {s.label}
            </Chip>
          ))}
        </div>
      </Field>
      {compact && !unsure && (
        <button
          type="button"
          className="self-start py-1 text-left text-xs font-semibold text-muted underline underline-offset-2 hover:text-ink"
          onClick={() => setMore((v) => !v)}
          aria-expanded={more}
        >
          {more ? "접기" : `더 보기 (패턴·스타일·격식·보온·소재${showExtras ? "·이름·브랜드·사이즈·메모" : ""})`}
        </button>
      )}
      {open && (
        <>
          <div className={row2}>
            <Field label="패턴" conf={c.pattern}>
              <Select
                ariaLabel={a11yLabel("패턴", c.pattern)}
                invalid={isLow(c.pattern)}
                className={isLow(c.pattern) ? "!border-warn" : undefined}
                value={value.pattern}
                onChange={(v) => set({ pattern: v })}
                options={PATTERNS}
              />
            </Field>
            <Field label="소재" conf={c.material}>
              <Select
                ariaLabel={a11yLabel("소재", c.material)}
                invalid={isLow(c.material)}
                className={isLow(c.material) ? "!border-warn" : undefined}
                value={value.material ?? ""}
                onChange={(v) => set({ material: v || null })}
                options={MATERIALS}
                placeholder="선택 안 함"
              />
            </Field>
          </div>
          <Field label="스타일" conf={c.style_tags} group>
            <div className="flex flex-wrap gap-2">
              {STYLE_TAGS.map((s) => (
                <Chip
                  key={s.code}
                  on={value.style_tags.includes(s.code)}
                  onClick={() => set({ style_tags: toggleIn(value.style_tags, s.code, 3) })}
                >
                  {s.label}
                </Chip>
              ))}
            </div>
          </Field>
          <div className={row2}>
            <Field label="격식" conf={c.formality} group>
              <Seg value={value.formality} options={FORMALITY} onChange={(v) => set({ formality: v })} />
            </Field>
            <Field label="보온" conf={c.warmth} group>
              <Seg value={value.warmth} options={WARMTH} onChange={(v) => set({ warmth: v })} />
            </Field>
          </div>
          {showExtras && (
            <>
              <Field label="이름">
                <input
                  className={inputCls}
                  value={value.name}
                  onChange={(e) => onChange({ ...value, name: e.target.value, nameEdited: true })}
                />
              </Field>
              <div className={row2}>
                <Field label="브랜드">
                  <input className={inputCls} value={value.brand} onChange={(e) => set({ brand: e.target.value })} placeholder="선택" />
                </Field>
                <Field label="사이즈">
                  <input
                    className={inputCls}
                    value={value.size_label}
                    onChange={(e) => set({ size_label: e.target.value })}
                    placeholder="선택"
                  />
                </Field>
              </div>
              <Field label="메모">
                <input className={inputCls} value={value.memo} onChange={(e) => set({ memo: e.target.value })} placeholder="선택" />
              </Field>
            </>
          )}
        </>
      )}
    </div>
  );
}
