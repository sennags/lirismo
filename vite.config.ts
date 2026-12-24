import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Puts the app's stylesheet at the end of index.html: in the <head>, the
 * browser would wait for it before painting the opening screen. The app's
 * script still waits for the stylesheet.
 */
const openingFirst: Plugin = {
  name: 'opening-first',
  transformIndexHtml: {
    order: 'post',
    handler(html) {
      if (!html.includes('id="abertura"')) return html;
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
