import { getSchema, type JSONContent } from '@tiptap/react';
import type { Schema } from '@tiptap/pm/model';
import {
  COVER_COLORS, db, EXTERNAL_NARRATORS, isInTrash, KIND_LABEL, NO_CHAPTER, SCENE_STATUS_LABEL, STATUS_LABEL, THREAD_KIND_LABEL, THREAD_STATUS_LABEL,
  type Chapter, type ChapterVersion, type Entry, type Narrator, type Scene, type Story, type Thread,
} from '../db';
import { ALIGNMENTS, contentExtensions } from '../editor/extensions';
import { SYNCED_TABLES } from '../sync/middleware';
import { copyOf, readStory, tablesOf, taken, written, type Bundle } from '../sync/stash';
import { BOOK_FONTS, TITLE_STYLES } from './bookLook';
import { BANNER_HEIGHT, BANNER_WIDTH, COVER_MAX_BYTES, dataUrl, fillJpeg, shrinkCover } from './image';
import { lock, unlock, type Locked } from './lock';
import { countWords, plainText } from './text';

/*
 * The author's stories in a file, to keep anywhere and bring back later, with
 * or without an account.
 *
 * A file may come from someone else, or have been changed by hand, so nothing
 * in it is trusted: every record is rebuilt field by field from what the app
 * knows, the text goes through the editor's own schema, images are drawn
 * again, and a record already on this device is never written over.
 */

const APP = 'lirismo';
const FORMAT = 1;
export const MAX_FILE_BYTES = 200 * 1024 * 1024;
/** As many as an account takes (supabase/schema.sql). */
const MAX_RECORDS = 50_000;
/** The server's limit for one record (records_data_size). A chapter this long has some 700 thousand words. */
const MAX_RECORD_BYTES = 5 * 1024 * 1024;
const MAX_VERSIONS = 2;

/** `big`: over the size limit. `newer`: made by a later app. `locked`: needs a password; `password`: not that one. `broken`: anything else that is not our file. */
export class StoryFileError extends Error {
  constructor(readonly reason: 'big' | 'newer' | 'locked' | 'password' | 'broken') {
    super(reason);
  }
}
const broken = () => new StoryFileError('broken');

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);

/* ---------- Saving ---------- */

/** The file with every story in the library, locked if there is a password, and how many images could not go along. */
export async function makeStoryFile(password?: string) {
  const stories = (await db.stories.orderBy('updatedAt').reverse().toArray()).filter((s) => !isInTrash(s));
  const parts: string[] = [`{"app":"${APP}","format":${FORMAT},"savedAt":${Date.now()},"stories":[`];
  let missing = 0;
  let count = 0;
  const image = async (blob: Blob | undefined, shrink: (b: Blob) => Promise<Blob>) => {
    if (!blob) return undefined;
    try {
      return await dataUrl((await fitsAsIs(blob)) ? blob : await shrink(blob));
    } catch {
      missing++;
      return undefined;
    }
  };
  for (const { id } of stories) {
    const own = await readStory(db, id);
    if (!own.stories.length) continue; // Deleted meanwhile, in another tab.
    const chapters = [];
    for (const { bannerImage, ...c } of own.chapters) {
      if (c.bannerId && !bannerImage) missing++;
      chapters.push({ ...c, bannerImage: await image(bannerImage, drawBanner) });
    }
    const [{ coverImage, ...story }] = own.stories;
    const bundle = { ...own, stories: [{ ...story, coverImage: await image(coverImage, shrinkCover) }], chapters };
    parts.push(`${count++ ? ',' : ''}${JSON.stringify(bundle)}`);
  }
  parts.push(']}');
  const type = 'application/json';
  let blob = new Blob(parts, { type });
  if (password) blob = new Blob([JSON.stringify({ app: APP, format: FORMAT, locked: await lock(blob, password) })], { type });
  // Opened as it will be one day: a file that could not come back must not pass for a copy.
  const back = await openStoryFile(blob, password);
  if (back.length !== count) throw broken();
  return { blob, name: `lirismo-${new Date().toLocaleDateString('sv-SE')}.json`, missing };
}

/* ---------- Images ---------- */

const JPEG_URL = 'data:image/jpeg;base64,';
const MAX_IMAGE_CHARS = 2 * 1024 * 1024;
/** Ours have at most 1058; a much bigger one would only be there to take up the device's memory. */
const MAX_IMAGE_SIDE = 2000;

