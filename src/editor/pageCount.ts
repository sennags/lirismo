import { Editor } from '@tiptap/react';
import { db, type Chapter, type Story } from '../db';
import { loadBookFont, sheetLook, type SheetLook } from '../lib/bookLook';
import { contentExtensions } from './extensions';
import { layoutPages, measureSheet, refGeometry } from './layout';

/** Page count of a chapter's text in the book format, laid out off screen. */
export function bookPagesOf(content: Chapter['content'], look: SheetLook) {
  const g = refGeometry(look.banner);
  const { heading, body } = measureSheet(g, look);
  const editor = new Editor({ element: body, extensions: contentExtensions(), content, editable: false, editorProps: { attributes: { class: 'prose' } } });
  try {
    return layoutPages(heading.getBoundingClientRect().top, editor.view.dom, editor.state.doc, g)?.pages ?? 1;
  } finally {
    editor.destroy();
    body.replaceChildren();
  }
}

/**
 * Recounts the pages of every chapter, one at a time between frames, so page
 * numbers stay right for chapters not opened since the format or the font changed.
 * A chapter edited meanwhile is left to the editor, which counts it itself.
 */
export async function refreshPageCounts(story: Story, chapters: Chapter[], stopped: () => boolean) {
  await loadBookFont(sheetLook(story).font);
  for (const c of chapters) {
    await new Promise((r) => setTimeout(r, 0));
    if (stopped()) return;
    const pages = bookPagesOf(c.content, sheetLook(story, c));
    if (pages === c.pageCount) continue;
    await db.transaction('rw', db.chapters, async () => {
      const fresh = await db.chapters.get(c.id);
      if (fresh && fresh.updatedAt === c.updatedAt) await db.chapters.update(c.id, { pageCount: pages });
    });
  }
}
