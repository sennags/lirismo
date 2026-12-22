import { useSyncExternalStore } from 'react';

/*
 * How far this device read each published story: the position of the last
 * chapter opened, in localStorage (lirismo:leitura). It never goes to the
 * server, works without an account and stays after signing out.
 */

const KEY = 'lirismo:leitura';
type Progress = Record<string, number>;

let cache: Progress | undefined;
const subscribers = new Set<() => void>();

function read(): Progress {
  if (cache) return cache;
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    cache = parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    cache = {};
  }
  return cache!;
}

/** Notes that this chapter was opened; going back to an earlier one keeps the furthest. */
export function markRead(publicationId: string, position: number) {
  const all = read();
  if ((all[publicationId] ?? 0) >= position) return;
  cache = { ...all, [publicationId]: position };
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    // Storage blocked: the progress lasts while the tab is open.
  }
  subscribers.forEach((fn) => fn());
}

export function useReadingProgress(): Progress {
  return useSyncExternalStore(
    (fn) => {
      subscribers.add(fn);
      return () => subscribers.delete(fn);
    },
    read,
  );
}

/** Words a reader goes through in a minute, for "8 min". */
const WORDS_PER_MINUTE = 230;
export const minutesOf = (words: number | null) => (words ? Math.max(1, Math.round(words / WORDS_PER_MINUTE)) : 0);

/** "56 min", "2 h", "1 h 56 min", with spaces that don't break the line. */
export function duration(minutes: number) {
  const h = Math.floor(minutes / 60);
  const min = minutes % 60;
  return [h > 0 && `${h}\u00a0h`, (min > 0 || !h) && `${min}\u00a0min`].filter(Boolean).join('\u00a0');
}
