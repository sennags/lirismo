import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { COVER_COLORS, coverInk, createStory, db, STATUS_LABEL, storyStatus, TRASH_DAYS, trashStory, type Story, type StoryStatus } from '../db';
import { shrinkCover } from '../lib/image';
import { GENRES, toGenre } from '../lib/genres';
import { useStoryColor } from '../lib/coverColor';
import { Book3D } from './Book3D';
import { useCoverUrl } from './Cover';
import { Icon } from './Icon';
import { Modal } from './Modal';
import { useAccount } from './AccountDialogs';
import { unpublishTrashed } from '../sync/community';
import './StoryDialog.css';

type Props = {
  story?: Story;
  onClose: () => void;
};

// The picked image is shrunk before it is kept, so a large phone photo is fine.
const MAX_COVER_BYTES = 15 * 1024 * 1024;
const COVER_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
/** What a screen reader calls each of COVER_COLORS, in the same order. */
const COLOR_NAMES = ['Vinho', 'Azul-noite', 'Verde', 'Ocre', 'Areia', 'Ameixa'];

/**
 * Unsaved form contents. Closing the dialog keeps them, for a new story and
 * for edits to an existing one, until the user saves or clears them. Text
 * survives a reload (localStorage); a picked image only lives for this tab.
 */
type Fields = { title: string; synopsis: string; genre: string; coverColor: string; status: StoryStatus };
type Draft = Fields & { coverImage?: Blob };

const draftKey = (story?: Story) => `lirismo:rascunho:${story ? story.id : 'nova-historia'}`;
const draftImages = new Map<string, Blob | undefined>();

function savedFields(story?: Story): Draft {
  if (!story) return { title: '', synopsis: '', genre: '', coverColor: COVER_COLORS[0], status: 'escrita' };
  const { title, synopsis, genre, coverColor, coverImage } = story;
  const status = storyStatus(story);
  return { title, synopsis, genre: toGenre(genre), coverColor, status, coverImage };
}

function loadDraft(story?: Story): Draft | null {
  const key = draftKey(story);
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const draft: Draft = { ...savedFields(story), ...JSON.parse(raw), coverImage: draftImages.has(key) ? draftImages.get(key) : story?.coverImage };
      // A draft from before "Em planejamento" was retired.
      return { ...draft, status: storyStatus(draft), genre: toGenre(draft.genre) };
    }
  } catch {
    // Unreadable storage: fall through.
  }
  return draftImages.has(key) ? { ...savedFields(story), coverImage: draftImages.get(key) } : null;
}

/** `newCover`: the author changed the image. One left alone is not kept: the sync may bring another meanwhile. */
function storeDraft(story: Story | undefined, draft: Draft, newCover: boolean) {
  const key = draftKey(story);
  const { coverImage, ...fields } = draft;
  if (newCover) draftImages.set(key, coverImage);
  else draftImages.delete(key);
  try {
    localStorage.setItem(key, JSON.stringify(fields));
  } catch {
    // Storage blocked: the draft still lasts while the tab is open.
  }
}

function clearDraft(story?: Story) {
  const key = draftKey(story);
  draftImages.delete(key);
  try {
    localStorage.removeItem(key);
  } catch {
    // Nothing stored.
  }
}

function differs(a: Draft, b: Draft) {
  return (Object.keys(a) as (keyof Draft)[]).some((k) => a[k] !== b[k]) || a.coverImage !== b.coverImage;
}

