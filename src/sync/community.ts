import { useEffect, useRef, useState } from 'react';
import type { JSONContent } from '@tiptap/react';
import { db, type Chapter, type Story } from '../db';
import { useCoverUrl } from '../components/Cover';
import { sheetLook } from '../lib/bookLook';
import { toGenre } from '../lib/genres';
import { blobHash, coverThumb, thumbHash } from '../lib/image';
import { plainText } from '../lib/text';
import { refused, supabase } from './supabase';

/*
 * The community: stories authors chose to publish, readable by anyone, even
 * without an account (tables `publications` and `published_chapters`, in
 * supabase/schema.sql). Publishing copies the chapter: what readers see
 * changes only when the author updates it, except the cover, which follows
 * the story by itself (refreshCovers). The cover image, when there is one, is
 * a copy at covers/{user_id}/publicada-{storyId}, and a chapter's image, at
 * covers/{user_id}/pubcap-{chapterId}: the only files of the bucket anyone
 * can read, while something published points to them.
 */

export type Publication = {
  id: string;
  story_id: string;
  title: string;
  synopsis: string;
  genre: string;
  cover_color: string;
  cover_path: string | null;
  author_name: string;
  /** Keys of lib/bookLook.ts, or unknown ones from a newer app. */
  book_font: string;
  title_style: string;
  /** The small cover, a data URL; empty in stories published before it existed. */
  cover_thumb: string;
  chapter_count: number;
  last_chapter_at: string;
  profiles: { handle: string } | null;
};

/** A published chapter without its text, for the table of contents. */
export type PublishedChapterInfo = {
  chapter_id: string;
  position: number;
  title: string;
  word_count: number;
  excerpt: string;
  source_updated_at: number;
  published_at: string;
  /** The image across the top, in Storage. */
  banner_path: string | null;
};

export type PublishedChapter = PublishedChapterInfo & { content: JSONContent };

const PUBLICATION_FIELDS = 'id, story_id, title, synopsis, genre, cover_color, cover_path, cover_thumb, author_name, book_font, title_style, chapter_count, last_chapter_at, profiles(handle)';
const CHAPTER_INFO_FIELDS = 'chapter_id, position, title, word_count, excerpt, source_updated_at, published_at, banner_path';

/** The account went over the limits for published stories (supabase/schema.sql). */
export const isPublishQuota = (error: { message?: string } | null) => !!error?.message?.includes('lirismo_pub_quota');

