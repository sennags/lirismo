import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { EditorContent, getSchema, useEditor, type JSONContent } from '@tiptap/react';
import { contentExtensions } from '../editor/extensions';
import { Pagination } from '../editor/pagination';
import { loadBookFont, lookAttributes, type SheetLook } from '../lib/bookLook';
import { publishableDoc, usePublishedCover } from '../sync/community';
import { useCoverUrl } from './Cover';
import { StoryText } from './StoryText';
import '../pages/ChapterEditor.css';

type Props = {
  /** Above the title: the story's name, or the chapter's number. */
  eyebrow: string;
  title: string;
  content: JSONContent;
  /** The author's choices for the book. */
  look: SheetLook;
  /** The chapter's image, in Storage. */
  bannerPath: string | null;
};

/**
 * A published chapter in the pages of the book: the author's own sheet, read
 * only, so every page has its full size and breaks where it did for the author.
 * A text the editor could not have made (the server takes any JSON) is shown
 * by StoryText instead, on one sheet as long as the text.
 */
export function ChapterPages(props: Props) {
  const { eyebrow, title, content } = props;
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

  if (doc) return <Pages {...props} content={doc} />;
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

/** Title sizes to try: the first is the style's own, the last fits the longest title allowed. */
const TITLE_SCALES = [1, 0.82, 0.68, 0.55, 0.45, 0.36];

function Pages({ eyebrow, title, content, look, bannerPath }: Props) {
  const bannerUrl = useCoverUrl(usePublishedCover(bannerPath));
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
      h1.style.fontSize = '';
      const full = parseFloat(getComputedStyle(h1).fontSize);
      for (const scale of TITLE_SCALES) {
        h1.style.fontSize = `${full * scale}px`;
        if (el.scrollHeight <= el.clientHeight) break;
      }
    };
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    document.fonts.ready.then(fit);
    return () => ro.disconnect();
  }, [title]);

  // The pages may have been laid out before the font arrived.
  useEffect(() => {
    let alive = true;
    loadBookFont(look.font).then(() => {
      if (alive && editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr);
    });
    return () => {
      alive = false;
    };
  }, [look.font, editor]);

  return (
    <article className="sheet" {...lookAttributes(look)}>
      <header className="sheet-heading" ref={head}>
        {look.banner && (bannerUrl ? <img className="sheet-banner" src={bannerUrl} alt="" /> : <span className="sheet-banner" />)}
        <p className="sheet-eyebrow">{eyebrow}</p>
        <h1 className="sheet-title">{title}</h1>
      </header>
      <EditorContent editor={editor} />
    </article>
  );
}
