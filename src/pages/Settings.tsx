import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { Navigate, NavLink, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { COVER_COLORS, db, isInTrash, type Story } from '../db';
import { useCoverUrl } from '../components/Cover';
import { Icon } from '../components/Icon';
import { TopBar } from '../components/TopBar';
import { Avatar } from '../components/Avatar';
import { statusText } from '../components/AccountMenu';
import { DeleteAccountDialog, SignInDialog, SignOutDialog, useAccount } from '../components/AccountDialogs';
import { tell } from '../components/Ask';
import { PhotoCropDialog } from '../components/PhotoCropDialog';
import { StoryFileRows } from '../components/StoryFileRows';
import { HandleInput, useHandleForm } from '../components/HandleField';
import { bringStashedStories, syncNow } from '../sync/engine';
import { stashedStories } from '../sync/stash';
import { NAME_MAX, removeImage, saveImage, saveName, useBannerUrl, usePhotoUrl, type Crop, type ImageKind, type Profile } from '../sync/profile';
import { useStoryColor } from '../lib/coverColor';
import { useOpening } from '../lib/opening';
import { lastSentence } from '../lib/text';
import { AUTO_SHEET, setSettings, SHEET_LABEL, THEME_LABEL, useSettings, type SheetColor, type Theme } from '../lib/settings';
import '../components/AccountMenu.css';
import './Settings.css';

type Section = 'perfil' | 'aparencia' | 'conta';

const SECTIONS: { id: Section; label: string; account?: boolean }[] = [
  { id: 'perfil', label: 'Perfil', account: true },
  { id: 'aparencia', label: 'Aparência' },
  // Without accounts (a preview of the site), the stories' file is still there.
  { id: 'conta', label: 'Conta' },
];

/**
 * Settings: the author's profile, the look of the app and the account, on the
 * wall of the last story written, as the library. A thread ties the section's
 * name to what it opens.
 */
export function Settings() {
  const { secao } = useParams();
  const account = useAccount();
  const navigate = useNavigate();
  const location = useLocation();
  const sections = SECTIONS.filter((s) => !s.account || account.configured);
  const section = sections.find((s) => s.id === secao);
  const stories = useLiveQuery(() => db.stories.orderBy('updatedAt').reverse().filter((s) => !isInTrash(s)).limit(3).toArray(), []);
  const color = useStoryColor(stories?.[0]);
  useOpening(!stories);

  if (!section) return <Navigate to={`/configuracoes/${sections[0].id}`} replace />;

  // Back to where the author came from; straight to the library when the page was opened directly.
  const back = () => (location.key === 'default' ? navigate('/') : navigate(-1));

  if (!stories) return null;

  return (
    <div className="wall" style={{ '--wall-from': color } as CSSProperties}>
      <TopBar />
      <main className="settings">
        <nav className="settings-nav" aria-label="Seções das configurações">
          <h1>Configurações</h1>
          {sections.map((s) => (
            <NavLink key={s.id} to={`/configuracoes/${s.id}`} replace className="settings-tab">
              {s.label}
            </NavLink>
          ))}
          <button className="settings-back" onClick={back}>Voltar</button>
        </nav>
        <section className="settings-panel" aria-label={section.label}>
          {section.id === 'perfil' && <ProfileSection />}
          {section.id === 'aparencia' && <AppearanceSection stories={stories} />}
          {section.id === 'conta' && <AccountSection />}
        </section>
      </main>
    </div>
  );
}

function SignInButton() {
  const [signingIn, setSigningIn] = useState(false);
  return (
    <>
      <button className="wall-btn" onClick={() => setSigningIn(true)}>Entrar</button>
      {signingIn && <SignInDialog onClose={() => setSigningIn(false)} />}
    </>
  );
}

/** The profile is the flap of a book's jacket, where the author is introduced. */
function ProfileSection() {
  const { email, profile } = useAccount();
  return (
    <div className="jacket">
      <div className="jacket-flap">
        {email && profile ? (
          <ProfileForm email={email} profile={profile} />
        ) : (
          <div className="jacket-empty">
            <span aria-hidden="true" />
            <p>Entre na sua conta para ter um perfil com foto e nome. Sem conta, as histórias ficam só neste aparelho.</p>
            <SignInButton />
          </div>
        )}
      </div>
      <div className="jacket-fold" aria-hidden="true" />
    </div>
  );
}

function ProfileForm({ email, profile }: { email: string; profile: Profile }) {
  const photo = usePhotoUrl(profile);
  const banner = useBannerUrl(profile);
  const [name, setName] = useState(profile?.name ?? '');
  const [busy, setBusy] = useState<'' | ImageKind | 'name'>('');
  const [saved, setSaved] = useState(false);
  const handle = useHandleForm(profile.userId);
  const [cropping, setCropping] = useState<{ kind: ImageKind; file: File }>();

  // The name changed on another device, or the profile just arrived.
  useEffect(() => setName(profile?.name ?? ''), [profile?.name]);

  const nameChanged = name.trim() !== profile.name;
  const handleChanged = handle.handle !== (handle.current ?? '');
  const saving = busy === 'name' || handle.busy;
  const canSave = !busy && !handle.busy && (nameChanged || handleChanged) && (!handleChanged || handle.canSave);

  const WHAT: Record<ImageKind, string> = { photo: 'a foto', banner: 'a capa' };

  async function apply(kind: ImageKind, file: File, crop: Crop) {
    setCropping(undefined);
    if (!navigator.onLine) return tell({ title: 'Sem internet', message: 'A imagem fica guardada na sua conta. Tente de novo quando a conexão voltar.' });
    setBusy(kind);
    try {
      await saveImage(profile.userId, kind, file, crop);
    } catch (err) {
      console.warn('Trocar a imagem falhou', kind, err);
      tell({ title: `Não deu para trocar ${WHAT[kind]}`, message: 'Tente outra imagem, em JPG, PNG ou WebP. Se a imagem estiver certa, tente de novo daqui a pouco.' });
    } finally {
      setBusy('');
    }
  }

  async function drop(kind: ImageKind) {
    setBusy(kind);
    try {
      await removeImage(profile.userId, kind);
    } catch (err) {
      console.warn('Tirar a imagem falhou', kind, err);
      tell({ title: `Não deu para tirar ${WHAT[kind]}`, message: 'Tente de novo daqui a pouco.' });
    } finally {
      setBusy('');
    }
  }

  async function submitName(): Promise<boolean> {
    setBusy('name');
    try {
      await saveName(name);
      return true;
    } catch (err) {
      console.warn('Salvar o nome falhou', err);
      tell({ title: 'Não deu para salvar o nome', message: navigator.onLine ? 'Tente de novo daqui a pouco.' : 'Sem conexão com a internet. Tente de novo quando ela voltar.' });
      return false;
    } finally {
      setBusy('');
    }
  }

  /** One button for the name and the @: only what changed is sent. */
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!canSave) return;
    if (nameChanged && !(await submitName())) return;
    if (handleChanged && !(await handle.submit(e))) return;
    setSaved(true);
    window.setTimeout(() => setSaved(false), 2500);
  }

  return (
    <>
      {/* The photo and the cover are changed right where they show. */}
      <div className={`profile-cover ${busy === 'banner' ? 'is-busy' : ''}`} style={banner ? { backgroundImage: `url(${banner})` } : undefined}>
        <ImageMenu
          className="profile-cover-btn"
          label={profile.banner ? 'Capa do perfil' : 'Pôr uma capa'}
          menuLabel="Capa do perfil"
          disabled={!!busy}
          onFile={(file) => setCropping({ kind: 'banner', file })}
          onAdjust={banner ? () => setCropping({ kind: 'banner', file: fileFrom(banner) }) : undefined}
          onRemove={profile.banner ? () => drop('banner') : undefined}
          removeLabel="Tirar a capa"
        >
          {busy === 'banner' ? 'Salvando…' : profile.banner ? 'Trocar capa' : 'Pôr uma capa'}
        </ImageMenu>
      </div>
      <span className={`profile-photo ${busy === 'photo' ? 'is-busy' : ''}`}>
        <Avatar profile={profile} email={email} size={116} />
        <ImageMenu
          className="profile-photo-btn"
          label={busy === 'photo' ? 'Salvando a foto…' : 'Foto do perfil'}
          menuLabel="Foto do perfil"
          disabled={!!busy}
          onFile={(file) => setCropping({ kind: 'photo', file })}
          onAdjust={profile.photo && photo ? () => setCropping({ kind: 'photo', file: fileFrom(photo) }) : undefined}
          onRemove={photo ? () => drop('photo') : undefined}
          removeLabel="Tirar a foto"
        >
          <span className="profile-photo-badge">
            <Icon name="camera" size={17} />
          </span>
        </ImageMenu>
      </span>

      <form className="profile-names" onSubmit={submit}>
        <label className="field">
          <span>Nome</span>
          <input className="input profile-name" value={name} maxLength={NAME_MAX} placeholder="Seu nome" onChange={(e) => setName(e.target.value)} />
        </label>
        <HandleInput form={handle} label="Nome de usuário" />
        {(nameChanged || handleChanged || saving) && (
          <button type="submit" className="wall-btn" disabled={!canSave}>{saving ? 'Salvando…' : 'Salvar'}</button>
        )}
        <span className="profile-saved" role="status">
          {saved && !nameChanged && !handleChanged && (
            <>
              <Icon name="check" size={14} />
              Salvo
            </>
          )}
        </span>
      </form>
      <p className="profile-hint">
        {profile.googlePhoto && profile.photo === undefined
          ? 'Esta é a foto da sua conta Google. Toque nela ou na capa para trocar.'
          : 'Toque na foto ou na capa para trocar, ajustar a parte que aparece ou tirar.'}
      </p>

      {cropping && (
        <PhotoCropDialog
          file={cropping.file}
          kind={cropping.kind}
          onCancel={() => setCropping(undefined)}
          onDone={(crop) => apply(cropping.kind, cropping.file, crop)}
        />
      )}
    </>
  );
}

