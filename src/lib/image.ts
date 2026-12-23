/*
 * Images are re-encoded in the browser before they are kept or sent: smaller
 * files for the account's Storage, and without the EXIF data (the GPS of a
 * phone photo). Always JPEG: Safari cannot make WebP and would hand back a PNG.
 */

/** A part of an image, in the image's own pixels. */
export type Crop = { x: number; y: number; width: number; height: number };

/** Draws `crop` of the image at width × height, halving first so a big shrink stays sharp. */
async function encode(image: ImageBitmap, crop: Crop, width: number, height: number, quality: number): Promise<Blob> {
  let source: CanvasImageSource = image;
  let { x, y, width: w, height: h } = crop;
  while (w / 2 >= width && h / 2 >= height) {
    const half = document.createElement('canvas');
    half.width = Math.round(w / 2);
    half.height = Math.round(h / 2);
    const ctx = half.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, x, y, w, h, 0, 0, half.width, half.height);
    source = half;
    [x, y, w, h] = [0, 0, half.width, half.height];
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  // JPEG has no transparency: a transparent PNG goes on white, not black.
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, x, y, w, h, 0, 0, width, height);
  image.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  if (!blob) throw new Error('canvas');
  return blob;
}

/** A JPEG of the chosen part of the image, at width × height. */
export async function cutJpeg(file: Blob, crop: Crop, width: number, height: number, quality: number) {
  return encode(await createImageBitmap(file), crop, width, height, quality);
}

/**
 * A JPEG that fills at most width × height, the way a cover is shown
 * (background-size: cover): scaled down, never up, keeping the proportion,
 * with the edges that would not show cut off evenly.
 */
export async function fillJpeg(file: Blob, width: number, height: number, quality: number) {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, Math.max(width / image.width, height / image.height));
  const outW = Math.max(1, Math.min(width, Math.round(image.width * scale)));
  const outH = Math.max(1, Math.min(height, Math.round(image.height * scale)));
  const cropW = outW / scale;
  const cropH = outH / scale;
  const crop = { x: (image.width - cropW) / 2, y: (image.height - cropH) / 2, width: cropW, height: cropH };
  return encode(image, crop, outW, outH, quality);
}

/*
 * Book covers. Most are shown up to 200 CSS px wide, where
 * 400 × 576 stays sharp on 2x screens, in a few dozen KB.
 */
export const COVER_WIDTH = 400;
export const COVER_HEIGHT = 576;
/** Covers kept before they were made smaller are shrunk when they sync. */
export const COVER_MAX_BYTES = 300 * 1024;

export const shrinkCover = (file: Blob) => fillJpeg(file, COVER_WIDTH, COVER_HEIGHT, 0.82);

/*
 * The cover the Home shows, kept in the publication itself as a data URL:
 * the big cover of the mosaic is about 240 CSS px wide. About 9 KB for a
 * photo; the server takes up to THUMB_MAX characters (supabase/schema.sql).
 */
const THUMB_WIDTH = 240;
const THUMB_HEIGHT = 346;
const THUMB_MAX = 32000;

/**
 * The small cover as a data URL; empty when it does not fit even at the lowest
 * quality. `hash` is the whole cover's (blobHash), written inside the JPEG as
 * a comment: it tells which cover readers see (thumbHash).
 */
export async function coverThumb(file: Blob, hash: string): Promise<string> {
  for (const quality of [0.65, 0.45, 0.25]) {
    const url = await dataUrl(await withComment(await fillJpeg(file, THUMB_WIDTH, THUMB_HEIGHT, quality), HASH_MARK + hash));
    if (url.length <= THUMB_MAX) return url;
  }
  return '';
}

const HASH_MARK = 'lirismo:';

/** The hash of the cover a small one was made from; undefined in those made before it was written there. */
export function thumbHash(url: string | null | undefined): string | undefined {
  const base64 = url?.split(',')[1];
  if (!base64) return undefined;
  try {
    // The comment is at the start of the file.
    return atob(base64.slice(0, 400)).match(/lirismo:([0-9a-f]{64})/)?.[1];
  } catch {
    return undefined;
  }
}

/** The JPEG with a comment (ASCII) right after its first segment, the JFIF header. */
async function withComment(jpeg: Blob, text: string): Promise<Blob> {
  const head = new DataView(await jpeg.slice(0, 6).arrayBuffer());
  const at = head.getUint16(2) === 0xffe0 ? 4 + head.getUint16(4) : 2;
  const size = text.length + 2;
  return new Blob([jpeg.slice(0, at), new Uint8Array([0xff, 0xfe, size >> 8, size & 0xff]), text, jpeg.slice(at)], { type: jpeg.type });
}

/** What tells one image from another. */
export async function blobHash(blob: Blob) {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/*
 * The image across the top of a chapter: as wide as the book's page and as
 * tall as BANNER_H (book.ts), at 2.7 px per point. About 30 KB for a photo.
 */
export const BANNER_WIDTH = 1058;
export const BANNER_HEIGHT = 400;
export const cutBanner = (file: Blob, crop: Crop) => cutJpeg(file, crop, BANNER_WIDTH, BANNER_HEIGHT, 0.8);
