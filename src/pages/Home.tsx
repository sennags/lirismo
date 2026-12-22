import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, isInTrash } from '../db';
import { Book3D } from '../components/Book3D';
import { withCaret } from '../components/Caret';
import { TopBar } from '../components/TopBar';
import { useAccount } from '../components/AccountDialogs';
import { GenreSearch } from '../components/GenreSearch';
import { EMPTY_WALL, useCoverColor, useVividColor } from '../lib/coverColor';
import { chapterLabel, lastSentence, plural } from '../lib/text';
import { useReadingProgress } from '../lib/reading';
import {
  getFeatured,
  listFeed,
  listShelves,
  useFeedCover,
  type Collection,
  type FeedCursor,
  type FeedItem,
  type Shelf,
} from '../sync/community';
import './Library.css';
import './Home.css';

/** Words a reader goes through in a minute, for "8 min". */
const WORDS_PER_MINUTE = 230;
const minutesOf = (words: number | null) => (words ? Math.max(1, Math.round(words / WORDS_PER_MINUTE)) : 0);

/** What a drawer says, and what the reader finds in it. */
const COLLECTIONS: Record<Collection, { title: string; note: string }> = {
  novas: { title: 'Histórias novas', note: 'Publicadas esta semana' },
  curtas: { title: 'Leituras curtas', note: 'Histórias de até 20 min' },
};

// What the last visit found: coming back does not start from an empty page.
let lastFeatured: FeedItem | null | undefined;
let lastShelves: Shelf[] = [];

/**
 * The Home: the story of the day on a wall in its cover's color; below it,
 * the sentence where the author stopped writing (or an invitation to start),
 * the cabinet that filters by collection or genre, and the community's
 * stories, each a book with its library card, newest chapter first. Stories
 * come a page at a time ("Carregar mais").
 */
