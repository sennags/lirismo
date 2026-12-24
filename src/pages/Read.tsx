import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Link, useParams } from 'react-router-dom';
import { useAccount } from '../components/AccountDialogs';
import { ask, tell } from '../components/Ask';
import { Cover, useCoverUrl } from '../components/Cover';
import { Icon, type IconName } from '../components/Icon';
import { Logo } from '../components/Logo';
import { ChapterPages } from '../components/ChapterPages';
import { TopBar } from '../components/TopBar';
import { openingLabel, sheetLook, type BookFont, type TitleStyle } from '../lib/bookLook';
import { EMPTY_WALL, knownColor, useVividColor } from '../lib/coverColor';
import { thumbHash } from '../lib/image';
import { useOpening } from '../lib/opening';
import { chapterLabel, chapterName, plural } from '../lib/text';
import { duration, markRead, minutesOf, useReadingProgress } from '../lib/reading';
import { setSettings, THEME_LABEL, useSettings, type Theme } from '../lib/settings';
import {
  getPublication,
  getPublishedChapter,
  moderateStory,
  useCoverUpdates,
  usePublishedCover,
  type Publication,
  type PublishedChapter,
  type PublishedChapterInfo,
} from '../sync/community';
import { supabase } from '../sync/supabase';
import './Library.css';
import './Read.css';

type Loaded = { publication: Publication; chapters: PublishedChapterInfo[] };

/** #/ler/:pubId — a published story; #/ler/:pubId/:chapterId — one of its chapters. */
export function Read() {
  const { pubId = '', chapterId } = useParams();
  // undefined while loading; null when it is not (or no longer) published.
  const [story, setStory] = useState<Loaded | null>();
  const [failed, setFailed] = useState(false);
  useOpening(story === undefined && !failed);

  useEffect(() => {
    if (!supabase) return setStory(null);
    let alive = true;
    setFailed(false);
    getPublication(pubId).then(
      (s) => alive && setStory(s),
      (err) => {
        console.error(err);
        if (alive) setFailed(true);
      },
    );
    return () => {
      alive = false;
    };
  }, [pubId]);

  // The author changed the cover and came here before it went up.
  useCoverUpdates((cover) =>
    setStory((old) => (old?.publication.id === cover.id ? { ...old, publication: { ...old.publication, ...cover } } : old)),
  );

  const trouble = failed
    ? 'Não deu para abrir a história agora. Confira a internet e recarregue a página.'
    : story === null && 'Esta história não está mais publicada, ou o endereço está errado.';

  if (!chapterId) {
    if (story && !trouble) return <StoryPage key={story.publication.id} story={story} onTakenDown={() => setStory(null)} />;
    return (
      <Wall color={knownColor(pubId) ?? EMPTY_WALL}>
        {trouble && (
          <p className="reader-gone">
            {trouble} <Link to="/">Voltar ao início</Link>
          </p>
        )}
      </Wall>
    );
  }
  return (
    <div className="reader">
      <header className="reader-header">
        <Link to="/" className="reader-brand" aria-label="Lirismo, início">
          <Logo size={28} />
          <span className="brand-name">Lirismo</span>
        </Link>
        {story && (
          <Link to={`/ler/${pubId}`} className="reader-crumb">
            <Icon name="back" size={16} />
            <span>{story.publication.title}</span>
          </Link>
        )}
        <ThemeButton />
      </header>
      {trouble ? <Gone message={trouble} /> : story && <ChapterPage story={story} chapterId={chapterId} />}
    </div>
  );
}

const THEME_ICON: Record<Theme, IconName> = { claro: 'sun', meio: 'sunset', escuro: 'moon' };
const THEME_CYCLE = Object.keys(THEME_ICON) as Theme[];

