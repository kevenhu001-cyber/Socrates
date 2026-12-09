import { reactRouter } from '@react-router/dev/vite';
import { copyFileSync, cpSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const apiPort = process.env.API_PORT || '3037';

/* The production vhost and external bookmarks expect brand assets at the
   origin root (/favicon.png, /logo.png, /provider-marks/*), which is where
   the legacy build put them. Copy the canonical files from frontend/public
   (the logo owner) into build/client at bundle time so the two trees can
   never drift into separate copies. */
function brandAssets(): Plugin {
  return {
    name: 'socrates-brand-assets',
    closeBundle() {
      const sourceRoot = resolve(import.meta.dirname, '../frontend/public');
      const destRoot = resolve(import.meta.dirname, 'build/client');
      for (const file of ['favicon.png', 'logo.png', 'logo-256.png', 'logo-tray.png']) {
        const source = resolve(sourceRoot, file);
        if (existsSync(source)) copyFileSync(source, resolve(destRoot, file));
      }
      const marksSource = resolve(sourceRoot, 'provider-marks');
      if (existsSync(marksSource)) {
        mkdirSync(resolve(destRoot, 'provider-marks'), { recursive: true });
        cpSync(marksSource, resolve(destRoot, 'provider-marks'), { recursive: true });
      }
    },
  };
}

export default defineConfig({
  plugins: [reactRouter(), brandAssets()],
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: { '@socrates/core': resolve(import.meta.dirname, '../packages/core/src') },
  },
  server: {
    host: '127.0.0.1',
    port: 5180,
    strictPort: true,
    fs: { allow: [resolve(import.meta.dirname, '..')] },
    proxy: { '/api': `http://127.0.0.1:${apiPort}` },
  },
  preview: {
    host: '127.0.0.1',
    port: 5181,
    strictPort: true,
    proxy: { '/api': `http://127.0.0.1:${apiPort}` },
  },
  build: {
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        /* rehype-katex (chat/exam markdown) and the viz math pass both import
           KaTeX; without an explicit home the route split duplicated the
           ~260 kB parser into one chunk per route graph. */
        manualChunks(id) {
          return id.includes('node_modules/katex/') ? 'katex' : undefined;
        },
      },
    },
  },
});