/** Creates a new story, or edits one when `story` is given. */
export function StoryDialog({ story, onClose }: Props) {
  const navigate = useNavigate();
  const userId = useAccount().profile?.userId;
  const [saved] = useState(() => savedFields(story));
  const [restored] = useState(() => loadDraft(story));
  const [form, setForm] = useState<Draft>(() => restored ?? saved);
  const [error, setError] = useState('');
  const [confirmTrash, setConfirmTrash] = useState(false);
  // Only true while the form still holds a draft recovered on opening.
  const [recovered, setRecovered] = useState(() => !!restored && differs(restored, saved));

  const titleField = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const imageUrl = useCoverUrl(form.coverImage);
  const color = useStoryColor({ id: story?.id ?? 'nova', coverColor: form.coverColor, coverImage: form.coverImage }) ?? form.coverColor;

  const changed = differs(form, saved);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setForm((f) => ({ ...f, [key]: value }));

  const setTitle = (title: string) => {
    setError('');
    set('title', title);
  };

  // Keep unsaved changes around; forget the draft once it matches what's saved.
  useEffect(() => {
    if (changed) storeDraft(story, form, form.coverImage !== saved.coverImage);
    else clearDraft(story);
  }, [story, form, saved, changed]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form.title.trim()) {
      titleField.current?.focus();
      return setError('Dê um título para a história.');
    }
    const data = {
      title: form.title.trim(),
      synopsis: form.synopsis.trim(),
      genre: toGenre(form.genre),
      coverColor: form.coverColor,
      coverImage: form.coverImage,
    };
    if (story) {
      const { coverImage, ...rest } = data;
      // Left alone, the image stays out: the sync may have brought another with this dialog open.
      const cover = coverImage === saved.coverImage ? {} : { coverImage };
      await db.stories.update(story.id, { ...rest, ...cover, status: form.status, updatedAt: Date.now() });
      clearDraft(story);
      onClose();
    } else {
      const created = await createStory(data);
      clearDraft();
      navigate(`/historia/${created.id}`);
    }
  }

  function discard() {
    clearDraft(story);
    setRecovered(false);
    setForm(saved);
    setError('');
  }

  async function moveToTrash() {
    if (!story) return;
    clearDraft(story);
    await trashStory(story.id);
    if (userId) unpublishTrashed(userId, story.id).catch((err) => console.warn('Tirar do ar', err));
    navigate('/biblioteca');
  }

  async function pickImage(file?: File) {
    if (!file) return;
    if (!COVER_TYPES.includes(file.type)) return setError('Use uma imagem JPG, PNG ou WebP.');
    if (file.size > MAX_COVER_BYTES) return setError('A imagem precisa ter até 15 MB.');
    setError('');
    try {
      set('coverImage', await shrinkCover(file));
    } catch {
      setError('Não deu para abrir esta imagem. Tente outra, em JPG, PNG ou WebP.');
    }
  }

  if (confirmTrash && story) {
    return (
      <Modal title="Mover para a lixeira?" onClose={() => setConfirmTrash(false)} locked>
        <p style={{ margin: 0, fontSize: 17, lineHeight: 1.55 }}>
          Talvez você e <strong style={{ fontWeight: 600 }}>{story.title}</strong> só precisem de um tempo… Ela vai esperar na
          lixeira por {TRASH_DAYS} dias, e depois disso some de vez.
        </p>
        {userId && (
          <p style={{ margin: '10px 0 0', fontSize: 15, lineHeight: 1.5, color: 'var(--ink-3)' }}>
            Se ela estiver publicada na comunidade, sai do ar agora. Devolver da lixeira não publica de novo.
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn btn-ghost" onClick={() => setConfirmTrash(false)}>Cancelar</button>
          <button type="button" className="btn btn-dark" onClick={moveToTrash}>
            <Icon name="trash" size={16} />
            Mover para a lixeira
          </button>
        </div>
      </Modal>
    );
  }

  const heading = story ? 'Detalhes da história' : 'Nova história';
  return (
    <Modal title={heading} onClose={onClose} locked bare="story-dialog">
      <form onSubmit={submit}>
        <div className="wall story-dialog-wall" style={{ '--wall-from': color } as CSSProperties}>
          <Book3D
            title={form.title}
            coverColor={form.coverColor}
            imageUrl={imageUrl}
            backColor={color}
            front={
              form.coverImage ? undefined : (
                <span className="cover" style={{ background: form.coverColor, color: coverInk(form.coverColor) }}>
                  {/* The title is written on the cover itself. */}
                  <textarea
                    ref={titleField}
                    className={`cover-title ${form.title.length > 60 ? 'is-longest' : form.title.length > 28 ? 'is-long' : ''}`}
                    aria-label="Título"
                    placeholder="Escreva o título na capa"
                    data-autofocus
                    value={form.title}
                    onChange={(e) => setTitle(e.target.value.replace(/\s*\n\s*/g, ' '))}
                    onKeyDown={(e) => {
                      // A title has one line: Enter sends the form, as in any other field.
                      if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                      e.preventDefault();
                      e.currentTarget.form?.requestSubmit();
                    }}
                  />
                  {form.genre && <span className="cover-genre">{form.genre}</span>}
                </span>
              )
            }
          />
        </div>

        <div className="story-dialog-fields">
          <div className="dialog-head">
            <h2>{heading}</h2>
            <button type="button" className="icon-btn" aria-label="Fechar" onClick={onClose}>
              <Icon name="close" />
            </button>
          </div>
          {recovered && changed && (
            <p className="draft-note">
              {story ? 'Recuperamos as alterações que você não salvou.' : 'Recuperamos o rascunho que você começou.'}
            </p>
          )}

          {/* An image already brings its own lettering: the title goes in a field. */}
          {form.coverImage && (
            <label className="field">
              <span>Título</span>
              <input ref={titleField} value={form.title} onChange={(e) => setTitle(e.target.value)} />
            </label>
          )}

          <div className="story-dialog-pair">
            <label className="field">
              <span>Gênero</span>
              <select value={form.genre} onChange={(e) => set('genre', e.target.value)}>
                <option value="">Sem gênero</option>
                {GENRES.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
              {/* Free text from before the list, with no genre of the list to stand for it. */}
              {story?.genre && !toGenre(story.genre) && (
                <small>Antes estava “{story.genre}”. Escolha um da lista.</small>
              )}
            </label>
            {story && (
              <label className="field">
                <span>Fase</span>
                <select value={form.status} onChange={(e) => set('status', e.target.value as StoryStatus)}>
                  {Object.entries(STATUS_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <label className="field">
            <span>Sinopse</span>
            <textarea value={form.synopsis} onChange={(e) => set('synopsis', e.target.value)} rows={3} />
          </label>

          <fieldset className="field">
            <legend>Capa</legend>
            <div className="cover-choice">
              <div className="cover-colors">
                {COVER_COLORS.map((c, i) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={COLOR_NAMES[i]}
                    aria-pressed={!form.coverImage && c === form.coverColor}
                    onClick={() => setForm((f) => ({ ...f, coverColor: c, coverImage: undefined }))}
                    style={{ '--color': c } as CSSProperties}
                  />
                ))}
              </div>
              <div className="cover-image">
                <label className="text-btn" aria-describedby="cover-hint">
                  {form.coverImage ? 'Trocar imagem' : 'Usar imagem'}
                  <input
                    type="file"
                    accept={COVER_TYPES.join(',')}
                    className="sr-only"
                    onChange={(e) => {
                      pickImage(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
                {form.coverImage && (
                  <button type="button" className="text-btn" onClick={() => set('coverImage', undefined)}>Tirar imagem</button>
                )}
              </div>
            </div>
            <small id="cover-hint">Imagem JPG, PNG ou WebP, até 15 MB. O ideal é 600 × 900 px.</small>
          </fieldset>

          {error && <p role="alert" className="story-dialog-error">{error}</p>}

          <div className="dialog-actions">
            {story && !changed && (
              <button type="button" className="text-btn is-danger is-first" onClick={() => setConfirmTrash(true)}>
                Mover para a lixeira
              </button>
            )}
            {changed && (
              <button type="button" className="text-btn is-first" onClick={discard}>
                {story ? 'Descartar alterações' : 'Limpar campos'}
              </button>
            )}
            <button type="button" className="text-btn" onClick={onClose}>Cancelar</button>
            <button type="submit" className="wall-btn">{story ? 'Salvar' : 'Criar e começar'}</button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
