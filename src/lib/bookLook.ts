import type { Chapter, Story } from '../db';
import { chapterLabel } from './text';

/*
 * How the book looks: the font of the text and the style of the chapter
 * titles (one choice for the whole story), and an optional image across the
 * top of a chapter. The story keeps only the short keys below; the rules are
 * in ChapterEditor.css, by the data-* attributes of `.sheet`.
 */

export const BOOK_FONTS = {
  literata: { label: 'Literata', note: 'O padrão do Lirismo', family: 'Literata' },
  garamond: { label: 'EB Garamond', note: 'Clássica, de livro antigo', family: 'EB Garamond' },
  lora: { label: 'Lora', note: 'Moderna, com curvas suaves', family: 'Lora' },
  atkinson: { label: 'Atkinson Hyperlegible', note: 'Sem serifa, fácil de ler', family: 'Atkinson Hyperlegible' },
  courier: { label: 'Courier Prime', note: 'Máquina de escrever', family: 'Courier Prime' },
} as const;
export type BookFont = keyof typeof BOOK_FONTS;

export const TITLE_STYLES = {
  classico: 'Clássico',
  sobrio: 'Sóbrio',
  maiusculas: 'Maiúsculas',
  esquerda: 'À esquerda',
  numero: 'Número grande',
} as const;
export type TitleStyle = keyof typeof TITLE_STYLES;

export type SheetLook = { font: BookFont; title: TitleStyle; banner: boolean };

const has = <T extends object>(options: T, key: unknown): key is keyof T => typeof key === 'string' && Object.hasOwn(options, key);

/** The story's choices; anything missing or unknown (from a newer app) is the default. */
export function sheetLook(story: Pick<Story, 'bookFont' | 'titleStyle'>, chapter?: Pick<Chapter, 'bannerId'>): SheetLook {
  return {
    font: has(BOOK_FONTS, story.bookFont) ? story.bookFont : 'literata',
    title: has(TITLE_STYLES, story.titleStyle) ? story.titleStyle : 'classico',
    banner: !!chapter?.bannerId,
  };
}

/** The attributes ChapterEditor.css reads. */
export const lookAttributes = (look: SheetLook) => ({
  'data-font': look.font,
  'data-title': look.title,
  'data-banner': look.banner ? '' : undefined,
});

export function applyLook(sheet: HTMLElement, look: SheetLook) {
  sheet.dataset.font = look.font;
  sheet.dataset.title = look.title;
  if (look.banner) sheet.dataset.banner = '';
  else delete sheet.dataset.banner;
}

/** The look a sheet on screen has now. */
export const lookOf = (sheet: HTMLElement): SheetLook => ({
  ...sheetLook({ bookFont: sheet.dataset.font as BookFont, titleStyle: sheet.dataset.title as TitleStyle }),
  banner: sheet.dataset.banner !== undefined,
});

/** What goes above the title: "Capítulo sete", or only the number. */
export const openingLabel = (order: number, title: TitleStyle) => (title === 'numero' ? String(order) : chapterLabel(order));

/** Loads a font before measuring with it; without it the pages would be counted in the fallback font. */
export async function loadBookFont(font: BookFont) {
  const { family } = BOOK_FONTS[font];
  const faces = ['400', 'italic 400', '700', 'italic 700'].map((face) => document.fonts.load(`${face} 16px "${family}"`, 'Aã'));
  // Offline, before the font was ever used: the page goes on in the fallback.
  await Promise.all(faces).catch(() => {});
  await document.fonts.ready;
}
