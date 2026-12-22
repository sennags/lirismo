import TextAlign from '@tiptap/extension-text-align';
import type { Node as PMNode } from '@tiptap/pm/model';
import { TextSelection, type Transaction } from '@tiptap/pm/state';

/** The part of a block to align, as offsets into its text, and the blanks to drop on each side of it. */
type Part = { from: number; to: number; before: number; after: number };

const isBlank = (char: string) => /\s/.test(char);

/** One character per document position, so offsets in the string are offsets in the block. */
const textOf = (block: PMNode) =>
  block.textBetween(0, block.content.size, undefined, (leaf) => (leaf.type.name === 'hardBreak' ? '\n' : '\ufffc'));

/** Fits a selection to whole words, so a loose drag never cuts one in two. Null when it holds no text. */
function partOf(text: string, from: number, to: number): Part | null {
  while (from < to && isBlank(text[from])) from++;
  while (to > from && isBlank(text[to - 1])) to--;
  if (from === to) return null;
  while (from > 0 && !isBlank(text[from - 1])) from--;
  while (to < text.length && !isBlank(text[to])) to++;
  // The new paragraph takes the place of the spaces, and of one line break, around the part.
  const before = text.slice(0, from).match(/[^\S\n]*\n?[^\S\n]*$/)![0].length;
  const after = text.slice(to).match(/^[^\S\n]*\n?[^\S\n]*/)![0].length;
  return { from, to, before, after };
}

/**
 * Aligns only the selected text. A line has a single alignment, so a part of
 * a paragraph becomes a paragraph of its own and the text around it stays as
 * it was. With just the cursor, the whole paragraph is aligned.
 */
function alignSelection(tr: Transaction, types: string[], alignment: string) {
  const { selection } = tr;
  const blocks: { node: PMNode; pos: number; part: Part | null }[] = [];
  tr.doc.nodesBetween(selection.from, selection.to, (node, pos) => {
    if (types.includes(node.type.name)) blocks.push({ node, pos, part: null });
  });

  const chosen = selection.empty
    ? []
    : blocks.filter((block) => {
        const start = block.pos + 1;
        const end = start + block.node.content.size;
        block.part = partOf(textOf(block.node), Math.max(selection.from, start) - start, Math.min(selection.to, end) - start);
        // A blank line counts when the selection runs over it, not when it only touches its edge.
        return block.part || (selection.from < start && selection.to > end);
      });
  const targets = chosen.length ? chosen : blocks;
  const steps = tr.mapping.maps.length;

  // Last to first, so the positions still to be used do not move.
  for (const { node, pos, part } of [...targets].reverse()) {
    if (node.attrs.textAlign === alignment) continue;
    let target = pos;
    if (part) {
      const start = pos + 1;
      if (part.to + part.after < node.content.size) {
        const cut = start + part.to;
        tr.delete(cut, cut + part.after).split(cut);
      }
      if (part.from - part.before > 0) {
        const cut = start + part.from - part.before;
        tr.delete(cut, start + part.from).split(cut);
        target = cut + 1;
      }
    }
    tr.setNodeAttribute(target, 'textAlign', alignment);
  }

  // Keep exactly the aligned text selected, ready for another alignment or bold.
  const first = chosen[0];
  const last = chosen[chosen.length - 1];
  if (first && tr.mapping.maps.length > steps) {
    const map = tr.mapping.slice(steps);
    const from = map.map(first.pos + 1 + (first.part?.from ?? 0), 1);
    const to = map.map(last.pos + 1 + (last.part?.to ?? 0), -1);
    const backward = selection.head < selection.anchor;
    tr.setSelection(TextSelection.create(tr.doc, backward ? to : from, backward ? from : to));
  }
  return targets.length > 0;
}

/** Paragraph alignment that respects the selection, from the toolbar and the keyboard shortcuts alike. */
export const SelectionAlign = TextAlign.extend({
  addCommands() {
    return {
      ...this.parent?.(),
      setTextAlign:
        (alignment: string) =>
        ({ tr, dispatch }) => {
          if (!this.options.alignments.includes(alignment)) return false;
          return dispatch ? alignSelection(tr, this.options.types, alignment) : true;
        },
      unsetTextAlign:
        () =>
        ({ commands }) =>
          commands.setTextAlign(this.options.defaultAlignment ?? 'left'),
    };
  },
});