const drawBanner = (b: Blob) => fillJpeg(b, BANNER_WIDTH, BANNER_HEIGHT, 0.8);

/** The size a JPEG says it has, read without decoding it: a tiny file can claim a gigantic image. */
function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const u16 = (at: number) => (bytes[at] << 8) | bytes[at + 1];
  let at = 2;
  while (at + 9 < bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1];
    if (marker === 0xff) {
      at++;
      continue;
    }
    // Start of frame: C0 to CF, except the tables (C4, C8, CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { height: u16(at + 5), width: u16(at + 7) };
    const length = u16(at + 2);
    if (length < 2) return null;
    at += 2 + length;
  }
  return null;
}

const drawable = (bytes: Uint8Array) => {
  const size = jpegSize(bytes);
  return !!size && size.width > 0 && size.height > 0 && size.width <= MAX_IMAGE_SIDE && size.height <= MAX_IMAGE_SIDE;
};

const fitsAsIs = async (blob: Blob) => blob.size <= COVER_MAX_BYTES && drawable(new Uint8Array(await blob.arrayBuffer()));

/** The image drawn again as one of ours; undefined for anything that is not a sane JPEG. */
async function readImage(value: unknown, draw: (b: Blob) => Promise<Blob>): Promise<Blob | undefined> {
  if (typeof value !== 'string' || !value.startsWith(JPEG_URL) || value.length > MAX_IMAGE_CHARS) return undefined;
  try {
    const bytes = Uint8Array.from(atob(value.slice(JPEG_URL.length)), (c) => c.charCodeAt(0));
    return drawable(bytes) ? await draw(new Blob([bytes], { type: 'image/jpeg' })) : undefined;
  } catch {
    return undefined;
  }
}

/* ---------- Text ---------- */

let schema: Schema | undefined;
const editorSchema = () => (schema ??= getSchema(contentExtensions()));

/**
 * Without the two things the server's JSON refuses (a null character and half
 * of a surrogate pair): one of them would hold up everything the account sends.
 */
const sane = (s: string) => s.replace(/\0|\p{Surrogate}/gu, '');

/** Far deeper than the editor ever nests; a deeper text is cut here, before it can overflow the stack. */
const MAX_DEPTH = 64;

/** The attributes worth keeping, each with what it may hold. The rest takes the editor's default. */
const ATTRS: Record<string, (v: unknown) => boolean> = {
  textAlign: (v) => ALIGNMENTS.includes(v as string),
  level: (v) => v === 2 || v === 3,
  start: (v) => Number.isSafeInteger(v) && (v as number) >= 0,
  type: (v) => ['1', 'a', 'A', 'i', 'I'].includes(v as string),
  href: (v) => typeof v === 'string' && v.length <= 2000 && v === sane(v) && /^(https?:\/\/|mailto:)/i.test(v),
};

const cleanAttrs = (attrs: unknown) => (isObject(attrs) ? Object.fromEntries(Object.entries(attrs).filter(([k, v]) => Object.hasOwn(ATTRS, k) && ATTRS[k](v))) : {});

function cleanNode(node: Raw, depth: number): JSONContent {
  const { nodes, marks } = editorSchema();
  const out: JSONContent = { type: node.type as string };
  if (node.type === 'text') {
    out.text = sane(node.text as string);
    out.marks = (Array.isArray(node.marks) ? node.marks : [])
      .filter((m) => isObject(m) && typeof m.type === 'string' && Object.hasOwn(marks, m.type))
      .map((m) => ({ type: m.type, attrs: cleanAttrs(m.attrs) }))
      // A link without an address we accept is only its text.
      .filter((m) => m.type !== 'link' || m.attrs.href);
    return out;
  }
  out.attrs = cleanAttrs(node.attrs);
  out.content = (Array.isArray(node.content) && depth < MAX_DEPTH ? node.content : [])
    .filter((n) => isObject(n) && typeof n.type === 'string' && n.type !== 'doc' && Object.hasOwn(nodes, n.type))
    .filter((n) => n.type !== 'text' || (typeof n.text === 'string' && sane(n.text)))
    .map((n) => cleanNode(n, depth + 1));
  return out;
}

