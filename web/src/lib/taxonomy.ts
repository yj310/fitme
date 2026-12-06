import taxonomy from "./taxonomy.json";
import type { Category } from "./types";

export interface Opt<T = string> {
  code: T;
  label: string;
}

export const T = taxonomy;

export const CATEGORIES = taxonomy.categories as Opt<Category>[];
export const SUBCATEGORIES = taxonomy.subcategories as Record<Category, Opt[]>;
export const COLORS = taxonomy.colors as (Opt & { hex: string; neutral: boolean; family: string })[];
export const PATTERNS = taxonomy.patterns as Opt[];
export const SEASONS = taxonomy.seasons as Opt[];
export const FITS = taxonomy.fits as Record<Category, Opt[]>;
export const STYLE_TAGS = taxonomy.style_tags as Opt[];
export const FORMALITY = taxonomy.formality as Opt<number>[];
export const WARMTH = taxonomy.warmth as Opt<number>[];
export const MATERIALS = taxonomy.materials as Opt[];
export const BODY_TRAITS = taxonomy.body_traits as Opt[];
export const PERSONAL_COLORS = taxonomy.personal_colors as Opt[];
export const TOP_SIZES = taxonomy.top_sizes as ("S" | "M" | "L" | "XL")[];
export const OCCASIONS = taxonomy.occasions as string[];
export const TODAY_MOODS = taxonomy.today_moods as Opt<"neat" | "comfy" | "dressy" | "warm">[];
export const TEMP_BANDS = taxonomy.temp_bands as (Opt & { temp: number })[];
export const ALL_SUBCATEGORIES: (Opt & { category: Category })[] = CATEGORIES.flatMap((c) =>
  SUBCATEGORIES[c.code].map((s) => ({ ...s, category: c.code })),
);
/** Top/outer fits used for the onboarding "선호 핏" choice. */
export const TOP_FITS = FITS.top;

const index = (opts: Opt<string | number>[]) => new Map(opts.map((o) => [String(o.code), o.label]));
const maps = {
  category: index(CATEGORIES),
  subcategory: index(ALL_SUBCATEGORIES),
  color: index(COLORS),
  pattern: index(PATTERNS),
  season: index(SEASONS),
  fit: index([...FITS.top, ...FITS.bottom, ...FITS.dress]),
  style: index(STYLE_TAGS),
  formality: index(FORMALITY),
  warmth: index(WARMTH),
  material: index(MATERIALS),
  trait: index(BODY_TRAITS),
  personalColor: index(PERSONAL_COLORS),
  mood: index(TODAY_MOODS),
  tempBand: index(TEMP_BANDS),
};

export type LabelKind = keyof typeof maps;

export function label(kind: LabelKind, code: string | number | null | undefined): string {
  if (code === null || code === undefined || code === "") return "";
  return maps[kind].get(String(code)) ?? String(code);
}

export function labels(kind: LabelKind, codes: (string | number)[] | null | undefined): string[] {
  return (codes ?? []).map((c) => label(kind, c));
}

export function colorHex(code: string): string {
  return COLORS.find((c) => c.code === code)?.hex ?? "#cccccc";
}

export function fitsFor(category: Category): Opt[] {
  return FITS[category] ?? [];
}

export function categoryOf(subcategory: string): Category | undefined {
  return ALL_SUBCATEGORIES.find((s) => s.code === subcategory)?.category;
}

/** "색 + 세부 카테고리", e.g. "차콜 가디건" (spec F03). */
export function autoName(color: string, subcategory: string): string {
  return `${label("color", color)} ${label("subcategory", subcategory)}`.trim();
}

const COLOR_ALIASES: Record<string, string> = {
  grey: "gray", 회색: "gray", 검정: "black", 검정색: "black", 흰색: "white", 백색: "white", 남색: "navy",
  하늘색: "sky_blue", 소라: "sky_blue", 크림: "ivory", 오트밀: "beige", 와인: "red", 버건디: "red", 민트: "green",
  올리브: "khaki", 라벤더: "purple", 머스타드: "yellow",
};

/** A shop's colour option ("스카이블루", "BLACK", "라이트그레이") → our colour code, or "" when unsure. */
export function colorFromOption(value: string): string {
  const norm = (s: string) => s.toLowerCase().replace(/[\s_\-/]/g, "");
  const v = norm(value);
  if (!v) return "";
  const names: [string, string][] = [
    ...COLORS.flatMap((c) => [[norm(c.label), c.code], [norm(c.code), c.code]] as [string, string][]),
    ...Object.entries(COLOR_ALIASES).map(([k, code]) => [norm(k), code] as [string, string]),
  ].sort((a, b) => b[0].length - a[0].length);
  return (names.find(([n]) => v === n) ?? names.find(([n]) => n.length >= 2 && v.includes(n)))?.[1] ?? "";
}