/** What each theme preview shows, whatever the current theme is: the wall (as in wall.css) and the ground. */
const THEME_PREVIEW: Record<Theme, { light: number; chroma: number; mix: string; ground: string; ink: string }> = {
  claro: { light: 0.34, chroma: 0.092, mix: '55%', ground: '#f3efe6', ink: '#1f2421' },
  meio: { light: 0.3, chroma: 0.08, mix: '45%', ground: '#2f2c28', ink: '#ede7db' },
  escuro: { light: 0.225, chroma: 0.068, mix: '30%', ground: '#161513', ink: '#ece6da' },
};
const SHEET_PREVIEW: Record<Exclude<SheetColor, 'auto'>, { bg: string; ink: string }> = {
  branca: { bg: '#fffdf8', ink: '#24221e' },
  amarelada: { bg: '#f3e8cc', ink: '#2b2418' },
  preta: { bg: '#1b1a18', ink: '#e6e0d4' },
};
/** On the sheets of an author who has not written yet. */
const SAMPLE = 'A casa ficava no fim da rua, e ninguém lembrava quem tinha morado ali.';

/** The themes are three views of the author's own shelf; the sheets carry the author's own words. */
function AppearanceSection({ stories }: { stories: Story[] }) {
  const { theme, sheet } = useSettings();
  const last = stories[0]?.lastChapterId;
  const text = useLiveQuery(async () => {
    const chapter = last && (await db.chapters.get(last));
    return (chapter && lastSentence(chapter.content)) || SAMPLE;
  }, [last]);

  return (
    <>
      <fieldset className="choices">
        <legend>
          <h2>Tema</h2>
        </legend>
        <div className="choices-themes">
          {(Object.keys(THEME_LABEL) as Theme[]).map((t) => {
            const c = THEME_PREVIEW[t];
            const style = { '--l': c.light, '--c': c.chroma, '--mix': c.mix, '--view-ground': c.ground, '--view-ink': c.ink } as CSSProperties;
            return (
              <label key={t} className="choice">
                <input type="radio" name="tema" className="sr-only" checked={theme === t} onChange={() => setSettings({ theme: t })} />
                <span className="theme-view" style={style} aria-hidden="true">
                  <span className="theme-view-wall">
                    {[0, 1, 2].map((i) => (stories[i] ? <MiniBook key={i} story={stories[i]} /> : <i key={i} style={{ background: COVER_COLORS[i] }} />))}
                  </span>
                  <span className="theme-view-lines" />
                </span>
                <span className="choice-label">{THEME_LABEL[t]}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="choices">
        <legend>
          <h2>Cor da folha</h2>
          <p>A folha onde você escreve os capítulos. O PDF sai sempre em folha branca.</p>
        </legend>
        <div className="choices-sheets">
          {(Object.keys(SHEET_LABEL) as SheetColor[]).map((s) => {
            const c = SHEET_PREVIEW[s === 'auto' ? AUTO_SHEET[theme] : s];
            return (
              <label key={s} className="choice">
                <input type="radio" name="folha" className="sr-only" checked={sheet === s} onChange={() => setSettings({ sheet: s })} />
                <span className="sheet-view" style={{ background: c.bg, color: c.ink }} aria-hidden="true">
                  <span>{text}</span>
                </span>
                <span className="choice-label">{SHEET_LABEL[s]}</span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <p className="settings-foot">O tema e a cor da folha ficam guardados neste aparelho.</p>
    </>
  );
}

function MiniBook({ story }: { story: Story }) {
  const url = useCoverUrl(story.coverImage);
  return <i style={{ background: url ? `center / cover url("${url}")` : story.coverColor }} />;
}

function AccountSection() {
  const account = useAccount();
  const [signingOut, setSigningOut] = useState(false);
  const [deleting, setDeleting] = useState(false);

  if (!account.email) {
    return (
      <div className="account-rows">
        {account.configured && (
          <div>
            <p>Com uma conta, as suas histórias ficam guardadas na nuvem e abrem em qualquer aparelho.</p>
            <SignInButton />
          </div>
        )}
        <StoryFileRows />
      </div>
    );
  }

  return (
    <>
      <div className="account-rows">
        <div>
          <div>
            <h2>E-mail</h2>
            <p>{account.email}</p>
            <small>Só você vê. No cartão da conta aparecem o nome e o @.</small>
          </div>
        </div>
        <div>
          <div>
            <h2>Sincronização</h2>
            <p className={`account-state is-${account.status}`} aria-live="polite">{statusText(account)}</p>
            {account.status === 'synced' && <small>As mudanças sobem sozinhas, alguns segundos depois de cada uma.</small>}
          </div>
          <button className="wall-btn" disabled={account.status === 'syncing'} onClick={() => syncNow(true)}>Sincronizar agora</button>
        </div>
        <StashedStories />
        <StoryFileRows />
        <div>
          <div>
            <h2>Sair da conta</h2>
            <small>Você escolhe se as histórias continuam neste aparelho.</small>
          </div>
          <button className="wall-btn is-quiet" onClick={() => setSigningOut(true)}>Sair</button>
        </div>
        <div>
          <div>
            <h2>Excluir a conta</h2>
            <small>Apaga a conta e tudo o que está na nuvem.</small>
          </div>
          <button className="wall-btn is-quiet is-danger" onClick={() => setDeleting(true)}>Excluir minha conta</button>
        </div>
      </div>
      {signingOut && <SignOutDialog onClose={() => setSigningOut(false)} />}
      {deleting && <DeleteAccountDialog email={account.email} onClose={() => setDeleting(false)} />}
    </>
  );
}

/** The stories that were on this device when the author signed in, still out of the account. */
function StashedStories() {
  const stories = useLiveQuery(stashedStories, []);
  const { lastSync, status } = useAccount();
  const [busy, setBusy] = useState(false);

  // Until the first sync ends, some of them may turn out to be in the account already.
  if (!stories?.length || (!lastSync && status === 'syncing' && !busy)) return null;
  const one = stories.length === 1;

  async function bring() {
    setBusy(true);
    let done = false;
    try {
      done = await bringStashedStories();
    } catch (err) {
      console.warn('Trazer as histórias do aparelho falhou', err);
    }
    setBusy(false);
    if (done) {
      tell({
        title: one ? 'História na sua conta' : 'Histórias na sua conta',
        message: one ? 'Ela já está na sua biblioteca.' : 'Elas já estão na sua biblioteca.',
      });
    } else {
      tell({
        title: 'Não deu para trazer as histórias',
        message: navigator.onLine ? 'Elas continuam guardadas neste aparelho. Tente de novo daqui a pouco.' : 'Sem conexão com a internet. Elas continuam guardadas neste aparelho.',
      });
    }
  }

  return (
    <div>
      <div>
        <h2>Tem história salva neste aparelho?</h2>
        <p>{stories.slice(0, 3).map((s) => `“${s.title}”`).join(', ')}{stories.length > 3 && ` e mais ${stories.length - 3}`}</p>
        <small>{one ? 'Ela já estava aqui quando você entrou e ainda não faz parte da sua conta.' : 'Elas já estavam aqui quando você entrou e ainda não fazem parte da sua conta.'}</small>
      </div>
      <button className="wall-btn" disabled={busy} onClick={bring}>{busy ? 'Trazendo…' : 'Trazer para a conta'}</button>
    </div>
  );
}

/** A saved image (a data URL) as a file, to adjust it again in the editor. */
function fileFrom(dataUrl: string): File {
  const [head, body] = dataUrl.split(',');
  const type = /data:([^;]+)/.exec(head)?.[1] ?? 'image/jpeg';
  const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return new File([bytes], 'atual.jpg', { type });
}

type ImageMenuProps = {
  className: string;
  /** What the button says to a screen reader. */
  label: string;
  menuLabel: string;
  disabled: boolean;
  onFile: (file: File) => void;
  onAdjust?: () => void;
  onRemove?: () => void;
  removeLabel: string;
  children: ReactNode;
};

/**
 * The button on the cover or on the photo. With nothing to adjust or take out
 * it goes straight to choosing a file; otherwise it opens a small menu.
 */
function ImageMenu({ className, label, menuLabel, disabled, onFile, onAdjust, onRemove, removeLabel, children }: ImageMenuProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const hasMenu = !!onAdjust || !!onRemove;

  useEffect(() => {
    if (!open) return;
    ref.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        ref.current?.querySelector<HTMLElement>('[aria-haspopup]')?.focus();
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])];
        const at = items.indexOf(document.activeElement as HTMLElement);
        items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
      }
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', keys);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', keys);
    };
  }, [open]);

  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    <div className={`image-menu ${className}`} ref={ref}>
      <button
        type="button"
        className="image-menu-btn"
        aria-label={label}
        aria-haspopup={hasMenu ? 'menu' : undefined}
        aria-expanded={hasMenu ? open : undefined}
        disabled={disabled}
        onClick={() => (hasMenu ? setOpen((o) => !o) : input.current?.click())}
      >
        {children}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onFile(file);
        }}
      />
      {open && (
        <div className="image-menu-list" role="menu" aria-label={menuLabel}>
          <button type="button" role="menuitem" onClick={run(() => input.current?.click())}>
            <Icon name="upload" size={16} />
            Escolher outra imagem
          </button>
          {onAdjust && (
            <button type="button" role="menuitem" onClick={run(onAdjust)}>
              <Icon name="crop" size={16} />
              Ajustar a parte que aparece
            </button>
          )}
          {onRemove && (
            <button type="button" role="menuitem" className="is-danger" onClick={run(onRemove)}>
              <Icon name="trash" size={16} />
              {removeLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