/** A chapter's text as the editor itself would write it. One it could not open keeps the words, in plain paragraphs. */
function cleanDoc(value: unknown): JSONContent {
  const doc = cleanNode({ ...(isObject(value) ? value : {}), type: 'doc' }, 0);
  try {
    const node = editorSchema().nodeFromJSON(doc);
    node.check();
    return node.toJSON();
  } catch {
    const lines = plainText(doc).split('\n');
    return { type: 'doc', content: lines.map((text) => ({ type: 'paragraph', ...(text && { content: [{ type: 'text', text }] }) })) };
  }
}

/* ---------- Records ---------- */

const SHORT = 2_000;
const LONG = 1_000_000;
const YEAR_2100 = Date.UTC(2100, 0);

const text = (v: unknown, max = LONG) => (typeof v === 'string' ? sane(v.slice(0, max)) : '');
const number = (v: unknown, fallback: number, max = Number.MAX_SAFE_INTEGER) => (typeof v === 'number' && v >= 0 && v <= max ? v : fallback);
const time = (v: unknown) => number(v, 0, YEAR_2100);
const oneOf = <T extends object>(options: T, v: unknown): (keyof T & string) | undefined => (typeof v === 'string' && Object.hasOwn(options, v) ? (v as keyof T & string) : undefined);
const dates = (r: Raw) => ({ createdAt: time(r.createdAt), updatedAt: time(r.updatedAt) });
/** Leaves out what is undefined, as the records the app writes. */
const compact = <T extends object>(r: T) => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined)) as T;

/** Rebuilds a story and all that is its own, keeping only links that lead somewhere inside it. Images are read later. */
function cleanBundle(raw: Record<(typeof SYNCED_TABLES)[number], Raw[]>): Bundle {
  const idsOf = (rows: Raw[]) => new Set(rows.map((r) => r.id as string));
  const chapterIds = idsOf(raw.chapters);
  const sceneIds = idsOf(raw.scenes);
  const characterIds = idsOf(raw.entries.filter((e) => e.kind === 'personagem'));
  const link = (ids: Set<string>, v: unknown) => (typeof v === 'string' && ids.has(v) ? v : undefined);
  const narrator = (v: unknown): Narrator | undefined => {
    if (!isObject(v)) return undefined;
    if (v.kind === 'externo') return { kind: 'externo', label: text(v.label, SHORT) || EXTERNAL_NARRATORS[0] };
    const id = v.kind === 'personagem' && link(characterIds, v.id);
    return id ? { kind: 'personagem', id } : undefined;
  };

  const s = raw.stories[0];
  const storyId = s.id as string;
  const story: Story = {
    id: storyId,
    title: text(s.title, SHORT),
    synopsis: text(s.synopsis),
    genre: text(s.genre, SHORT),
    status: oneOf(STATUS_LABEL, s.status) ?? 'escrita',
    coverColor: typeof s.coverColor === 'string' && /^#[0-9a-f]{6}$/i.test(s.coverColor) ? s.coverColor : COVER_COLORS[0],
    bookFont: oneOf(BOOK_FONTS, s.bookFont),
    titleStyle: oneOf(TITLE_STYLES, s.titleStyle),
    lastChapterId: link(chapterIds, s.lastChapterId),
    ...dates(s),
  };

  const chapters = raw.chapters.map((c, i): Chapter => {
    const content = cleanDoc(c.content);
    return {
      id: c.id as string,
      storyId,
      order: number(c.order, i + 1),
      title: text(c.title, SHORT),
      narrator: narrator(c.narrator),
      content,
      wordCount: countWords(content),
      pageCount: Math.max(1, Math.round(number(c.pageCount, 1, 100_000))),
      bannerId: typeof c.bannerId === 'string' && UUID.test(c.bannerId) ? c.bannerId : undefined,
      ...dates(c),
    };
  });

  const versions = raw.versions
    .filter((v) => link(chapterIds, v.chapterId))
    .sort((a, b) => time(b.createdAt) - time(a.createdAt));
  const kept = new Map<unknown, number>();
  const newest = versions.filter((v) => {
    kept.set(v.chapterId, (kept.get(v.chapterId) ?? 0) + 1);
    return kept.get(v.chapterId)! <= MAX_VERSIONS;
  });

  return {
    stories: [compact(story)],
    chapters: chapters.map(compact),
    versions: newest.map((v): ChapterVersion => {
      const content = cleanDoc(v.content);
      return { id: v.id as string, chapterId: v.chapterId as string, content, wordCount: countWords(content), label: text(v.label, SHORT), createdAt: time(v.createdAt) };
    }),
    entries: raw.entries.map((e): Entry => ({
      id: e.id as string,
      storyId,
      kind: oneOf(KIND_LABEL, e.kind) ?? 'regra',
      name: text(e.name, SHORT),
      summary: text(e.summary),
      description: text(e.description),
      motivations: text(e.motivations),
      relations: text(e.relations),
      ...dates(e),
    })),
    scenes: raw.scenes.map((c, i): Scene => compact({
      id: c.id as string,
      storyId,
      chapterId: link(chapterIds, c.chapterId) ?? NO_CHAPTER,
      order: number(c.order, i + 1),
      title: text(c.title, SHORT),
      description: text(c.description),
      goal: text(c.goal),
      conflict: text(c.conflict),
      outcome: text(c.outcome),
      narrator: narrator(c.narrator),
      characterIds: [...new Set((Array.isArray(c.characterIds) ? c.characterIds : []).filter((id) => link(characterIds, id)))],
      status: oneOf(SCENE_STATUS_LABEL, c.status) ?? 'planejada',
      ...dates(c),
    })),
    threads: raw.threads.map((t): Thread => compact({
      id: t.id as string,
      storyId,
      kind: oneOf(THREAD_KIND_LABEL, t.kind) ?? 'acontecimento',
      title: text(t.title, SHORT),
      note: text(t.note),
      originChapterId: link(chapterIds, t.originChapterId),
      originSceneId: link(sceneIds, t.originSceneId),
      status: oneOf(THREAD_STATUS_LABEL, t.status) ?? 'aberto',
      endChapterId: link(chapterIds, t.endChapterId),
      endSceneId: link(sceneIds, t.endSceneId),
      endNote: text(t.endNote),
      ...dates(t),
    })),
  };
}