export function Home() {
  const account = useAccount();
  const [genre, setGenre] = useState('');
  const [collection, setCollection] = useState<Collection>();
  // undefined while the first page loads; null when it failed.
  const [feed, setFeed] = useState<FeedItem[] | null>();
  const [filtering, setFiltering] = useState(false);
  const [next, setNext] = useState<FeedCursor | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  // undefined while it loads; null when there is none to show.
  const [featured, setFeatured] = useState(lastFeatured);
  const [shelves, setShelves] = useState(lastShelves);
  // Read when a page is asked for, without asking again when it changes:
  // reading happens on other pages, and coming back loads the Home again.
  const progress = useRef<Record<string, number>>({});
  progress.current = useReadingProgress();
  // Answers to an older request (another filter) are dropped.
  const request = useRef(0);
  const filtered = !!genre || !!collection;

  useEffect(() => {
    if (!account.configured) return setFeatured(null);
    // The banner and the drawers are extras: without them, the stories still show.
    getFeatured(progress.current).then(
      (item) => setFeatured((lastFeatured = item)),
      (err) => {
        console.error(err);
        setFeatured((old) => old ?? null);
      },
    );
    listShelves().then((list) => setShelves((lastShelves = list)), (err) => console.error(err));
  }, [account.configured]);

  useEffect(() => {
    if (!account.configured) return setFeed(null);
    const mine = ++request.current;
    // The stories of the last filter stay until the new ones arrive, so the page does not jump.
    setFiltering(true);
    setNext(null);
    setMoreFailed(false);
    listFeed({ genre, collection }, progress.current).then(
      (page) => {
        if (mine !== request.current) return;
        setFeed(page.items);
        setNext(page.next);
        setFiltering(false);
      },
      (err) => {
        console.error(err);
        if (mine !== request.current) return;
        setFeed(null);
        setFiltering(false);
      },
    );
  }, [genre, collection, account.configured]);

  async function loadMore() {
    if (!next || !feed) return;
    const mine = request.current;
    setLoadingMore(true);
    setMoreFailed(false);
    try {
      const page = await listFeed({ genre, collection }, progress.current, next);
      if (mine !== request.current) return;
      // A story that got a new chapter meanwhile could show up twice.
      const have = new Set(feed.map((f) => f.id));
      setFeed([...feed, ...page.items.filter((f) => !have.has(f.id))]);
      setNext(page.next);
    } catch (err) {
      console.error(err);
      setMoreFailed(true);
    } finally {
      setLoadingMore(false);
    }
  }

  // The banner's story is not repeated right below it, except as the answer to a filter.
  const items = (feed ?? []).filter((f) => filtered || f.id !== featured?.id);
  const cover = useFeedCover(featured ?? NO_STORY);
  const color = useVividColor(featured?.id ?? '', featured?.cover_color ?? EMPTY_WALL, cover);
  const writing = <Writing signedIn={!!account.email} />;

  return (
    <div className="home" style={{ '--wall-from': color } as CSSProperties}>
      <div className="wall home-hero">
        <TopBar />
        {featured && <Banner item={featured} cover={cover} color={color} />}
        {featured === undefined && <div className="home-hero-space" />}
        {featured === null && <div className="home-hero-writing">{writing}</div>}
      </div>

      <main className="home-main">
        {featured !== null && <div className={featured ? 'home-beside' : ''}>{writing}</div>}

        {account.configured && (
          <div className="wall home-cabinet" role="group" aria-label="Filtrar as histórias">
            <Drawer
              title="Todas"
              open={!filtered}
              onOpen={() => {
                setGenre('');
                setCollection(undefined);
              }}
            />
            {(Object.keys(COLLECTIONS) as Collection[]).map((key) => (
              <Drawer
                key={key}
                {...COLLECTIONS[key]}
                count={shelves.find((s) => s.kind === 'colecao' && s.key === key)?.story_count}
                open={collection === key}
                onOpen={() => setCollection(key)}
              />
            ))}
            <GenreSearch value={genre} onChange={setGenre} />
          </div>
        )}

        {feed === undefined && account.configured && <p className="home-quiet">Buscando os lançamentos…</p>}
        {feed === null && account.configured && !filtering && (
          <p className="home-quiet">Não deu para buscar os lançamentos agora. Confira a internet e recarregue a página.</p>
        )}
        {feed?.length === 0 && !filtering && (
          <p className="home-quiet">
            {filtered
              ? ['Nenhuma história', genre && 'de ' + genre.toLowerCase(), collection && 'em “' + COLLECTIONS[collection].title + '”', 'por enquanto.'].filter(Boolean).join(' ')
              : 'Ninguém publicou ainda. Que tal ser a primeira história? No menu da história, use “Publicar”.'}
          </p>
        )}

        {items.length > 0 && (
          <section className={`home-cards ${filtering ? 'is-waiting' : ''}`} aria-label="Lançamentos" aria-busy={filtering}>
            {items.map((item) => <StoryCard key={item.id} item={item} />)}
          </section>
        )}

        {next && (
          <div className="home-more">
            <button className="btn btn-outline" disabled={loadingMore} onClick={loadMore}>
              {loadingMore ? 'Carregando…' : 'Carregar mais'}
            </button>
            {moreFailed && <p className="home-quiet">Não deu para carregar. Confira a internet e tente de novo.</p>}
          </div>
        )}
      </main>

      <footer className="library-footer">
        <a href="privacidade.html">Política de Privacidade</a>
        <a href="termos.html">Termos de Serviço</a>
      </footer>
    </div>
  );
}

/** Stands in for the story of the day while there is none. */
const NO_STORY = { cover_path: null, cover_thumb: null };

/** Where the author stopped writing; without a story, an invitation to start one. */
function Writing({ signedIn }: { signedIn: boolean }) {
  const recent = useLiveQuery(async () => {
    const stories = (await db.stories.orderBy('updatedAt').reverse().toArray()).filter((s) => !isInTrash(s));
    const story = stories[0];
    const chapter = story?.lastChapterId ? await db.chapters.get(story.lastChapterId) : undefined;
    return { story, chapter };
  }, []);
  if (!recent) return <div className="home-writing" />;
  const { story, chapter } = recent;

  if (story && chapter) {
    const sentence = lastSentence(chapter.content);
    const title = chapter.title.trim();
    const label = chapterLabel(chapter.order);
    const where = title ? `em “${title}”` : `no ${label.toLowerCase()}`;
    return (
      <Link to={`/historia/${story.id}/capitulo/${chapter.id}`} className="home-writing">
        <span className="home-writing-line">{withCaret(sentence || title || label)}</span>
        <span className="home-writing-where">
          {sentence ? `Você parou aqui, ${where}, de ${story.title}` : `Uma folha em branco espera você em ${story.title}`}
        </span>
      </Link>
    );
  }
  return (
    <Link to="/biblioteca" className="home-writing">
      <span className="home-writing-line">{withCaret('Escreva a sua também')}</span>
      <span className="home-writing-where">
        {story ? 'Abra a biblioteca e continue a sua história' : 'Comece uma história e publique um capítulo de cada vez'}
      </span>
      {!signedIn && <span className="home-writing-note">Sem conta, tudo fica guardado neste aparelho. Entre para publicar.</span>}
    </Link>
  );
}

