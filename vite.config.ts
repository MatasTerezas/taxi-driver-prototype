import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative base so the same build works on GitHub Pages under /<repo>/ and locally.
  base: './',
  build: {
    // three.js alone is ~550 kB raw. The real budget is ≤ 300 kB gzipped (DESIGN §12), which the
    // build report shows; warn only well past today's size.
    chunkSizeWarningLimit: 800,
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
