import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

/**
 * The account client, or null when the variables are missing: then the app
 * runs as before, with everything only in this browser.
 */
export const supabase = url && key
  ? createClient(url, key, {
      // Links from e-mails come back as ?code=..., which leaves the #/ routes alone.
      auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true },
    })
  : null;

/**
 * A second client for the "forgot my password" link. Its session lives only in
 * memory, so the link signs nobody in: the app's own client gets the session
 * once the new password is saved.
 */
export const recoveryClient = () =>
  createClient(url!, key!, {
    auth: { storageKey: 'lirismo-recovery', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

/**
 * VITE_GOOGLE_LOGIN=true once the Google provider is set up in Supabase
 * (Authentication → Providers): in .env.local to test, then on Cloudflare Pages.
 */
export const GOOGLE_LOGIN = !!supabase && import.meta.env.VITE_GOOGLE_LOGIN === 'true';

/**
 * VITE_EMAIL_LOGIN=true brings back e-mail and password. Off while Supabase's
 * default sender only reaches the project team (confirmation links would not arrive).
 */
export const EMAIL_LOGIN = !!supabase && import.meta.env.VITE_EMAIL_LOGIN === 'true';

/**
 * VITE_TURNSTILE_SITE_KEY (public) turns on the CAPTCHA for e-mail and
 * password. Publish with it first, then enable CAPTCHA in Supabase
 * (Authentication → Attack Protection, with the secret key): the other
 * order locks everyone out of e-mail sign-in until the next deploy.
 */
export const TURNSTILE_SITE_KEY = (EMAIL_LOGIN && (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined)) || undefined;

/** Storage turned the file down for good (a rule or its size), not a network or session hiccup. */
export function refused(err: unknown) {
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === 'number' && status >= 400 && status < 500 && ![401, 408, 429].includes(status);
}

/** Where links from e-mails and Google send the author back to. */
export const appUrl = () => window.location.origin + window.location.pathname;
