import type { PhotoRole } from "@/lib/types";

const ROLE: Record<PhotoRole, string> = { worn: "내가 입은", model: "모델 착용", product: "상품" };

/** "내가 입은" / "모델 착용 · 다른 색" … */
export function photoLabel(role: PhotoRole, otherColor: boolean): string {
  return ROLE[role] + (otherColor && role !== "worn" ? " · 다른 색" : "");
}

export const PHOTO_ROLES: { code: PhotoRole; label: string }[] = [
  { code: "worn", label: "내가 입은" },
  { code: "model", label: "모델 착용" },
  { code: "product", label: "상품" },
];
