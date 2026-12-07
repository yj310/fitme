"use client";

import { useState } from "react";
import { cx } from "@/lib/format";
import { ClothingIcon } from "./ClothingIcon";

/** Photo on a light-gray tile (Studio White: square corners). Falls back to a drawing. */
export function ItemThumb({
  src,
  alt,
  subcategory,
  color,
  className,
  rounded = "",
  fill,
  aspect = "square",
}: {
  src: string | null | undefined;
  alt: string;
  subcategory: string;
  color?: string;
  className?: string;
  /** Corner class, e.g. "rounded-[2px]". Studio White tiles are square by default. */
  rounded?: string;
  /** Fill the parent's box instead of keeping a ratio (for mosaic layouts). */
  fill?: boolean;
  /** Box ratio when not `fill`: 1:1, or 3:4 for clothing cards. */
  aspect?: "square" | "portrait";
}) {
  const [failed, setFailed] = useState(false);
  return (
    <div
      className={cx(
        "relative overflow-hidden bg-tile",
        fill ? "h-full w-full" : aspect === "portrait" ? "aspect-[3/4] w-full" : "aspect-square",
        rounded,
        className,
      )}
    >
      {src && !failed ? (
        // Signed Supabase URLs change hourly, so next/image optimisation is not useful here.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} className="h-full w-full object-cover" />
      ) : (
        <div role="img" aria-label={alt} className="grid h-full w-full place-items-center">
          <ClothingIcon subcategory={subcategory} color={color} size={56} className="h-3/5 w-3/5" />
        </div>
      )}
    </div>
  );
}
