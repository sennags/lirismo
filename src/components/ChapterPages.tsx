import { useLayoutEffect, useMemo, useRef } from 'react';
import { EditorContent, getSchema, useEditor, type JSONContent } from '@tiptap/react';
import { contentExtensions } from '../editor/extensions';
import { Pagination } from '../editor/pagination';
import { lookAttributes, sheetLook } from '../lib/bookLook';
import { publishableDoc } from '../sync/community';
import { StoryText } from './StoryText';
import '../pages/ChapterEditor.css';

type Props = {
  /** Above the title: the story's name. */
  eyebrow: string;
  title: string;
  content: JSONContent;
};

/**
 * A published chapter in the pages of the book: the author's own sheet, read
 * only, so every page has its full size and breaks where it did for the author.
 * A text the editor could not have made (the server takes any JSON) is shown
 * by StoryText instead, on one sheet as long as the text.
 */
export function ChapterPages({ eyebrow, title, content }: Props) {
  const doc = useMemo(() => {
    try {
      const clean = publishableDoc(content);
      getSchema(contentExtensions()).nodeFromJSON(clean).check();
      return clean;
    } catch (err) {
      console.warn('Capítulo fora do formato do editor', err);
      return null;
    }
  }, [content]);

  if (doc) return <Pages eyebrow={eyebrow} title={title} content={doc} />;
  return (
    <article className="reader-sheet">
      <header className="reader-chapter-head">
        <span className="eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
      </header>
      <StoryText doc={content} />
    </article>
  );
}

/** Title sizes to try, in book points: the first is the editor's, the last fits the longest title allowed. */
const TITLE_SIZES = [22, 18, 15, 12, 10, 8];

function Pages({ eyebrow, title, content }: Props) {
  const head = useRef<HTMLElement>(null);
  const editor = useEditor({
    extensions: [...contentExtensions(), Pagination],
    content,
    editable: false,
    editorProps: { attributes: { class: 'prose', role: 'document', 'aria-label': 'Texto do capítulo' } },
  });

  // The space for the title is fixed, so a long one gets smaller instead of running over the text.
  useLayoutEffect(() => {
    const el = head.current!;
    const h1 = el.querySelector('h1')!;
    const fit = () => {
      for (const size of TITLE_SIZES) {
        h1.style.fontSize = `calc(${size} * var(--u))`;
        if (el.scrollHeight <= el.clientHeight) break;
      }
    };
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    document.fonts.ready.then(fit);
    return () => ro.disconnect();
  }, [title]);

  return (
    <article className="sheet" {...lookAttributes(sheetLook({}))}>
      <header className="sheet-heading" ref={head}>
        <p className="sheet-eyebrow">{eyebrow}</p>
        <h1 className="sheet-title">{title}</h1>
      </header>
      <EditorContent editor={editor} />
    </article>
  );
}
