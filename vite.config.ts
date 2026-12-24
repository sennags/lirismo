// The project has no @types/node: only this file runs outside the browser.
// @ts-expect-error
import { createHash } from 'node:crypto';
// @ts-expect-error
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Puts the app's stylesheet at the end of index.html: in the <head>, the
 * browser would wait for it before painting the opening screen. The app's
 * script still waits for the stylesheet. It also stops the build when the CSP
 * would block the script written in the page.
 */
const openingFirst: Plugin = {
  name: 'opening-first',
  transformIndexHtml: {
    order: 'post',
    handler(html, { bundle }) {
      if (!html.includes('id="abertura"')) return html;
      if (bundle) {
        const headers = readFileSync('public/_headers', 'utf8');
        for (const [, code] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
          // The browser reads every line break as \n before checking.
          const hash = `'sha256-${createHash('sha256').update(code.replace(/\r\n?/g, '\n')).digest('base64')}'`;
          if (!headers.includes(hash)) throw new Error(`O script do index.html mudou. No script-src de public/_headers, use ${hash}`);
        }
      }
      const links = html.match(/<link rel="stylesheet"[^>]*>/g) ?? [];
      const rest = links.reduce((page, link) => page.replace(link, ''), html);
      return rest.replace('</body>', () => `${links.join('')}</body>`);
    },
  },
};

export default defineConfig({
  plugins: [react(), openingFirst],
  base: './',
  // The export libraries are large but only load when exporting.
  build: {
    chunkSizeWarningLimit: 1000,
    // The privacy policy and terms are plain pages next to the app.
    rollupOptions: { input: ['index.html', 'privacidade.html', 'termos.html'] },
  },
});
