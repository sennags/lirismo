import { dataUrl } from './image';

/*
 * Text locked with a password, all in the browser: PBKDF2 turns the password
 * into a key (slowly, so guessing one after another is slow too), and AES-GCM
 * encrypts and seals, so a file changed by hand does not open at all. Nobody
 * can open one without its password, us included.
 */

export type Locked = { salt: string; iv: string; data: string };

/** OWASP's figure for PBKDF2 with SHA-256. Part of the file's format: changing it means a new FORMAT. */
const ROUNDS = 600_000;

const toBase64 = async (bytes: BufferSource) => (await dataUrl(new Blob([bytes]))).split(',')[1];
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function keyFrom(password: string, salt: BufferSource) {
  // The same accented letter can be typed as one character or two, depending on the device.
  const typed = new TextEncoder().encode(password.normalize('NFKC'));
  const base = await crypto.subtle.importKey('raw', typed, 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function lock(content: Blob, password: string): Promise<Locked> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(password, salt), await content.arrayBuffer());
  return { salt: await toBase64(salt), iv: await toBase64(iv), data: await toBase64(data) };
}

/** The text back; null with the wrong password, or when the file was changed. */
export async function unlock({ salt, iv, data }: Locked, password: string): Promise<string | null> {
  const key = await keyFrom(password, fromBase64(salt));
  try {
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(iv) }, key, fromBase64(data)));
  } catch {
    return null;
  }
}
