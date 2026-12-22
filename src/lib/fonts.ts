/**
 * Static font files for the PDF export. The screen uses the variable fonts; the
 * PDF needs plain TrueType, so the WOFF files from Fontsource are
 * unpacked on the fly. Only fetched when the author exports.
 */
import textRegular from '@fontsource/literata/files/literata-latin-400-normal.woff?url';
import textItalic from '@fontsource/literata/files/literata-latin-400-italic.woff?url';
import textBold from '@fontsource/literata/files/literata-latin-700-normal.woff?url';
import textBoldItalic from '@fontsource/literata/files/literata-latin-700-italic.woff?url';
import textRegularExt from '@fontsource/literata/files/literata-latin-ext-400-normal.woff?url';
import textItalicExt from '@fontsource/literata/files/literata-latin-ext-400-italic.woff?url';
import textBoldExt from '@fontsource/literata/files/literata-latin-ext-700-normal.woff?url';
import textBoldItalicExt from '@fontsource/literata/files/literata-latin-ext-700-italic.woff?url';
import displayRegular from '@fontsource/newsreader/files/newsreader-latin-400-normal.woff?url';
import displayItalic from '@fontsource/newsreader/files/newsreader-latin-400-italic.woff?url';
import displayMedium from '@fontsource/newsreader/files/newsreader-latin-500-normal.woff?url';
import displayMediumItalic from '@fontsource/newsreader/files/newsreader-latin-500-italic.woff?url';
import displayRegularExt from '@fontsource/newsreader/files/newsreader-latin-ext-400-normal.woff?url';
import displayItalicExt from '@fontsource/newsreader/files/newsreader-latin-ext-400-italic.woff?url';
import displayMediumExt from '@fontsource/newsreader/files/newsreader-latin-ext-500-normal.woff?url';
import displayMediumItalicExt from '@fontsource/newsreader/files/newsreader-latin-ext-500-italic.woff?url';
import sansRegular from '@fontsource/instrument-sans/files/instrument-sans-latin-400-normal.woff?url';
import sansMedium from '@fontsource/instrument-sans/files/instrument-sans-latin-500-normal.woff?url';
import sansSemibold from '@fontsource/instrument-sans/files/instrument-sans-latin-600-normal.woff?url';
import garamond400 from '@fontsource/eb-garamond/files/eb-garamond-latin-400-normal.woff?url';
import garamond400Ext from '@fontsource/eb-garamond/files/eb-garamond-latin-ext-400-normal.woff?url';
import garamond400i from '@fontsource/eb-garamond/files/eb-garamond-latin-400-italic.woff?url';
import garamond400iExt from '@fontsource/eb-garamond/files/eb-garamond-latin-ext-400-italic.woff?url';
import garamond700 from '@fontsource/eb-garamond/files/eb-garamond-latin-700-normal.woff?url';
import garamond700Ext from '@fontsource/eb-garamond/files/eb-garamond-latin-ext-700-normal.woff?url';
import garamond700i from '@fontsource/eb-garamond/files/eb-garamond-latin-700-italic.woff?url';
import garamond700iExt from '@fontsource/eb-garamond/files/eb-garamond-latin-ext-700-italic.woff?url';
import lora400 from '@fontsource/lora/files/lora-latin-400-normal.woff?url';
import lora400Ext from '@fontsource/lora/files/lora-latin-ext-400-normal.woff?url';
import lora400i from '@fontsource/lora/files/lora-latin-400-italic.woff?url';
import lora400iExt from '@fontsource/lora/files/lora-latin-ext-400-italic.woff?url';
import lora700 from '@fontsource/lora/files/lora-latin-700-normal.woff?url';
import lora700Ext from '@fontsource/lora/files/lora-latin-ext-700-normal.woff?url';
import lora700i from '@fontsource/lora/files/lora-latin-700-italic.woff?url';
import lora700iExt from '@fontsource/lora/files/lora-latin-ext-700-italic.woff?url';
import atkinson400 from '@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-400-normal.woff?url';
import atkinson400Ext from '@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-ext-400-normal.woff?url';
import atkinson400i from '@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-400-italic.woff?url';
import atkinson400iExt from '@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-ext-400-italic.woff?url';
import atkinson700 from '@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-700-normal.woff?url';
import atkinson700Ext from '@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-ext-700-normal.woff?url';
import atkinson700i from '@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-700-italic.woff?url';
import atkinson700iExt from '@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-ext-700-italic.woff?url';
import courier400 from '@fontsource/courier-prime/files/courier-prime-latin-400-normal.woff?url';
import courier400Ext from '@fontsource/courier-prime/files/courier-prime-latin-ext-400-normal.woff?url';
import courier400i from '@fontsource/courier-prime/files/courier-prime-latin-400-italic.woff?url';
import courier400iExt from '@fontsource/courier-prime/files/courier-prime-latin-ext-400-italic.woff?url';
import courier700 from '@fontsource/courier-prime/files/courier-prime-latin-700-normal.woff?url';
import courier700Ext from '@fontsource/courier-prime/files/courier-prime-latin-ext-700-normal.woff?url';
import courier700i from '@fontsource/courier-prime/files/courier-prime-latin-700-italic.woff?url';
import courier700iExt from '@fontsource/courier-prime/files/courier-prime-latin-ext-700-italic.woff?url';
import type { BookFont } from './bookLook';

