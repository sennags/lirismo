import Dexie, { type Table } from 'dexie';
import { db, isInTrash, type Chapter, type ChapterVersion, type Entry, type Scene, type Story, type Thread } from '../db';
import { markFromSync, SYNCED_TABLES } from './middleware';

/*
 * The stories that were on this device when someone signed in. They wait here,
 * out of the account and of its library, until the author brings them in
 * (Configurações → Conta) or leaves the account, when they go back to the
 * device's library. Another database, so nothing here is ever synced.
 */

const stashDb = new Dexie('lirismo-guardadas') as Dexie & { stories: Table<Story, string> };
stashDb.version(1).stores({
  stories: 'id',
  chapters: 'id, storyId',
  versions: 'id, chapterId',
  entries: 'id, storyId',
  scenes: 'id, storyId',
  threads: 'id, storyId',
});

/** A story with everything that belongs to it. */
export type Bundle = { stories: Story[]; chapters: Chapter[]; versions: ChapterVersion[]; entries: Entry[]; scenes: Scene[]; threads: Thread[] };

export const tablesOf = (from: Dexie) => SYNCED_TABLES.map((t) => from.table(t));

export async function readStory(from: Dexie, id: string): Promise<Bundle> {
  const own = (table: string) => from.table(table).where('storyId').equals(id).toArray();
  const chapters: Chapter[] = await own('chapters');
  return {
    stories: await from.table('stories').where('id').equals(id).toArray(),
    chapters,
    versions: await from.table('versions').where('chapterId').anyOf(chapters.map((c) => c.id)).toArray(),
    entries: await own('entries'),
    scenes: await own('scenes'),
    threads: await own('threads'),
  };
}

async function dropFromStash(id: string) {
  await stashDb.transaction('rw', tablesOf(stashDb), async () => {
    const old = await readStory(stashDb, id);
    for (const t of SYNCED_TABLES) await stashDb.table(t).bulkDelete(old[t].map((r) => r.id));
  });
}

/** The stories waiting here, except those that were in the trash. */
export const stashedStories = async () => (await stashDb.stories.toArray()).filter((s) => !isInTrash(s));

/**
 * Moves every story on this device to the stash. Copied first and erased
 * after: interrupted halfway, it only runs again.
 */
export async function setAside() {
  for (const id of (await db.stories.toCollection().primaryKeys()) as string[]) {
    const story = await readStory(db, id);
    await dropFromStash(id);
    await stashDb.transaction('rw', tablesOf(stashDb), async () => {
      for (const t of SYNCED_TABLES) await stashDb.table(t).bulkPut(story[t]);
    });
  }
  await db.transaction('rw', tablesOf(db), async (tx) => {
    markFromSync(tx.idbtrans);
    await Promise.all(tablesOf(db).map((t) => t.clear()));
  });
}

/** JSON with sorted keys: the server (jsonb) does not keep the key order. */
export function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((value as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export function withoutCover(record: Record<string, unknown>) {
  const { coverImage: _i, coverPath: _p, coverHash: _h, coverOnlyHere: _o, bannerImage: _b, ...rest } = record;
  return rest;
}

/** What the author wrote, without what only opening a chapter changes. */
export const written = (record: Record<string, unknown>) => {
  const { updatedAt: _u, lastChapterId: _l, pageCount: _p, ...rest } = withoutCover(record);
  return stable(rest);
};

/** Every record of the story is already in the library, just as it is here (images included). */
async function alreadyThere(story: Bundle) {
  for (const t of SYNCED_TABLES) {
    const there = await db.table(t).bulkGet(story[t].map((r) => r.id));
    for (const [i, record] of (story[t] as unknown as Record<string, unknown>[]).entries()) {
      const same = there[i];
      if (!same || written(same) !== written(record)) return false;
      if ((record.coverImage && !same.coverImage) || (record.bannerImage && !same.bannerImage)) return false;
    }
  }
  return true;
}

/** After a sync: whoever came back to their own account finds the stories there, and the copy here can go. */
export async function dropKnownStories() {
  for (const id of await stashDb.stories.toCollection().primaryKeys()) {
    if (await alreadyThere(await readStory(stashDb, id))) await dropFromStash(id);
  }
}

/** Some record of the story has the id of one in the library, so writing it would erase that one. */
export async function taken(story: Bundle) {
  for (const t of SYNCED_TABLES) {
    if (await db.table(t).where('id').anyOf(story[t].map((r) => r.id)).count()) return true;
  }
  return false;
}

/** The same story under new ids, with the links between its records kept and `note` after the title. */
export function copyOf(story: Bundle, note: string): Bundle {
  const ids = new Map<string, string>();
  for (const t of SYNCED_TABLES) for (const r of story[t]) ids.set(r.id, crypto.randomUUID());
  const swap = (value: unknown): unknown => {
    if (typeof value === 'string') return ids.get(value) ?? value;
    if (Array.isArray(value)) return value.map(swap);
    if (value && typeof value === 'object' && !(value instanceof Blob)) {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, swap(v)]));
    }
    return value;
  };
  const copy = swap(story) as Bundle;
  copy.stories = copy.stories.map((s) => ({ ...s, title: `${s.title} (${note})` }));
  return copy;
}

/**
 * Puts the stories back in the library. One that is there in another version
 * comes as a copy, so neither text is lost. With an account, the writes go up
 * like any other: call it only once the library has what the account has.
 */
export async function takeFromStash() {
  for (const id of await stashDb.stories.toCollection().primaryKeys()) {
    const story = await readStory(stashDb, id);
    if (!(await alreadyThere(story))) {
      const bundle = (await taken(story)) ? copyOf(story, 'cópia do aparelho') : story;
      await db.transaction('rw', tablesOf(db), async () => {
        for (const t of SYNCED_TABLES) await db.table(t).bulkPut(bundle[t]);
      });
    }
    await dropFromStash(id);
  }
}