/** Changes the theme in a circle that opens from the button; at once where the browser can't, or with reduced motion. */
function revealTheme(theme: Theme, button: HTMLElement) {
  const change = () => flushSync(() => setSettings({ theme }));
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return change();
  const box = button.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  document.startViewTransition(change).ready.then(
    () =>
      document.documentElement.animate(
        { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 650, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', pseudoElement: '::view-transition-new(root)' },
      ),
    () => {
      // Skipped (another click, or a hidden tab): the theme has changed anyway.
    },
  );
}

/** Goes through the three themes (also in Settings → Aparência). */
function ThemeButton() {
  const { theme } = useSettings();
  // The icon only moves after a click, not when the page opens.
  const [clicked, setClicked] = useState(false);
  const next = THEME_CYCLE[(THEME_CYCLE.indexOf(theme) + 1) % THEME_CYCLE.length];
  const label = `Tema ${THEME_LABEL[theme].toLowerCase()}. Trocar para ${THEME_LABEL[next].toLowerCase()}`;
  return (
    <button
      type="button"
      className="icon-btn reader-theme"
      aria-label={label}
      title={label}
      onClick={(e) => {
        setClicked(true);
        revealTheme(next, e.currentTarget);
      }}
    >
      <span key={theme} className={clicked ? 'reader-theme-icon is-rising' : 'reader-theme-icon'}>
        <Icon name={THEME_ICON[theme]} size={20} />
      </span>
    </button>
  );
}

/** The story's page is painted with its cover's color; the chapters are read on the desk. */
function Wall({ color, children }: { color: string; children: ReactNode }) {
  return (
    <div className="wall" style={{ '--wall-from': color } as CSSProperties}>
      <TopBar />
      <main className="reader-wall">{children}</main>
    </div>
  );
}

function Gone({ message }: { message: string }) {
  return (
    <main className="reader-main">
      <p className="empty">
        {message} <Link to="/">Voltar ao início</Link>
      </p>
    </main>
  );
}

const reportLink = (p: Publication, chapter?: string) =>
  `mailto:contato@lirismo.com.br?subject=${encodeURIComponent(`Denúncia: ${p.title} (${p.id}${chapter ? `, capítulo ${chapter}` : ''})`)}`;

/** The story as an open book: the cover on the left page; title, synopsis and contents on the right one. */
function StoryPage({ story, onTakenDown }: { story: Loaded; onTakenDown: () => void }) {
  const { publication: p, chapters } = story;
  const thumb = (p.cover_path && p.cover_thumb) || undefined;
  // The small cover shows at once, until the whole one arrives.
  const cover = useCoverUrl(usePublishedCover(p.cover_path, thumbHash(p.cover_thumb))) ?? thumb;
  const color = useVividColor(p.id, p.cover_color, thumb ?? cover);
  const progress = useReadingProgress()[p.id] ?? 0;
  const next = chapters.find((c) => c.position > progress);
  const words = chapters.reduce((n, c) => n + c.word_count, 0);
  // Numbers only help when the chapters have names of their own.
  const numbered = chapters.some((c) => c.title.trim());
  const bookmark = progress > 0 ? next?.chapter_id : undefined;

  // Coming from a card far down the Home, the book opens at its top.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  // The ribbon hangs from the top of the page to the line of the next chapter.
  const page = useRef<HTMLDivElement>(null);
  const [ribbon, setRibbon] = useState(0);
  useLayoutEffect(() => {
    const sheet = page.current;
    if (!sheet || !bookmark) return setRibbon(0);
    const measure = () => {
      const line = sheet.querySelector('[aria-current]');
      if (line) setRibbon(Math.round(line.getBoundingClientRect().bottom - sheet.getBoundingClientRect().top));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(sheet);
    return () => observer.disconnect();
  }, [bookmark]);

  return (
    <Wall color={color}>
      <article className="spread">
        <div className="spread-left">
          <div className="spread-plate">
            <Cover story={{ title: p.title, genre: p.genre, coverColor: p.cover_color }} imageUrl={cover} />
          </div>
        </div>
        <div className="spread-right" ref={page}>
          {ribbon > 0 && <span className="spread-ribbon" style={{ height: ribbon + 6 }} aria-hidden="true" />}
          <h1 className={p.title.length > 24 ? 'is-long' : ''}>{p.title}</h1>
          <p className="spread-author">
            de {p.author_name || 'quem escreveu'}
            {p.profiles?.handle && ` · @${p.profiles.handle}`}
          </p>
          {p.synopsis && <p className="spread-synopsis">{p.synopsis}</p>}
          <p className="spread-meta">
            {[p.genre, plural(chapters.length, 'capítulo', 'capítulos'), words > 0 && duration(minutesOf(words))].filter(Boolean).join(' · ')}
          </p>
          {chapters.length > 0 && (
            <Link className="wall-btn" to={`/ler/${p.id}/${(next ?? chapters[0]).chapter_id}`}>
              {!progress ? 'Começar a ler' : next ? `Continuar do ${chapterLabel(next.position).toLowerCase()}` : 'Ler de novo'}
            </Link>
          )}
          <h2 className="sr-only">Capítulos</h2>
          <ol className="contents">
            {chapters.map((c) => (
              <li key={c.chapter_id}>
                <Link
                  to={`/ler/${p.id}/${c.chapter_id}`}
                  className={c.position <= progress ? 'is-read' : ''}
                  aria-current={c.chapter_id === bookmark ? 'step' : undefined}
                >
                  {numbered && <span className="contents-n">{c.position}</span>}
                  <span className="contents-title">{chapterName(c.position, c.title)}</span>
                  <span className="contents-dots" aria-hidden="true" />
                  <span className="contents-note">{c.position <= progress ? 'lido' : duration(minutesOf(c.word_count))}</span>
                </Link>
              </li>
            ))}
          </ol>
        </div>
      </article>
      <p className="reader-report">
        Algo aqui não devia estar publicado? <a href={reportLink(p)}>Denunciar</a>
        <Moderate publication={p} onTakenDown={onTakenDown} />
      </p>
    </Wall>
  );
}

/** Takes someone else's story down; only moderators see it. For their own, there is the "Publicar" window. */
function Moderate({ publication: p, onTakenDown }: { publication: Publication; onTakenDown: () => void }) {
  const { powers, handle } = useAccount();
  const [busy, setBusy] = useState(false);
  if (!powers?.moderate || !handle || p.profiles?.handle === handle) return null;

  async function takeDown() {
    const ok = await ask({
      title: 'Tirar esta história do ar?',
      message: (
        <p>
          <strong>{p.title}</strong>{p.profiles && <>, de @{p.profiles.handle},</>} sai da comunidade com todos os capítulos. O texto continua
          com quem escreveu, mas você não tem como pôr a história de volta.
        </p>
      ),
      confirm: 'Tirar do ar',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await moderateStory(p.id);
      onTakenDown();
    } catch (err) {
      console.error(err);
      setBusy(false);
      tell({ title: 'Não deu para tirar do ar', message: <p>A história continua publicada. Confira a internet e tente de novo.</p> });
    }
  }

  return (
    <>
      {' · '}
      <button type="button" disabled={busy} onClick={takeDown}>
        {busy ? 'Tirando do ar…' : 'Tirar do ar (moderação)'}
      </button>
    </>
  );
}

function ChapterPage({ story, chapterId }: { story: Loaded; chapterId: string }) {
  const { publication: p, chapters } = story;
  const [chapter, setChapter] = useState<PublishedChapter | null>();
  useOpening(chapter === undefined);
  const index = chapters.findIndex((c) => c.chapter_id === chapterId);
  const prev = chapters[index - 1];
  const next = chapters[index + 1];

  useEffect(() => {
    let alive = true;
    setChapter(undefined);
    window.scrollTo(0, 0);
    getPublishedChapter(p.id, chapterId).then(
      (c) => {
        if (!alive) return;
        setChapter(c);
        if (c) markRead(p.id, c.position);
      },
      (err) => {
        console.error(err);
        if (alive) setChapter(null);
      },
    );
    return () => {
      alive = false;
    };
  }, [p.id, chapterId]);

  if (chapter === null) return <Gone message="Este capítulo não está mais publicado." />;
  if (!chapter) return null;

  const look = {
    ...sheetLook({ bookFont: p.book_font as BookFont, titleStyle: p.title_style as TitleStyle }),
    banner: !!chapter.banner_path,
  };

  return (
    <main className="reader-main reader-chapter">
      <ChapterPages
        key={chapter.chapter_id}
        eyebrow={look.title === 'numero' ? openingLabel(chapter.position, look.title) : p.title}
        title={chapterName(chapter.position, chapter.title)}
        content={chapter.content}
        look={look}
        bannerPath={chapter.banner_path}
      />

      <nav className="reader-nav" aria-label="Capítulos">
        {prev ? (
          <Link className="btn btn-outline" to={`/ler/${p.id}/${prev.chapter_id}`}>
            <Icon name="chevronLeft" size={16} />
            Anterior
          </Link>
        ) : <span />}
        {next ? (
          <Link className="btn btn-primary" to={`/ler/${p.id}/${next.chapter_id}`}>
            Próximo: {chapterName(next.position, next.title)}
            <Icon name="chevronRight" size={16} />
          </Link>
        ) : (
          <span className="reader-end">
            Você chegou ao último capítulo publicado. <Link to={`/ler/${p.id}`}>Ver a história</Link>
          </span>
        )}
      </nav>

      <p className="reader-report">
        Algo aqui não devia estar publicado? <a href={reportLink(p, String(chapter.position))}>Denunciar</a>
      </p>
    </main>
  );
}