/** How far this reader got, or what is new: the stamp on a card. */
function tagOf(item: FeedItem): { text: string; isNew?: boolean } | null {
  if (item.read_count > 0) {
    return item.next_chapter_id ? { text: `cap. ${item.next_position} de ${item.chapter_count}` } : { text: 'em dia' };
  }
  // Every chapter came out this week: the story itself is new.
  if (item.fresh_count === item.chapter_count) return { text: 'nova', isNew: true };
  if (item.fresh_count > 1) return { text: `+${item.fresh_count} capítulos` };
  if (item.fresh_count === 1) return { text: `cap. ${item.latest_position}` };
  return null;
}

/** The button that opens the next chapter (or the last one, for a reader who is up to date). */
function ReadLink({ item, className }: { item: FeedItem; className: string }) {
  const started = item.read_count > 0;
  const upToDate = started && !item.next_chapter_id;
  const minutes = minutesOf(item.next_word_count);
  return (
    <Link to={`/ler/${item.id}/${item.next_chapter_id ?? item.last_chapter_id}`} className={className}>
      {upToDate ? 'Reler o último' : started ? `Continuar no ${item.next_position}` : 'Começar'}
      {!upToDate && minutes > 0 && <span className="home-minutes">{minutes} min</span>}
    </Link>
  );
}

/** The story of the day, as big as the page: its book leaves the wall and leans over what comes next. */
function Banner({ item, cover, color }: { item: FeedItem; cover: string | undefined; color: string }) {
  const tag = tagOf(item);
  const total = minutesOf(item.total_words);
  // The author's synopsis; without one, how the next chapter begins.
  const about = item.synopsis.trim() || item.next_excerpt;
  const meta = [
    item.genre,
    plural(item.chapter_count, 'capítulo', 'capítulos'),
    total > 0 && `${total} min`,
    item.handle ? `@${item.handle}` : item.author_name,
  ];

  return (
    <section className="home-banner" aria-label="Destaque do dia">
      {/* The title right beside it is the same link. */}
      <Link to={`/ler/${item.id}`} className="home-banner-book" tabIndex={-1} aria-hidden="true">
        <Book3D title={item.title} coverColor={item.cover_color} imageUrl={cover} backColor={color} />
      </Link>
      <div className="home-banner-body">
        <p className="home-banner-kicker">Destaque do dia{tag?.isNew ? ' · história nova' : ''}</p>
        <h1 className={item.title.length > 24 ? 'is-long' : ''}>
          <Link to={`/ler/${item.id}`}>{item.title}</Link>
        </h1>
        {about && <p className="home-banner-about">{about}</p>}
        <p className="home-banner-meta">{meta.filter(Boolean).join(' · ')}</p>
        <ReadLink item={item} className="wall-btn" />
      </div>
    </section>
  );
}

/** A drawer of the card catalogue: a collection, or every story. */
function Drawer({ title, note, count, open, onOpen }: { title: string; note?: string; count?: number; open: boolean; onOpen: () => void }) {
  return (
    <button type="button" className="home-drawer" aria-pressed={open} title={note} onClick={onOpen}>
      <span className="home-drawer-label">
        {title}
        {count !== undefined && <span className="home-drawer-count">{count}</span>}
      </span>
      <span className="home-drawer-pull" aria-hidden="true" />
    </button>
  );
}

/** The cover stays clean: title, author and what the story is about are on the card. */
function StoryCard({ item }: { item: FeedItem }) {
  const cover = useFeedCover(item);
  const color = useCoverColor(item.cover_color, cover);
  const tag = tagOf(item);
  const about = item.synopsis.trim() || item.next_excerpt;
  const minutes = minutesOf(item.total_words);
  return (
    <Link to={`/ler/${item.id}`} className="home-card">
      <Book3D title={item.title} coverColor={item.cover_color} imageUrl={cover} backColor={color} />
      <span className="home-file">
        <span className="home-file-head">
          <span className="home-file-title">{item.title}</span>
          <span className="home-file-by">{item.handle ? `@${item.handle}` : item.author_name}</span>
        </span>
        <span className="home-file-body">
          {about && <span className="home-file-about">{about}</span>}
          <span className="home-file-foot">
            <span>{[item.genre, minutes > 0 && `${minutes} min`].filter(Boolean).join(' · ')}</span>
            {tag && <span className={`home-stamp ${tag.isNew ? 'is-new' : ''}`}>{tag.text}</span>}
          </span>
        </span>
      </span>
    </Link>
  );
}
