import { useEffect } from 'react';

/*
 * The opening screen: the quill writing from the logo's L, drawn by
 * index.html itself so it shows while the app still downloads. It leaves
 * once the first page has something to show, and never comes back until the
 * site is opened again.
 */

/** After this long, the page shows anyway: it has its own words for what is late or failed. */
const LONGEST = 8000;

let started = false;
/** How many parts of the page are still waiting for what they show. */
let waiting = 0;

function lift() {
  const screen = document.getElementById('abertura');
  if (!screen || screen.classList.contains('is-leaving')) return;
  screen.classList.add('is-leaving');
  // As long as the fade in index.html. Not `transitionend`: a hidden tab may never fire it.
  setTimeout(() => screen.remove(), 350);
}

/** One step later: a page that just loaded may bring in another part that waits too. */
const check = () => setTimeout(() => started && !waiting && lift());

/** Keeps the opening screen up while `loading`. */
export function useOpening(loading: boolean) {
  useEffect(() => {
    if (!loading) return;
    waiting++;
    return () => {
      waiting--;
      check();
    };
  }, [loading]);
}

/** The first page is mounted: from here on, the screen leaves when nothing waits. */
export function startOpening() {
  started = true;
  try {
    // The app loaded: index.html may try again as many times the next time it does not.
    sessionStorage.removeItem('lirismo:reabrir');
  } catch {
    // Storage blocked: nothing was counted either.
  }
  check();
  setTimeout(lift, LONGEST);
}
