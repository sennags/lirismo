import { useRef, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, isInTrash } from '../db';
import { save } from '../lib/download';
import { isLeakedPassword } from '../lib/leakedPassword';
import { bringFromFile, makeStoryFile, mayNotFit, openStoryFile, StoryFileError, type Fate, type FileStory } from '../lib/storyFile';
import { plural } from '../lib/text';
import { accountRead } from '../sync/engine';
import { LEAKED_PASSWORD, MIN_PASSWORD, useAccount } from './AccountDialogs';
import { ask, tell } from './Ask';
import { Modal } from './Modal';
import './StoryFileRows.css';

const images = (n: number) => plural(n, 'imagem não pôde ir junto', 'imagens não puderam ir junto');

const OPEN_ERROR: Record<Exclude<StoryFileError['reason'], 'locked' | 'password'>, string> = {
  big: 'Ele é grande demais para o Lirismo abrir.',
  newer: 'Ele foi feito por uma versão mais nova do Lirismo. Recarregue a página e tente de novo.',
  broken: 'Ele não foi feito pelo Lirismo ou está estragado. Nada foi trazido.',
};

/** Why nothing can come in while the account cannot be read. */
const accountUnread = () =>
  navigator.onLine
    ? 'O Lirismo precisa ver antes o que já está na sua conta, e não conseguiu. Confira se você está na conta e tente de novo daqui a pouco.'
    : 'Sem conexão com a internet. O Lirismo precisa ver antes o que já está na sua conta.';

const openError = (err: unknown) => OPEN_ERROR[err instanceof StoryFileError && err.reason in OPEN_ERROR ? (err.reason as keyof typeof OPEN_ERROR) : 'broken'];

/** Configurações → Conta, with or without an account: the stories in a file, out and back in. */
export function StoryFileRows() {
  const count = useLiveQuery(() => db.stories.filter((s) => !isInTrash(s)).count(), []);
  const [busy, setBusy] = useState<'save' | 'open' | null>(null);
  const [found, setFound] = useState<FileStory[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [locked, setLocked] = useState<File | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function download(password?: string) {
    setSaving(false);
    setBusy('save');
    try {
      const file = await makeStoryFile(password);
      save(file.blob, file.name);
      if (file.missing) {
        await tell({ title: 'Faltou imagem no arquivo', message: `Os textos estão todos lá, mas ${images(file.missing)}.` });
      }
    } catch (err) {
      console.warn('Baixar as histórias falhou', err);
      const big = err instanceof StoryFileError && err.reason === 'big';
      tell({
        title: 'Não deu para baixar as histórias',
        message: big ? 'Um capítulo, ou todas elas juntas, passa do tamanho que o Lirismo consegue abrir depois. Elas continuam salvas aqui.' : 'Elas continuam salvas no Lirismo. Tente de novo daqui a pouco.',
      });
    } finally {
      setBusy(null);
    }
  }

  async function open(file: File) {
    setBusy('open');
    try {
      if (!(await accountRead())) {
        tell({ title: 'Não deu para abrir o arquivo', message: accountUnread() });
        return;
      }
      show(await openStoryFile(file));
    } catch (err) {
      if (err instanceof StoryFileError && err.reason === 'locked') return setLocked(file);
      console.warn('Abrir o arquivo falhou', err);
      tell({ title: 'Não deu para abrir o arquivo', message: openError(err) });
    } finally {
      setBusy(null);
    }
  }

  const show = (stories: FileStory[]) => {
    setLocked(null);
    if (stories.length) setFound(stories);
    else tell({ title: 'Arquivo vazio', message: 'Não há nenhuma história nele.' });
  };

  return (
    <>
      <div>
        <div>
          <h2>Baixar minhas histórias</h2>
          <p>Um arquivo com todas as histórias da sua biblioteca, para guardar onde quiser.</p>
          <small>Leva também as fichas e as versões anteriores, e pode ter uma senha. As da lixeira não vão.</small>
        </div>
        <button className="wall-btn" disabled={!count || !!busy} onClick={() => setSaving(true)}>{busy === 'save' ? 'Preparando…' : 'Baixar'}</button>
      </div>
      <div>
        <div>
          <h2>Trazer de um arquivo</h2>
          <p>Abre um arquivo baixado aqui e deixa você escolher quais histórias trazer.</p>
          <small>Nenhuma história que já está na biblioteca é substituída.</small>
        </div>
        <button className="wall-btn is-quiet" disabled={!!busy} onClick={() => input.current?.click()}>{busy === 'open' ? 'Abrindo…' : 'Escolher arquivo'}</button>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) open(file);
          }}
        />
      </div>
      {saving && <SaveDialog onSave={download} onClose={() => setSaving(false)} />}
      {locked && <UnlockDialog file={locked} onOpen={show} onClose={() => setLocked(null)} />}
      {found && <BringDialog stories={found} onClose={() => setFound(null)} />}
    </>
  );
}

/**
 * The file's password. Shown as it is typed, since a wrong one cannot be
 * recovered, and not a password field: the browser would offer to save it over
 * the one of the author's account.
 */
function PasswordInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <input
      className="input"
      autoFocus
      autoComplete="off"
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      maxLength={200}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/** Before downloading: with a password, or knowingly without one. */
function SaveDialog({ onSave, onClose }: { onSave: (password?: string) => void; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password.length < MIN_PASSWORD) return setError(`A senha precisa ter pelo menos ${MIN_PASSWORD} caracteres.`);
    if (password !== password.trim()) return setError('Tire o espaço do começo ou do fim da senha.');
    setBusy(true);
    if (await isLeakedPassword(password)) {
      setBusy(false);
      return setError(LEAKED_PASSWORD);
    }
    onSave(password);
  }

  return (
    <Modal title="Baixar minhas histórias" onClose={onClose}>
      <form className="account-form" onSubmit={submit}>
        <p className="account-intro">Com uma senha, só quem souber qual é abre o arquivo. Sem ela, qualquer pessoa que pegar o arquivo lê as suas histórias.</p>
        <label className="field">
          <span>Senha do arquivo</span>
          <PasswordInput value={password} onChange={setPassword} />
          <small className="account-hint">Pelo menos {MIN_PASSWORD} caracteres, diferente da senha da conta. Anote: se você esquecer, ninguém consegue abrir o arquivo, nem o Lirismo.</small>
        </label>
        {error && <p role="alert" className="form-error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => onSave()}>Baixar sem senha</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Um instante…' : 'Baixar com senha'}</button>
        </div>
      </form>
    </Modal>
  );
}

function UnlockDialog({ file, onOpen, onClose }: { file: File; onOpen: (stories: FileStory[]) => void; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!password.trim()) return setError('Escreva a senha do arquivo.');
    setBusy(true);
    setError('');
    try {
      // Without the space a phone's keyboard adds at the end.
      onOpen(await openStoryFile(file, password.trim()));
    } catch (err) {
      setBusy(false);
      if (err instanceof StoryFileError && err.reason === 'password') return setError('Não abriu. Confira a senha, com maiúsculas e minúsculas. Se ela estiver certa, o arquivo está estragado.');
      setError(openError(err));
    }
  }

  return (
    <Modal title="Este arquivo tem senha" onClose={busy ? undefined : onClose}>
      <form className="account-form" onSubmit={submit}>
        <label className="field">
          <span>Senha do arquivo</span>
          <PasswordInput value={password} onChange={setPassword} />
          <small className="account-hint">A que foi escolhida ao baixar, e não a da conta.</small>
        </label>
        {error && <p role="alert" className="form-error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Abrindo…' : 'Abrir'}</button>
        </div>
      </form>
    </Modal>
  );
}

const FATE_NOTE: Record<Fate, string> = {
  new: '',
  here: 'Já está na biblioteca, com o mesmo texto',
  trashed: 'Está na lixeira: volta para a biblioteca',
  copy: 'Há outra versão aqui: vem como cópia, ao lado dela',
};

/** The stories found in the file, for the author to pick. */
function BringDialog({ stories, onClose }: { stories: FileStory[]; onClose: () => void }) {
  const [picked, setPicked] = useState(() => new Set(stories.filter((s) => s.fate !== 'here')));
  const [busy, setBusy] = useState(false);
  const signedIn = !!useAccount().email;

  const toggle = (s: FileStory) => {
    const next = new Set(picked);
    if (!next.delete(s)) next.add(s);
    setPicked(next);
  };

  async function bring() {
    setBusy(true);
    const chosen = stories.filter((s) => picked.has(s));
    try {
      if (signedIn && (await mayNotFit(chosen))) {
        const go = await ask({
          title: 'Pode não caber na sua conta',
          message: 'Com essas histórias, a nuvem da sua conta pode ficar cheia. O que não couber fica só neste aparelho.',
          confirm: 'Trazer assim mesmo',
        });
        if (!go) return setBusy(false);
      }
      // Read again: the window may have been open for a while.
      if (!(await accountRead())) {
        setBusy(false);
        tell({ title: 'Não deu para trazer as histórias', message: accountUnread() });
        return;
      }
      const { missing } = await bringFromFile(chosen);
      onClose();
      const one = chosen.length === 1;
      tell({
        title: one ? 'História na biblioteca' : 'Histórias na biblioteca',
        message: (
          <>
            <p>{one ? 'Ela já está' : 'Elas já estão'} na sua biblioteca{signedIn ? ' e sobe' + (one ? '' : 'm') + ' para a sua conta em seguida' : ''}.</p>
            {missing > 0 && <p>Só {images(missing)}.</p>}
          </>
        ),
      });
    } catch (err) {
      console.warn('Trazer do arquivo falhou', err);
      setBusy(false);
      tell({ title: 'Não deu para trazer as histórias', message: 'Nada mudou na sua biblioteca. O aparelho pode estar sem espaço.' });
    }
  }

  return (
    <Modal title="Trazer do arquivo" onClose={busy ? undefined : onClose}>
      <ul className="file-stories">
        {stories.map((s) => {
          const [story] = s.bundle.stories;
          return (
            <li key={story.id}>
              <label>
                <input type="checkbox" checked={picked.has(s)} disabled={busy || s.fate === 'here'} onChange={() => toggle(s)} />
                <span>
                  <strong>{story.title.trim() || 'Sem título'}</strong>
                  <small>{plural(s.bundle.chapters.length, 'capítulo', 'capítulos')} · {plural(s.words, 'palavra', 'palavras')}</small>
                  {FATE_NOTE[s.fate] && <small>{FATE_NOTE[s.fate]}</small>}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <div className="dialog-actions">
        <button className="btn btn-ghost" disabled={busy} onClick={onClose}>Cancelar</button>
        <button className="btn btn-primary" data-autofocus disabled={busy || !picked.size} onClick={bring}>
          {busy ? 'Trazendo…' : picked.size ? `Trazer ${plural(picked.size, 'história', 'histórias')}` : 'Trazer'}
        </button>
      </div>
    </Modal>
  );
}
