import { useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, deleteStory, purgeDate, restoreStory, TRASH_DAYS, type Story } from '../db';
import { Modal } from '../components/Modal';
import { TopBar } from '../components/TopBar';
import { EMPTY_WALL, useStoryColor } from '../lib/coverColor';
import './Library.css';
import './Trash.css';

const DAY = 24 * 60 * 60 * 1000;

function timeLeft(s: Story) {
  const ms = purgeDate(s) - Date.now();
  const days = Math.ceil(ms / DAY);
  if (days > 1) return `Some em ${days} dias`;
  const hours = Math.max(1, Math.ceil(ms / (60 * 60 * 1000)));
  return hours >= 24 ? 'Some amanhã' : `Some em ${hours} ${hours === 1 ? 'hora' : 'horas'}`;
}

export function Trash() {
  // The last one thrown away lies on top; the first to vanish is at the bottom.
  const stories = useLiveQuery(() => db.stories.where('deletedAt').above(0).reverse().sortBy('deletedAt'), []);
  const chapters = useLiveQuery(() => db.chapters.toArray(), []);
  const [deleting, setDeleting] = useState<Story>();

  return (
    <div className="wall" style={{ '--wall-from': EMPTY_WALL } as CSSProperties}>
      <TopBar />

      <main className="wall-main trash">
        <h1>Lixeira</h1>
        <p className="trash-hush">Para caso você mude de ideia… :(</p>
        <p className="trash-sub">As histórias ficam aqui por {TRASH_DAYS} dias e depois são apagadas sozinhas.</p>

        {stories?.length === 0 && (
          <div className="trash-empty">
            <p>Nenhuma história por aqui. Todas estão seguras na estante.</p>
            <Link className="wall-btn" to="/biblioteca">Ver a estante</Link>
          </div>
        )}

        {stories && chapters && stories.length > 0 && (
          <ul className="trash-pile">
            {stories.map((s, i) => (
              <LyingBook
                key={s.id}
                story={s}
                words={chapters.reduce((n, c) => (c.storyId === s.id ? n + c.wordCount : n), 0)}
                last={i === stories.length - 1}
                onDelete={() => setDeleting(s)}
              />
            ))}
          </ul>
        )}
      </main>

      {deleting && (
        <Modal title="Apagar para sempre?" onClose={() => setDeleting(undefined)} locked>
          <p style={{ margin: 0, fontSize: 17, lineHeight: 1.55 }}>
            É a despedida de <strong style={{ fontWeight: 600 }}>{deleting.title}</strong>. Todos os capítulos, versões e fichas
            serão apagados, e não dá para desfazer.
          </p>
          <div className="dialog-actions">
            <button className="btn btn-ghost" onClick={() => setDeleting(undefined)}>Cancelar</button>
            <button
              className="btn btn-solid-danger"
              onClick={async () => {
                await deleteStory(deleting.id);
                setDeleting(undefined);
              }}
            >
              Apagar para sempre
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** A story lying in the pile, its spine to the reader. It loses its color as its days run out. */
function LyingBook({ story, words, last, onDelete }: { story: Story; words: number; last: boolean; onDelete: () => void }) {
  const color = useStoryColor(story) ?? story.coverColor;
  // Each book lies a little askew, always the same way; the one on the floor lies flat.
  const seed = [...story.id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 997, 7);
  const style = {
    '--from': color,
    '--life': Math.min(1, Math.max(0, (purgeDate(story) - Date.now()) / (TRASH_DAYS * DAY))).toFixed(2),
    '--thick': `${Math.round(42 + Math.min(20, words / 2500))}px`,
    '--shift': `${(seed % 8) * 9}px`,
    '--tilt': last ? '0deg' : `${((seed % 5) - 2) * 0.35}deg`,
  } as CSSProperties;

  return (
    <li style={style}>
      <span className={`trash-spine ${story.title.length > 30 ? 'is-long' : ''}`}>
        <span title={story.title}>{story.title}</span>
      </span>
      <span className="trash-actions">
        <span>{timeLeft(story)}</span>
        <button onClick={() => restoreStory(story.id)} aria-label={`Devolver à estante: ${story.title}`}>
          Devolver<span className="trash-where"> à estante</span>
        </button>
        <button className="is-danger" onClick={onDelete} aria-label={`Apagar agora: ${story.title}`}>Apagar agora</button>
      </span>
    </li>
  );
}