/** `text` and `display` are the two faces of the default look; the other book fonts set text and titles alike. */
export type Family = 'text' | 'display' | 'sans' | Exclude<BookFont, 'literata'>;

const FILES: Record<string, [string, string?]> = {
  'text-400-normal': [textRegular, textRegularExt],
  'text-400-italic': [textItalic, textItalicExt],
  'text-700-normal': [textBold, textBoldExt],
  'text-700-italic': [textBoldItalic, textBoldItalicExt],
  'display-400-normal': [displayRegular, displayRegularExt],
  'display-400-italic': [displayItalic, displayItalicExt],
  'display-500-normal': [displayMedium, displayMediumExt],
  'display-500-italic': [displayMediumItalic, displayMediumItalicExt],
  'sans-400-normal': [sansRegular],
  'sans-500-normal': [sansMedium],
  'sans-600-normal': [sansSemibold],
  'garamond-400-normal': [garamond400, garamond400Ext],
  'garamond-400-italic': [garamond400i, garamond400iExt],
  'garamond-700-normal': [garamond700, garamond700Ext],
  'garamond-700-italic': [garamond700i, garamond700iExt],
  'lora-400-normal': [lora400, lora400Ext],
  'lora-400-italic': [lora400i, lora400iExt],
  'lora-700-normal': [lora700, lora700Ext],
  'lora-700-italic': [lora700i, lora700iExt],
  'atkinson-400-normal': [atkinson400, atkinson400Ext],
  'atkinson-400-italic': [atkinson400i, atkinson400iExt],
  'atkinson-700-normal': [atkinson700, atkinson700Ext],
  'atkinson-700-italic': [atkinson700i, atkinson700iExt],
  'courier-400-normal': [courier400, courier400Ext],
  'courier-400-italic': [courier400i, courier400iExt],
  'courier-700-normal': [courier700, courier700Ext],
  'courier-700-italic': [courier700i, courier700iExt],
};

const WEIGHTS: Record<Family, number[]> = { text: [400, 700], display: [400, 500], sans: [400, 500, 600], garamond: [400, 700], lora: [400, 700], atkinson: [400, 700], courier: [400, 700] };

/** The closest face we ship for a family, weight and style. */
export function faceKey(family: Family, weight: number, italic: boolean) {
  const w = WEIGHTS[family].reduce((a, b) => (Math.abs(b - weight) < Math.abs(a - weight) ? b : a));
  return `${family}-${w}-${italic && family !== 'sans' ? 'italic' : 'normal'}`;
}

export const hasExtension = (key: string) => !!FILES[key]?.[1];

const cache = new Map<string, Promise<Uint8Array>>();

/** TrueType bytes of a face; `ext` picks its Latin Extended subset. */
export function fontBytes(key: string, ext = false): Promise<Uint8Array> {
  const url = FILES[key]?.[ext ? 1 : 0];
  if (!url) return Promise.reject(new Error(`Fonte desconhecida: ${key}`));
  let bytes = cache.get(url);
  if (!bytes) {
    bytes = fetch(url)
      .then((r) => r.arrayBuffer())
      .then((b) => woffToSfnt(new Uint8Array(b)));
    cache.set(url, bytes);
  }
  return bytes;
}

async function inflate(data: Uint8Array) {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Unpacks a WOFF 1.0 file into the TrueType/OpenType font it wraps. */
async function woffToSfnt(woff: Uint8Array) {
  const v = new DataView(woff.buffer, woff.byteOffset, woff.byteLength);
  if (v.getUint32(0) !== 0x774f4646) return woff; // not 'wOFF': already a plain font
  const n = v.getUint16(12);
  const tables = Array.from({ length: n }, (_, i) => {
    const o = 44 + i * 20;
    return { tag: v.getUint32(o), offset: v.getUint32(o + 4), comp: v.getUint32(o + 8), orig: v.getUint32(o + 12), sum: v.getUint32(o + 16) };
  });
  const data = await Promise.all(
    tables.map((t) => {
      const raw = woff.subarray(t.offset, t.offset + t.comp);
      return t.comp < t.orig ? inflate(raw) : raw;
    }),
  );

  const size = tables.reduce((s, t) => s + ((t.orig + 3) & ~3), 12 + 16 * n);
  const out = new Uint8Array(size);
  const w = new DataView(out.buffer);
  let exp = 0;
  while (1 << (exp + 1) <= n) exp++;
  const range = (1 << exp) * 16;
  w.setUint32(0, v.getUint32(4));
  w.setUint16(4, n);
  w.setUint16(6, range);
  w.setUint16(8, exp);
  w.setUint16(10, n * 16 - range);
  let pos = 12 + 16 * n;
  tables.forEach((t, i) => {
    const d = 12 + 16 * i;
    w.setUint32(d, t.tag);
    w.setUint32(d + 4, t.sum);
    w.setUint32(d + 8, pos);
    w.setUint32(d + 12, t.orig);
    out.set(data[i], pos);
    pos += (t.orig + 3) & ~3;
  });
  return out;
}
