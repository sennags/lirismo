import { useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, isInTrash, STATUS_LABEL, storyStatus, type Chapter, type Story, type StoryStatus } from '../db';
import { Book3D } from '../components/Book3D';
import { useCoverUrl } from '../components/Cover';
import { Icon } from '../components/Icon';
import { StoryDialog } from '../components/StoryDialog';
import { TopBar } from '../components/TopBar';
import { OldAddressNotice } from '../components/OldAddressNotice';
import { useStoryColor } from '../lib/coverColor';
import { useAccount } from '../components/AccountDialogs';
import { useOpening } from '../lib/opening';
import { stashedStories } from '../sync/stash';
import { chapterLabel, chapterName, plural, relativeTime } from '../lib/text';
import './Library.css';

/** With fewer stories than this, the whole shelf is in sight and needs no search. */
const SEARCH_FROM = 7;

export function Library() {
  const all = useLiveQuery(() => db.stories.orderBy('updatedAt').reverse().toArray(), []);
  const chapters = useLiveQuery(() => db.chapters.toArray(), []);
  const scenes = useLiveQuery(() => db.scenes.toArray(), []);
  const stashed = useLiveQuery(stashedStories, []);
  const { email } = useAccount();
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);

  const stories = all?.filter((s) => !isInTrash(s)) ?? [];
  const recent = stories[0];
  const color = useStoryColor(recent);

  const loading = !all || !chapters || !scenes;
  useOpening(loading);
  if (loading) return null;
  const trashed = all.length - stories.length;
  const recentChapter = recent && chapters.find((c) => c.id === recent.lastChapterId);

  // A search left behind when the shelf shrank must not go on hiding books.
  const searchable = stories.length >= SEARCH_FROM;
  const q = searchable ? query.trim().toLowerCase() : '';
  const visible = q ? stories.filter((s) => [s.title, s.genre, s.synopsis].some((t) => t.toLowerCase().includes(q))) : stories;

  const length = (s: Story) => {
    const words = chapters.reduce((n, c) => (c.storyId === s.id ? n + c.wordCount : n), 0);
    const planned = words ? 0 : scenes.filter((x) => x.storyId === s.id).length;
    return planned ? plural(planned, 'cena', 'cenas') : plural(words, 'palavra', 'palavras');
  };
  const books = (status: StoryStatus) => visible.filter((s) => storyStatus(s) === status);
  const shelf = (status: StoryStatus, more?: ReactNode) => {
    const own = books(status);
    if (!own.length && !more) return null;
    return (
      <section className={`shelf is-${status}`} aria-labelledby={`shelf-${status}`}>
        <h2 id={`shelf-${status}`} className="shelf-plate">
          {STATUS_LABEL[status]} {own.length > 0 && <span>{own.length}</span>}
        </h2>
        <div className="shelf-row">
          {own.map((s) => (
            <ShelfBook key={s.id} story={s} length={length(s)} />
          ))}
          {more}
        </div>
      </section>
    );
  };

  return (
    <div className="wall" style={{ '--wall-from': color } as CSSProperties}>
      <TopBar>
        <Link to="/lixeira" className="icon-btn trash-link" aria-label={trashed ? `Lixeira, ${plural(trashed, 'história', 'histórias')}` : 'Lixeira'} title="Lixeira">
          <Icon name="trash" size={20} stroke={1.8} />
          {trashed > 0 && <span className="trash-count" aria-hidden="true">{trashed}</span>}
        </Link>
      </TopBar>

      <main className="wall-main">
        <h1 className="sr-only">Minha biblioteca</h1>
        <OldAddressNotice stories={stories.length} />

        {!recent && (
          <section className="resume">
            <p className="resume-line">Sua estante está vazia</p>
            <p className="resume-note">
              O Lirismo é um lugar para planejar e escrever suas histórias: capítulos, personagens, cenas e os fios que você não
              pode esquecer. Dê um título, escolha uma capa e vá direto para a primeira folha.
            </p>
            <div className="resume-foot">
              <button className="wall-btn" onClick={() => setCreating(true)}>Criar a primeira história</button>
              {email && !!stashed?.length && (
                <span>
                  {stashed.length === 1 ? 'Há uma história guardada neste aparelho, fora da sua conta.' : `Há ${stashed.length} histórias guardadas neste aparelho, fora da sua conta.`}{' '}
                  <Link to="/configuracoes/conta">{stashed.length === 1 ? 'Trazer para a conta' : 'Trazê-las para a conta'}</Link>
                </span>
              )}
            </div>
          </section>
        )}
        {recentChapter && <Resume story={recent} chapter={recentChapter} />}

        {searchable && (
          <label className="shelf-search">
            <Icon name="search" size={17} />
            <span className="sr-only">Buscar histórias</span>
            <input type="search" placeholder="Buscar na estante" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
        )}

        <div className="shelves">
          {shelf(
            'escrita',
            !q && (
              <div className="shelf-slot">
                <button className="shelf-new" onClick={() => setCreating(true)}>
                  Nova história
                </button>
              </div>
            ),
          )}
          <div className="shelf-pair">
            {shelf('revisao')}
            {shelf('feito')}
          </div>
        </div>
        {q && !visible.length && <p className="shelf-none" role="status">Nenhuma história encontrada para “{query.trim()}”.</p>}

        <footer className="wall-foot">
          <a href="privacidade.html">Política de Privacidade</a>
          <a href="termos.html">Termos de Serviço</a>
        </footer>
      </main>

      {creating && <StoryDialog onClose={() => setCreating(false)} />}
    </div>
  );
}

/** The last story the author touched: its book, what it is about, and the way back to the chapter. */
function Resume({ story, chapter }: { story: Story; chapter: Chapter }) {
  const cover = useCoverUrl(story.coverImage);
  const color = useStoryColor(story) ?? story.coverColor;
  const synopsis = story.synopsis.trim();
  const name = chapterName(chapter.order, chapter.title) || chapterLabel(chapter.order);
  // Without a synopsis, the title takes its place.
  const where = [synopsis && story.title, name, relativeTime(story.updatedAt)];
  return (
    <section className="resume has-book" aria-label="Continuar escrevendo">
      {/* The same book is on the shelf below, with its title. */}
      <Link to={`/historia/${story.id}`} className="resume-book" tabIndex={-1} aria-hidden="true">
        <Book3D title={story.title} genre={story.genre} coverColor={story.coverColor} imageUrl={cover} backColor={color} />
      </Link>
      <div className="resume-body">
        <p className={`resume-line ${synopsis.length > 140 ? 'is-long' : ''}`}>{synopsis || story.title}</p>
        <div className="resume-foot">
          <Link className="wall-btn" to={`/historia/${story.id}/capitulo/${chapter.id}`}>
            {chapter.wordCount ? 'Continuar escrevendo' : 'Começar a escrever'}
          </Link>
          <span>{where.filter(Boolean).join(' · ')}</span>
        </div>
      </div>
    </section>
  );
}

function ShelfBook({ story, length }: { story: Story; length: string }) {
  const cover = useCoverUrl(story.coverImage);
  const color = useStoryColor(story) ?? story.coverColor;
  return (
    <Link to={`/historia/${story.id}`} className="shelf-slot" title={story.synopsis || undefined}>
      <Book3D
        title={story.title}
        genre={story.genre}
        coverColor={story.coverColor}
        imageUrl={cover}
        backColor={color}
        tabs={storyStatus(story) === 'revisao'}
      />
      <span className="shelf-title">{story.title}</span>
      <span className="shelf-length">{length}</span>
    </Link>
  );
}
