"use client";

const MAX_SIDE = 1024;

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

type Drawable = { source: CanvasImageSource; width: number; height: number; close?: () => void };

/**
 * Decode a photo for drawing. createImageBitmap first: img.decode() waits for the page to render, so an
 * upload started before switching tabs (or in a hidden pane) sat at "AI가 태그를 보고 있어요" forever.
 */
async function loadImage(file: Blob): Promise<Drawable> {
  if (typeof createImageBitmap === "function") {
    try {
      const bm = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bm, width: bm.width, height: bm.height, close: () => bm.close() };
    } catch {
      /* fall back to <img> below (e.g. a format the bitmap decoder doesn't take) */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("이미지를 읽지 못했어요.")), 20000);
      img.onload = () => {
        clearTimeout(timer);
        resolve();
      };
      img.onerror = () => {
        clearTimeout(timer);
        reject(new Error("이미지를 읽지 못했어요."));
      };
      img.src = url;
    });
    return { source: img, width: img.naturalWidth, height: img.naturalHeight };
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

/** Resize so the long side is at most `maxSide` px and encode as WebP (JPEG when WebP encoding is unsupported). */
export async function resizeForUpload(
  file: Blob,
  maxSide = MAX_SIDE,
): Promise<{ blob: Blob; contentType: "image/webp" | "image/jpeg" }> {
  const img = await loadImage(file);
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("이미지를 처리하지 못했어요.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img.source, 0, 0, w, h);
  img.close?.();

  const webp = await canvasToBlob(canvas, "image/webp", 0.85);
  // Browsers without WebP encoding silently return PNG — fall back to JPEG then.
  if (webp && webp.type === "image/webp") return { blob: webp, contentType: "image/webp" };
  const jpeg = await canvasToBlob(canvas, "image/jpeg", 0.88);
  if (!jpeg) throw new Error("이미지를 처리하지 못했어요.");
  return { blob: jpeg, contentType: "image/jpeg" };
}
