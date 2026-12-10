import { defineConfig } from 'vitest/config';

/** GitHub Pages serves the site at https://<user>.github.io/<repo>/, so the production build lives under it. */
const PAGES_BASE = '/taxi-driver-prototype/';

export default defineConfig(({ command, isPreview }) => ({
  // Dev (and dev:phone) stays at the root; `vite build` and `vite preview` use the Pages path. Asset URLs in
  // code go through import.meta.env.BASE_URL, so both work.
  base: command === 'build' || isPreview ? PAGES_BASE : '/',
  build: {
    // three.js alone is ~550 kB raw. The real budget is ≤ 300 kB gzipped (DESIGN §12), which the
    // build report shows; warn only well past today's size.
    chunkSizeWarningLimit: 800,
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
}));
