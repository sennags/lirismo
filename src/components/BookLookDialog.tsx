import { useRef, useState } from 'react';
import { db, setChapterBanner, type Chapter, type Story } from '../db';
import { BOOK_FONTS, sheetLook, TITLE_STYLES, type BookFont, type TitleStyle } from '../lib/bookLook';
import { BANNER_HEIGHT, BANNER_WIDTH, cutBanner, type Crop } from '../lib/image';
import { chapterName } from '../lib/text';
import { ask, tell } from './Ask';
import { useBannerUrl } from './Cover';
import { Icon } from './Icon';
import { Modal } from './Modal';
import { PhotoCropDialog } from './PhotoCropDialog';
import './BookLookDialog.css';

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

type Props = { story: Story; chapter: Chapter; onClose: () => void };

/** The font and the title style of the whole story, and the image of the open chapter. Changes show at once on the sheet. */
export function BookLookDialog({ story, chapter, onClose }: Props) {
  const look = sheetLook(story);
  const save = (changes: Pick<Story, 'bookFont' | 'titleStyle'>) => db.stories.update(story.id, { ...changes, updatedAt: Date.now() });

  return (
    <Modal title="Aparência do livro" onClose={onClose} wide>
      <div className="look">
        <fieldset>
          <legend className="field-label">Fonte do texto</legend>
          <div className="look-grid">
            {(Object.keys(BOOK_FONTS) as BookFont[]).map((key) => (
              <label key={key} className="choice look-choice">
                <input type="radio" name="fonte" className="sr-only" checked={look.font === key} onChange={() => save({ bookFont: key })} />
                <span className="look-font" style={{ fontFamily: `'${BOOK_FONTS[key].family}', serif` }} aria-hidden="true">
                  Era uma vez
                </span>
                <span className="choice-label">{BOOK_FONTS[key].label}</span>
                <span className="look-note">{BOOK_FONTS[key].note}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="field-label">Título dos capítulos</legend>
          <div className="look-grid">
            {(Object.keys(TITLE_STYLES) as TitleStyle[]).map((key) => (
              <label key={key} className="choice look-choice">
                <input type="radio" name="titulo" className="sr-only" checked={look.title === key} onChange={() => save({ titleStyle: key })} />
                <span className="sheet look-title" data-font={look.font} data-title={key} aria-hidden="true">
                  <span className="sheet-heading">
                    <span className="sheet-eyebrow">{key === 'numero' ? '1' : 'Capítulo um'}</span>
                    <span className="sheet-title">A chegada</span>
                  </span>
                </span>
                <span className="choice-label">{TITLE_STYLES[key]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <p className="look-note">A fonte e o título valem para a história toda, no editor e no PDF.</p>

        <ChapterImage chapter={chapter} />
      </div>
    </Modal>
  );
}

function ChapterImage({ chapter }: { chapter: Chapter }) {
  const url = useBannerUrl(chapter);
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);

  function pick(picked?: File) {
    if (!picked) return;
    if (!IMAGE_TYPES.includes(picked.type)) return tell({ title: 'Esta imagem não serve', message: 'Escolha uma imagem em JPG, PNG ou WebP.' });
    if (picked.size > MAX_IMAGE_BYTES) return tell({ title: 'Imagem grande demais', message: 'Escolha uma imagem de até 15 MB.' });
    setFile(picked);
  }

  async function apply(picked: File, crop: Crop) {
    setFile(undefined);
    setBusy(true);
    try {
      await setChapterBanner(chapter.id, await cutBanner(picked, crop));
    } catch (err) {
      console.warn('Guardar a imagem do capítulo falhou', err);
      tell({ title: 'Não deu para usar esta imagem', message: 'Tente outra imagem, em JPG, PNG ou WebP.' });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const ok = await ask({
      title: 'Tirar a imagem do capítulo?',
      message: 'O capítulo volta a abrir só com o título. O texto não muda.',
      confirm: 'Tirar a imagem',
      danger: true,
    });
    if (ok) await setChapterBanner(chapter.id, undefined);
  }

  return (
    <section className="look-image" aria-labelledby="look-image-title">
      <h3 className="field-label" id="look-image-title">Imagem deste capítulo</h3>
      <p className="look-note">Opcional: uma faixa no alto da primeira página de “{chapterName(chapter.order, chapter.title)}”.</p>
      <p className="look-note" id="look-image-hint">JPG, PNG ou WebP, até 15 MB. Tamanho ideal: {BANNER_WIDTH} × {BANNER_HEIGHT} px.</p>
      {url && <img className="look-banner" src={url} alt="Imagem do capítulo" />}
      <div className="look-actions">
        <button className="btn btn-outline" aria-describedby="look-image-hint" disabled={busy} onClick={() => input.current?.click()}>
          <Icon name="image" size={16} />
          {busy ? 'Salvando…' : chapter.bannerId ? 'Trocar imagem' : 'Escolher imagem'}
        </button>
        {chapter.bannerId && (
          <button className="btn btn-ghost" disabled={busy} onClick={remove}>
            <Icon name="trash" size={16} />
            Tirar imagem
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        hidden
        aria-label="Imagem do capítulo"
        accept={IMAGE_TYPES.join(',')}
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {file && <PhotoCropDialog file={file} kind="chapter" onCancel={() => setFile(undefined)} onDone={(crop) => apply(file, crop)} />}
    </section>
  );
}