/* ---------- Opening ---------- */

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/**
 * What bringing a story would do: `new` comes as it is; `here` is in the
 * library already, just the same; `trashed` too, but in the trash, and comes
 * out of it; `copy` is there in another version, and comes beside it.
 */
export type Fate = 'new' | 'here' | 'trashed' | 'copy';
type Images = { cover?: unknown; banners: Map<string, unknown> };
export type FileStory = { bundle: Bundle; images: Images; fate: Fate; words: number };

function parse(text: string): Raw {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw broken();
  }
  if (!isObject(data) || data.app !== APP || typeof data.format !== 'number') throw broken();
  if (data.format > FORMAT) throw new StoryFileError('newer');
  return data;
}

function isBase64(v: unknown, length?: number) {
  if (typeof v !== 'string' || (length && v.length !== length)) return false;
  try {
    return !!atob(v);
  } catch {
    return false;
  }
}

/** Reads a file. Either all of it makes sense or it throws a StoryFileError; nothing is written. */
export async function openStoryFile(file: Blob, password?: string): Promise<FileStory[]> {
  if (file.size > MAX_FILE_BYTES) throw new StoryFileError('big');
  let data = parse(await file.text());
  if (data.locked !== undefined) {
    const { locked } = data;
    if (!isObject(locked) || !isBase64(locked.salt, 24) || !isBase64(locked.iv, 16) || !isBase64(locked.data)) throw broken();
    if (!password) throw new StoryFileError('locked');
    const text = await unlock(locked as Locked, password);
    if (text === null) throw new StoryFileError('password');
    data = parse(text);
  }
  if (!Array.isArray(data.stories)) throw broken();

  // The whole file is checked before any of it is used.
  const seen = new Set<string>();
  for (const raw of data.stories) {
    if (!isObject(raw)) throw broken();
    for (const t of SYNCED_TABLES) {
      const rows = raw[t];
      if (!Array.isArray(rows)) throw broken();
      for (const r of rows) {
        if (!isObject(r) || typeof r.id !== 'string' || !UUID.test(r.id) || seen.has(r.id)) throw broken();
        seen.add(r.id);
        if (seen.size > MAX_RECORDS) throw new StoryFileError('big');
      }
    }
    if ((raw.stories as unknown[]).length !== 1) throw broken();
  }

  const found: FileStory[] = [];
  for (const raw of data.stories) {
    const bundle = cleanBundle(raw);
    // One past the limit could hold up everything the account sends.
    if (SYNCED_TABLES.some((t) => bundle[t].some((r) => sizeOf(r) > MAX_RECORD_BYTES))) throw new StoryFileError('big');
    const images: Images = {
      cover: raw.stories[0].coverImage,
      banners: new Map(raw.chapters.filter((c: Raw) => c.bannerImage).map((c: Raw) => [c.id, c.bannerImage])),
    };
    found.push({ bundle, images, fate: await fateOf(bundle, images), words: bundle.chapters.reduce((n, c) => n + c.wordCount, 0) });
  }
  return found;
}

