import type { JSONContent } from '@tiptap/react';

export function plainText(node: JSONContent): string {
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return '\n';
  const inline = node.type === 'paragraph' || node.type === 'heading';
  return (node.content ?? []).map(plainText).join(inline ? '' : '\n');
}

export function countWords(doc: JSONContent): number {
  const words = plainText(doc).match(/[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu);
  return words ? words.length : 0;
}

/** A sentence shorter than this says little alone: the one before it comes along. */
const SHORT_SENTENCE = 30;
const MAX_SENTENCE = 140;
/** Only the end of the line is searched: the search slows down with the square of a run of "!!!!". */
const LINE_END = 2000;

/** How a chapter ends: its last sentence, cut at the start when it is a long one. Empty for a blank chapter. */
export function lastSentence(doc: JSONContent): string {
  const lines = plainText(doc).split('\n').map((l) => l.replace(/\s+/g, ' ').trim());
  // Skips blank lines and scene breaks such as "* * *".
  const line = lines.findLast((l) => /[\p{L}\p{N}]/u.test(l))?.slice(-LINE_END);
  if (!line) return '';
  const sentences = line.match(/.+?(?:[.!?…]+["”»'’)]*(?=\s|$)|$)\s*/gu) ?? [line];
  let end = sentences.pop()!;
  // Neither a bare "Sim." nor the "— disse ela." of a line of dialogue.
  while (sentences.length && (end.trim().length < SHORT_SENTENCE || /^[—–-]?\s*\p{Ll}/u.test(end))) {
    const longer = sentences.pop() + end;
    if (longer.trim().length > MAX_SENTENCE) break;
    end = longer;
  }
  end = end.trim();
  if (end.length <= MAX_SENTENCE) return end;
  const tail = end.slice(-MAX_SENTENCE);
  return `…${tail.slice(tail.indexOf(' ') + 1)}`;
}

const nf = new Intl.NumberFormat('pt-BR');
export const formatNumber = (n: number) => nf.format(n);

export function plural(n: number, one: string, many: string) {
  return `${formatNumber(n)} ${n === 1 ? one : many}`;
}

const ORDINALS = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez',
  'onze', 'doze', 'treze', 'catorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove', 'vinte'];

/** "Capítulo sete" for small numbers, "Capítulo 42" otherwise. */
export function chapterLabel(order: number) {
  return `Capítulo ${ORDINALS[order] ?? order}`;
}

export function chapterName(order: number, title: string) {
  return title.trim() || chapterLabel(order);
}

export function relativeTime(ts: number) {
  const diff = Date.now() - ts;
  const min = Math.round(diff / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} ${h === 1 ? 'hora' : 'horas'}`;
  const d = Math.round(h / 24);
  if (d < 30) return `há ${d} ${d === 1 ? 'dia' : 'dias'}`;
  return new Date(ts).toLocaleDateString('pt-BR');
}

export function fileSafe(name: string) {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'historia';
}
