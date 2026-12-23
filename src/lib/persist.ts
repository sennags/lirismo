import { db } from '../db';

const ASKED = 'lirismo:armazenamento';
const AGAIN = 30 * 24 * 60 * 60 * 1000;

/**
 * Asks the browser not to throw the stories away on its own when space runs
 * low. Only once there is a story to keep, and once a month at most: Firefox
 * asks the author, and the others decide by themselves and may change their mind.
 */
export async function keepStorage() {
  try {
    if (!navigator.storage?.persist || (await navigator.storage.persisted())) return;
    if (Date.now() - Number(localStorage.getItem(ASKED) ?? 0) < AGAIN) return;
    if (!(await db.stories.count())) return;
    localStorage.setItem(ASKED, String(Date.now()));
    await navigator.storage.persist();
  } catch {
    // Storage blocked, or a browser without it: nothing else to do.
  }
}