async function fateOf(bundle: Bundle, images: Images): Promise<Fate> {
  const [story] = bundle.stories;
  const here = await readStory(db, story.id);
  if (!here.stories.length) return (await taken(bundle)) ? 'copy' : 'new';
  // Cleaned the same way, so what only the cleaning changes does not count. Versions
  // come and go by themselves: the text of the chapters is what tells.
  const mine = cleanBundle(here as unknown as Parameters<typeof cleanBundle>[0]);
  for (const t of SYNCED_TABLES) {
    if (t === 'versions') continue;
    const byId = new Map((mine[t] as { id: string }[]).map((r) => [r.id, written(r as Raw)]));
    for (const r of bundle[t]) if (byId.get(r.id) !== written(r as unknown as Raw)) return 'copy';
  }
  if (images.cover && !here.stories[0].coverImage) return 'copy';
  if (here.chapters.some((c) => images.banners.has(c.id) && !c.bannerImage)) return 'copy';
  return isInTrash(here.stories[0]) ? 'trashed' : 'here';
}

/* ---------- Bringing in ---------- */

/**
 * Puts the chosen stories in the library: all of them or, if anything fails,
 * none. With an account they go up like any other change; call it only once
 * the library has what the account has (accountRead).
 */
export async function bringFromFile(chosen: FileStory[]) {
  const ready: { bundle: Bundle; fate: Fate }[] = [];
  let missing = 0;
  // Images first: a database transaction does not wait for them.
  for (const { bundle, images } of chosen) {
    const fate = await fateOf(bundle, images); // The library may have changed since the file was opened.
    if (fate === 'here' || fate === 'trashed') {
      ready.push({ bundle, fate });
      continue;
    }
    const coverImage = await readImage(images.cover, shrinkCover);
    if (images.cover && !coverImage) missing++;
    const chapters: Chapter[] = [];
    for (const { bannerId, ...c } of bundle.chapters) {
      const bannerImage = await readImage(images.banners.get(c.id), drawBanner);
      if (images.banners.has(c.id) && !bannerImage) missing++;
      // An id without its image would wait forever for a download.
      chapters.push(bannerImage ? { ...c, bannerId: bannerId ?? crypto.randomUUID(), bannerImage } : c);
    }
    ready.push({ fate, bundle: { ...bundle, stories: [{ ...bundle.stories[0], ...(coverImage && { coverImage }) }], chapters } });
  }

  await db.transaction('rw', tablesOf(db), async () => {
    for (const { bundle, fate } of ready) {
      const { id } = bundle.stories[0];
      if (fate === 'here') continue;
      if (fate === 'trashed') {
        await db.stories.update(id, { deletedAt: undefined, updatedAt: Date.now() });
        continue;
      }
      const coming = fate === 'copy' || (await taken(bundle)) ? copyOf(bundle, 'cópia do arquivo') : bundle;
      // add, not put: a record that is already there would stop everything instead of being lost.
      for (const t of SYNCED_TABLES) await db.table(t).bulkAdd(coming[t]);
    }
  });
  return { missing };
}

/* ---------- Space in the account ---------- */

/** The account's limit (records_quota in supabase/schema.sql). */
const ACCOUNT_BYTES = 20 * 1024 * 1024;
const sizeOf = (r: object) => new Blob([JSON.stringify({ ...r, coverImage: undefined, bannerImage: undefined })]).size;

/** Whether the stories may not fit in the account. The server compresses the text, so this errs on the side of warning. */
export async function mayNotFit(chosen: FileStory[]) {
  let bytes = 0;
  let records = 0;
  const count = (r: object) => {
    bytes += sizeOf(r);
    records++;
  };
  for (const { bundle, fate } of chosen) {
    if (fate === 'here' || fate === 'trashed') continue;
    for (const t of SYNCED_TABLES) bundle[t].forEach(count);
  }
  for (const t of SYNCED_TABLES) await db.table(t).each(count);
  return bytes > ACCOUNT_BYTES || records > MAX_RECORDS;
}