/** The latest stories with at least one chapter, the most recently added chapter first. */
export async function listPublications(limit = 30): Promise<Publication[]> {
  const { data, error } = await supabase!
    .from('publications')
    .select(PUBLICATION_FIELDS)
    .gt('chapter_count', 0)
    .order('last_chapter_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data as unknown as Publication[];
}

/** A story and its table of contents; null when it is not (or no longer) published. */
export async function getPublication(id: string): Promise<{ publication: Publication; chapters: PublishedChapterInfo[] } | null> {
  // Not a uuid: no such story, without asking the server.
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [pub, chapters] = await Promise.all([
    supabase!.from('publications').select(PUBLICATION_FIELDS).eq('id', id).maybeSingle(),
    supabase!.from('published_chapters').select(CHAPTER_INFO_FIELDS).eq('publication_id', id).order('position'),
  ]);
  if (pub.error) throw pub.error;
  if (chapters.error) throw chapters.error;
  if (!pub.data) return null;
  return { publication: pub.data as unknown as Publication, chapters: chapters.data as PublishedChapterInfo[] };
}

export async function getPublishedChapter(publicationId: string, chapterId: string): Promise<PublishedChapter | null> {
  const { data, error } = await supabase!
    .from('published_chapters')
    .select(`${CHAPTER_INFO_FIELDS}, content`)
    .eq('publication_id', publicationId)
    .eq('chapter_id', chapterId)
    .maybeSingle();
  if (error) throw error;
  return data as PublishedChapter | null;
}

/**
 * A story of the Home, already summed up by the server (community_feed in
 * supabase/schema.sql): how many chapters came out this week, how far this
 * reader got and the next chapter to read, without the table of contents.
 */
export type FeedItem = {
  id: string;
  title: string;
  synopsis: string;
  genre: string;
  cover_color: string;
  cover_path: string | null;
  /** The small cover, a data URL; empty in stories published before it existed. */
  cover_thumb: string | null;
  author_name: string;
  chapter_count: number;
  last_chapter_at: string;
  created_at: string;
  handle: string | null;
  fresh_count: number;
  latest_position: number | null;
  total_words: number;
  read_count: number;
  next_chapter_id: string | null;
  next_position: number | null;
  next_word_count: number | null;
  next_excerpt: string | null;
  last_chapter_id: string;
};

/** Where the next page starts: right after the last story of this one. */
export type FeedCursor = { at: string; id: string };

export const FEED_PAGE = 20;

/** The automatic collections of the Home (the same rules as community_feed). */
export type Collection = 'curtas' | 'novas';

/** What narrows the Home: a genre, a collection, or both. */
export type FeedFilter = { genre?: string; collection?: Collection };

/**
 * One page of the Home, newest chapter first. `progress` is how far this
 * device read each story (lib/reading.ts). `next` is null on the last page.
 */
export async function listFeed(
  filter: FeedFilter,
  progress: Record<string, number>,
  after?: FeedCursor,
): Promise<{ items: FeedItem[]; next: FeedCursor | null }> {
  const { data, error } = await supabase!.rpc('community_feed', {
    genre_filter: filter.genre || null,
    collection: filter.collection ?? null,
    before_at: after?.at ?? null,
    before_id: after?.id ?? null,
    progress,
    page_size: FEED_PAGE,
  });
  if (error) throw error;
  const items = data as FeedItem[];
  const last = items[items.length - 1];
  return { items, next: items.length === FEED_PAGE ? { at: last.last_chapter_at, id: last.id } : null };
}

/** The story of the day on the Home's banner, in turns; null when nothing is published. */
export async function getFeatured(progress: Record<string, number>): Promise<FeedItem | null> {
  const { data, error } = await supabase!.rpc('community_featured', { progress });
  if (error) throw error;
  return (data as FeedItem[])[0] ?? null;
}

/** A block of the mosaic that opens a collection or a genre, with how many stories it has. */
export type Shelf = { kind: 'colecao' | 'genero'; key: string; story_count: number };

export async function listShelves(): Promise<Shelf[]> {
  const { data, error } = await supabase!.rpc('community_shelves');
  if (error) throw error;
  return (data as Shelf[]).filter((s) => s.story_count > 0);
}

/* ---------- Who can do what ---------- */

/**
 * `publish`: may publish and update chapters (everyone, when the community is
 * open; only moderators, when it is closed). `moderate`: may take anyone's
 * story down. Only decides what to show: the server's rules decide the rest.
 */
export type Powers = { publish: boolean; moderate: boolean };

export async function loadPowers(): Promise<Powers> {
  const { data, error } = await supabase!.rpc('community_powers').single();
  if (error) throw error;
  return data as Powers;
}

/** A moderator takes someone else's story down. The images stop being public with it. */
export async function moderateStory(publicationId: string) {
  const { data, error } = await supabase!.from('publications').delete().eq('id', publicationId).select('id');
  if (error) throw error;
  if (data.length) return;
  // Nothing deleted: already gone is fine, still there means the server said no.
  if (await getPublication(publicationId)) throw new Error('Sem permissão para tirar do ar');
}

/* ---------- The author's side ---------- */

export type MyPublication = { id: string; details: StoryDetails; chapters: Map<string, PublishedChapterInfo> };

/** What of this story is published, or null when nothing is. */
export async function getMyPublication(userId: string, storyId: string): Promise<MyPublication | null> {
  const { data, error } = await supabase!.from('publications').select(`id, ${DETAIL_FIELDS}`).eq('user_id', userId).eq('story_id', storyId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const chapters = await supabase!.from('published_chapters').select(CHAPTER_INFO_FIELDS).eq('publication_id', data.id);
  if (chapters.error) throw chapters.error;
  const { id, ...details } = data;
  return { id, details, chapters: new Map((chapters.data as PublishedChapterInfo[]).map((c) => [c.chapter_id, c])) };
}

const coverPath = (userId: string, storyId: string) => `${userId}/publicada-${storyId}`;
const bannerPath = (userId: string, chapterId: string) => `${userId}/pubcap-${chapterId}`;

const DETAIL_FIELDS = 'title, synopsis, genre, cover_color, book_font, title_style';

const publishedColor = (color: string | null) => (color && /^#[0-9A-Fa-f]{6}$/.test(color) ? color : '#2F4A3F');

/** The story as its publication keeps it, images aside. */
function storyDetails(story: Story) {
  const look = sheetLook(story);
  return {
    title: story.title.trim().slice(0, 200) || 'Sem título',
    synopsis: story.synopsis.slice(0, 2000),
    genre: toGenre(story.genre) as string,
    cover_color: publishedColor(story.coverColor),
    book_font: look.font as string,
    title_style: look.title as string,
  };
}
type StoryDetails = ReturnType<typeof storyDetails>;

/** Whether readers still see an older title, synopsis, genre, color, font or title style. */
export function detailsChanged(pub: MyPublication, story: Story) {
  const now = storyDetails(story);
  return (Object.keys(now) as (keyof StoryDetails)[]).some((k) => now[k] !== pub.details[k]);
}

/** Whether readers still see an older version of the chapter, or miss its image. */
export const chapterChanged = (live: PublishedChapterInfo, chapter: Chapter) =>
  live.source_updated_at < chapter.updatedAt || !!live.banner_path !== !!chapter.bannerId;

/**
 * Creates the publication or brings its details and cover up to date.
 * A cover image Storage refuses is left out: the story shows its color.
 */
export async function savePublication(userId: string, authorName: string, story: Story): Promise<string> {
  // Whatever goes wrong with the cover here, the next sync puts right.
  coversDue = true;
  let image = NO_IMAGE;
  if (story.coverImage) {
    const { error, ...sent } = await uploadCover(userId, story.id, story.coverImage);
    if (error) console.warn('Capa publicada', error);
    image = sent;
  }
  const { data, error } = await supabase!
    .from('publications')
    .upsert(
      {
        story_id: story.id,
        ...storyDetails(story),
        ...image,
        author_name: authorName.slice(0, 60),
      },
      { onConflict: 'user_id,story_id' },
    )
    .select('id')
    .single();
  if (error) throw error;
  if (!image.cover_path) await supabase!.storage.from('covers').remove([coverPath(userId, story.id)]);
  return data.id;
}

type PublishedImage = { cover_path: string | null; cover_thumb: string };
const NO_IMAGE: PublishedImage = { cover_path: null, cover_thumb: '' };

/** Copies the cover to where readers can see it, and makes the small one. With an `error`, there is no image to show. */
async function uploadCover(userId: string, storyId: string, image: Blob): Promise<PublishedImage & { error?: unknown }> {
  const path = coverPath(userId, storyId);
  // Same address for every cover: the browser has to ask whether it changed.
  const { error } = await supabase!.storage
    .from('covers')
    .upload(path, image, { upsert: true, contentType: image.type || 'image/jpeg', cacheControl: '0' });
  if (error) return { ...NO_IMAGE, error };
  covers.delete(path);
  // Without it the Home downloads the whole cover: no reason not to publish.
  return { cover_path: path, cover_thumb: await coverThumb(image, await blobHash(image)).catch(() => '') };
}

/* ---------- Covers that changed after publishing ---------- */

/*
 * The cover readers see follows the story without the author asking. After
 * each sync that brought or sent a new cover, and once per page load,
 * refreshCovers compares what is published with the account's own copy of the
 * story (`records`). Nothing about it is kept on the device: a try that
 * failed (offline, or the page closed halfway) is simply still different the
 * next time, on whatever device syncs first.
 */

let coversDue = true;
/** The cover of each story as last seen going up or coming down, so other edits do not ask for a check. */
const seenCovers = new Map<string, string>();

/** The sync sent or received this story (`data` as the server keeps it). */
export function noteCover(storyId: string, data: Record<string, unknown> | null) {
  if (!data) return;
  const cover = JSON.stringify([data.coverHash, data.coverColor, data.coverOnlyHere]);
  if (seenCovers.get(storyId) === cover) return;
  seenCovers.set(storyId, cover);
  coversDue = true;
}

/** Another account came in: its covers were not checked yet. */
export const recheckCovers = () => void (coversDue = true);

type SyncedCover = { id: string; path: string | null; hash: string | null; color: string | null; only_here: string | null; trashed: string | null };
export type CoverUpdate = Pick<Publication, 'id' | 'cover_color' | 'cover_path' | 'cover_thumb'>;

/**
 * Brings the published covers in line with the stories. Only the cover's
 * columns change, so the story keeps its date and its place on the Home, and
 * nothing else the author has yet to update goes along.
 *
 * `waiting`: stories with changes the server does not have yet; they are
 * noted again when they go up. `onlyHere`: stories whose cover Storage
 * refused, which only this device has.
 */
export async function refreshCovers(userId: string, waiting: Set<string>, onlyHere: string[]) {
  if (!coversDue) return;
  coversDue = false;
  try {
    const { data: pubs, error } = await supabase!
      .from('publications')
      .select('id, story_id, cover_color, cover_path, cover_thumb')
      .eq('user_id', userId);
    if (error) throw error;
    const mine = (pubs as (CoverUpdate & { story_id: string })[]).filter((p) => !waiting.has(p.story_id));
    if (!mine.length) return;
    const { data: stories, error: failed } = await supabase!
      .from('records')
      .select('id, path:data->>coverPath, hash:data->>coverHash, color:data->>coverColor, only_here:data->>coverOnlyHere, trashed:data->>deletedAt')
      .eq('user_id', userId)
      .eq('kind', 'stories')
      .eq('deleted', false)
      .in('id', mine.map((p) => p.story_id));
    if (failed) throw failed;
    for (const pub of mine) {
      const story = (stories as SyncedCover[]).find((s) => s.id === pub.story_id);
      if (!story || story.trashed) continue;
      try {
        await refreshCover(userId, pub, story, onlyHere.includes(story.id));
      } catch (err) {
        console.warn('Atualizar a capa publicada', err);
        coversDue = true;
      }
    }
  } catch (err) {
    console.warn('Conferir as capas publicadas', err);
    coversDue = true;
  }
}

async function refreshCover(userId: string, pub: CoverUpdate, story: SyncedCover, onlyHere: boolean) {
  // The new cover is on another device, which will publish it.
  if (story.only_here && !onlyHere) return;
  const color = publishedColor(story.color);
  const local = (await db.stories.get(story.id))?.coverImage;
  const hash = story.only_here ? local && (await blobHash(local)) : story.path ? story.hash : undefined;

  let image: PublishedImage = NO_IMAGE;
  if (hash && pub.cover_path && thumbHash(pub.cover_thumb) === hash) image = pub;
  else if (hash) {
    const blob = await coverWithHash(userId, story.id, hash, local);
    if (!blob) return console.warn('Capa nova ainda não está neste aparelho', story.id);
    const { error, ...sent } = await uploadCover(userId, story.id, blob);
    // Refused for good (the account's limit): the color shows, as when publishing.
    if (error && !refused(error)) throw error;
    image = sent;
  }
  if (color === pub.cover_color && image.cover_path === pub.cover_path && image.cover_thumb === pub.cover_thumb) return;

  const changes = { cover_color: color, cover_path: image.cover_path, cover_thumb: image.cover_thumb };
  // An update, never an upsert: a story taken down meanwhile stays down.
  const { data, error } = await supabase!.from('publications').update(changes).eq('id', pub.id).select('id');
  if (error) throw error;
  if (!data.length || !image.cover_path) await supabase!.storage.from('covers').remove([coverPath(userId, story.id)]);
  if (data.length) window.dispatchEvent(new CustomEvent<CoverUpdate>(COVER_EVENT, { detail: { id: pub.id, ...changes } }));
}

/** The image itself: the one on this device, or the account's copy. Never another one than `hash`. */
async function coverWithHash(userId: string, storyId: string, hash: string, local: Blob | undefined): Promise<Blob | undefined> {
  if (local && (await blobHash(local)) === hash) return local;
  const { data, error } = await supabase!.storage.from('covers').download(`${userId}/${storyId}`, { cacheNonce: hash });
  if (error && !refused(error)) throw error;
  return data && (await blobHash(data)) === hash ? data : undefined;
}

const COVER_EVENT = 'lirismo:capa-publicada';

/** Tells an open page that one of the author's published covers changed. */
export function useCoverUpdates(onUpdate: (update: CoverUpdate) => void) {
  const latest = useRef(onUpdate);
  latest.current = onUpdate;
  useEffect(() => {
    const listen = (e: Event) => latest.current((e as CustomEvent<CoverUpdate>).detail);
    window.addEventListener(COVER_EVENT, listen);
    return () => window.removeEventListener(COVER_EVENT, listen);
  }, []);
}

/**
 * Copies the chapter's image to where readers can see it. Null when there is
 * none, or when it could not be copied: the chapter goes out without it.
 */
async function publishBanner(userId: string, chapter: Chapter): Promise<string | null> {
  if (!chapter.bannerId) return null;
  const files = supabase!.storage.from('covers');
  // Chosen on another device and not here yet: the synced one, in Storage.
  const image = chapter.bannerImage ?? (await files.download(`${userId}/cap-${chapter.id}`)).data;
  if (!image) return null;
  const path = bannerPath(userId, chapter.id);
  // Same address for every image: the browser has to ask whether it changed.
  const { error } = await files.upload(path, image, { upsert: true, contentType: image.type || 'image/jpeg', cacheControl: '0' });
  if (error) {
    console.warn('Imagem do capítulo publicada', error);
    return null;
  }
  covers.delete(path);
  return path;
}

/**
 * Publishes (or updates) the given chapters, and brings the positions of the
 * ones already published in line with the current order. Returns the chapters
 * whose image could not go along.
 */
export async function publishChapters(userId: string, authorName: string, story: Story, all: Chapter[], chapters: Chapter[]) {
  const id = await savePublication(userId, authorName, story);
  const banners = new Map<string, string | null>();
  for (const c of chapters) banners.set(c.id, await publishBanner(userId, c));
  const { error } = await supabase!.from('published_chapters').upsert(
    chapters.map((c) => ({
      publication_id: id,
      chapter_id: c.id,
      position: c.order,
      title: c.title.trim().slice(0, 200),
      content: publishableDoc(c.content),
      word_count: c.wordCount,
      excerpt: excerpt(c.content),
      source_updated_at: c.updatedAt,
      banner_path: banners.get(c.id),
    })),
    { onConflict: 'publication_id,chapter_id' },
  );
  if (error) throw error;
  const bare = chapters.filter((c) => !banners.get(c.id));
  if (bare.length) await supabase!.storage.from('covers').remove(bare.map((c) => bannerPath(userId, c.id)));
  await fixPositions(id, all);
  return bare.filter((c) => c.bannerId);
}

async function fixPositions(publicationId: string, all: Chapter[]) {
  const { data, error } = await supabase!.from('published_chapters').select('chapter_id, position').eq('publication_id', publicationId);
  if (error) throw error;
  for (const row of data) {
    const local = all.find((c) => c.id === row.chapter_id);
    if (local && local.order !== row.position) {
      const { error: moved } = await supabase!
        .from('published_chapters')
        .update({ position: local.order })
        .eq('publication_id', publicationId)
        .eq('chapter_id', row.chapter_id);
      if (moved) throw moved;
    }
  }
}

/** Takes one chapter down; the last one takes the whole story down with it. */
export async function unpublishChapter(userId: string, publication: MyPublication, chapterId: string) {
  if (publication.chapters.size <= 1 && publication.chapters.has(chapterId)) return unpublishStory(userId, publication);
  const { error } = await supabase!.from('published_chapters').delete().eq('publication_id', publication.id).eq('chapter_id', chapterId);
  if (error) throw error;
  if (publication.chapters.get(chapterId)?.banner_path) await supabase!.storage.from('covers').remove([bannerPath(userId, chapterId)]);
}

/**
 * A story going to the trash leaves the community right away, images and all.
 * The server does the same once the change syncs (supabase/schema.sql), so a
 * failure here, offline for one, only delays it.
 */
export async function unpublishTrashed(userId: string, storyId: string) {
  const { error } = await supabase!.from('publications').delete().eq('user_id', userId).eq('story_id', storyId);
  if (error) throw error;
  // Every chapter: the sync may have taken the publication down first, with the list of images.
  const chapters = await db.chapters.where('storyId').equals(storyId).primaryKeys();
  await supabase!.storage.from('covers').remove([coverPath(userId, storyId), ...chapters.map((id) => bannerPath(userId, id))]);
}

export async function unpublishStory(userId: string, publication: MyPublication) {
  const { data, error } = await supabase!.from('publications').delete().eq('id', publication.id).select('story_id');
  if (error) throw error;
  const storyId = data?.[0]?.story_id as string | undefined;
  const banners = [...publication.chapters.values()].flatMap((c) => c.banner_path ?? []);
  if (storyId) await supabase!.storage.from('covers').remove([coverPath(userId, storyId), ...banners]);
}

/* ---------- Text ---------- */

const EXCERPT_MAX = 280;

/** The first lines of a chapter, cut at a word, for the Home. */
export function excerpt(doc: JSONContent) {
  const text = plainText(publishableDoc(doc)).replace(/\s+/g, ' ').trim();
  if (text.length <= EXCERPT_MAX) return text;
  const cut = text.slice(0, EXCERPT_MAX - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 200 ? cut.lastIndexOf(' ') : cut.length).replace(/[\s,;:.—-]+$/, '')}…`;
}

const ALIGN = new Set(['left', 'center', 'right', 'justify']);
const BLOCKS = new Set(['paragraph', 'heading', 'blockquote', 'bulletList', 'orderedList', 'listItem', 'horizontalRule', 'pageBreak', 'hardBreak', 'text']);
const MARKS = new Set(['bold', 'italic', 'strike', 'underline']);
// The editor never nests this deep (31 lists inside lists); a deeper doc is
// cut here so reading it cannot overflow the stack.
const MAX_DEPTH = 64;

const isObject = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Only what the reader knows how to show: the editor's nodes and marks, the
 * alignment, the heading level. Runs before sending and again when reading,
 * since the server takes any JSON the author's account sends: so nothing
 * here may assume a shape (null, a string, `content` that is not a list).
 */
export function publishableDoc(input: JSONContent, depth = 0): JSONContent {
  const node: JSONContent = isObject(input) ? input : {};
  const kids = Array.isArray(node.content) && depth < MAX_DEPTH ? node.content : [];
  const content = kids
    .filter((n) => isObject(n) && BLOCKS.has(n.type as string))
    .map((n) => publishableDoc(n, depth + 1));
  const out: JSONContent = { type: node.type === 'doc' ? 'doc' : node.type };
  if (node.type === 'text') {
    out.text = typeof node.text === 'string' ? node.text : '';
    const marks = (Array.isArray(node.marks) ? node.marks : [])
      .filter((m) => isObject(m) && MARKS.has(m.type))
      .map((m) => ({ type: m.type }));
    if (marks.length) out.marks = marks;
    return out;
  }
  const attrs: Record<string, unknown> = {};
  if (ALIGN.has(node.attrs?.textAlign)) attrs.textAlign = node.attrs!.textAlign;
  if (node.type === 'heading') attrs.level = node.attrs?.level === 3 ? 3 : 2;
  if (Object.keys(attrs).length) out.attrs = attrs;
  if (content.length) out.content = content;
  return out;
}

/* ---------- Images ---------- */

const covers = new Map<string, Promise<Blob | undefined>>();

/**
 * The cover of a published story, or the image of a chapter, downloaded once
 * per visit. A new cover keeps the address of the old one: `version` (its
 * hash) tells them apart, here and in the browser's cache. Supabase's CDN may
 * still hand back the old one for a while: then there is no image, and the
 * page stays with the small cover, which comes from the database.
 */
export function usePublishedCover(path: string | null, version?: string): Blob | undefined {
  const [blob, setBlob] = useState<Blob>();
  useEffect(() => {
    if (!path) return setBlob(undefined);
    let alive = true;
    const key = version ? `${path}?${version}` : path;
    if (!covers.has(key)) {
      covers.set(
        key,
        supabase!.storage
          .from('covers')
          .download(path, version ? { cacheNonce: version } : undefined)
          .then(async ({ data }) => {
            if (!data || !version || (await blobHash(data)) === version) return data ?? undefined;
            covers.delete(key); // Asked again on the next visit.
          })
          .catch(() => undefined),
      );
    }
    covers.get(key)!.then((b) => alive && setBlob(b));
    return () => {
      alive = false;
    };
  }, [path, version]);
  return blob;
}

/**
 * The cover the Home shows: the small one that came with the story, or, for
 * a story published before it existed, the whole one from Storage.
 */
export function useFeedCover(item: Pick<FeedItem, 'cover_path' | 'cover_thumb'>): string | undefined {
  const thumb = (item.cover_path && item.cover_thumb) || undefined;
  const whole = useCoverUrl(usePublishedCover(thumb ? null : item.cover_path));
  return thumb ?? whole;
}
