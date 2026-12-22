import { useEffect, useRef, useState } from 'react';
import type { Story } from '../db';

/** The pixels of a small copy of an image, or undefined when it cannot be read. */
async function pixelsOf(url: string, width: number, height: number): Promise<Uint8ClampedArray | undefined> {
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height).data;
  } catch {
    return undefined;
  }
}

const hex = (rgb: number[]) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** The average color of an image, from a 1 × 1 copy of it. */
export async function averageColor(url: string): Promise<string | undefined> {
  const data = await pixelsOf(url, 1, 1);
  return data && hex([data[0], data[1], data[2]]);
}

/** Pixels grayer than this say nothing about the cover's color. */
const GRAY = 0.16;
/** Less color than this in the whole copy (a black and white cover) is no color at all. */
const MIN_WEIGHT = 6;

/**
 * The liveliest color of an image: the hue that weighs the most when vivid
 * pixels count more. A black cover with red letters gives red, where the
 * average gives gray. Undefined for a cover without color.
 */
export async function vividColor(url: string): Promise<string | undefined> {
  const data = await pixelsOf(url, 48, 70);
  if (!data) return undefined;
  // Twelve slices of the color wheel: [weight, red, green, blue].
  const slices = Array.from({ length: 12 }, () => [0, 0, 0, 0]);
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    const max = Math.max(r, g, b);
    const range = max - Math.min(r, g, b);
    if (range / 255 < GRAY) continue;
    const hue = max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
    const slice = slices[Math.round(hue * 2) % 12];
    const weight = (range / 255) ** 2;
    slice[0] += weight;
    slice[1] += r * weight;
    slice[2] += g * weight;
    slice[3] += b * weight;
  }
  const [weight, ...rgb] = slices.reduce((best, s) => (s[0] > best[0] ? s : best));
  return weight < MIN_WEIGHT ? undefined : hex(rgb.map((v) => v / weight));
}

/** The average color of a cover, or the author's color while (or if) there is no image. */
export function useCoverColor(fallback: string, cover: string | undefined) {
  const [color, setColor] = useState(fallback);
  useEffect(() => {
    if (!cover) return setColor(fallback);
    let alive = true;
    averageColor(cover).then((c) => alive && setColor(c ?? fallback));
    return () => {
      alive = false;
    };
  }, [cover, fallback]);
  return color;
}

/** The wall without any story: the green of the logo. */
export const EMPTY_WALL = '#2F4A3F';
/** Colors already found, so coming back to a page does not look for them again. */
const found = new Map<string, string>();

/**
 * The color a story gives to its book and to the page: the liveliest of its
 * cover image, or the cover color the author chose. Undefined only until the
 * first one is known.
 */
export function useStoryColor(story: Pick<Story, 'id' | 'coverColor' | 'coverImage'> | undefined): string | undefined {
  const [, refresh] = useState(0);
  const last = useRef<string>(undefined);
  const image = story?.coverImage;
  // Every read of the database hands over a new Blob: the size tells images apart.
  const key = image && `${story.id}:${image.size}:${story.coverColor}`;
  const color = !story ? EMPTY_WALL : key ? found.get(key) : story.coverColor;

  useEffect(() => {
    if (!key || !image || found.has(key)) return;
    let alive = true;
    const url = URL.createObjectURL(image);
    vividColor(url).then((c) => {
      URL.revokeObjectURL(url);
      found.set(key, c ?? story!.coverColor);
      if (alive) refresh((n) => n + 1);
    });
    return () => {
      alive = false;
    };
    // `key` stands for the image and the story.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (color) last.current = color;
  return color ?? last.current;
}

/** The last color of each story of the community, to paint its page while it still loads. */
const lastOf = new Map<string, string>();
export const knownColor = (id: string) => lastOf.get(id);

/** The same for a story of the community, whose cover is already an address. */
export function useVividColor(id: string, fallback: string, cover: string | undefined): string {
  const [, refresh] = useState(0);
  const key = cover && `${id}:${cover.length}:${fallback}`;

  useEffect(() => {
    if (!key || !cover || found.has(key)) return;
    let alive = true;
    vividColor(cover).then((c) => {
      found.set(key, c ?? fallback);
      if (alive) refresh((n) => n + 1);
    });
    return () => {
      alive = false;
    };
  }, [key, cover, fallback]);

  const color = (key && found.get(key)) || fallback;
  if (id) lastOf.set(id, color);
  return color;
}
