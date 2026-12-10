import tailwindcss from '@tailwindcss/vite';
import { reactRouter } from '@react-router/dev/vite';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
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

// PDF character maps, fonts, color profiles and decoders stay on this
// origin. Copy them without pulling them into the app's entry chunks.
function pdfRuntimeAssets(): Plugin {
  const directories = ['cmaps', 'standard_fonts', 'wasm', 'iccs'];
  const source = resolve(import.meta.dirname, 'node_modules/pdfjs-dist');
  const destination = resolve(import.meta.dirname, 'build/client/assets/pdfjs');
  return {
    name: 'socrates-pdf-runtime-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = /^\/assets\/pdfjs\/(cmaps|standard_fonts|wasm|iccs)\/([\w.-]+\.\w+)$/.exec(req.url?.split('?')[0] ?? '');
        if (!file) return next();
        try {
          const body = readFileSync(resolve(source, file[1], file[2]));
          res.setHeader('Content-Type', file[2].endsWith('.wasm') ? 'application/wasm'
            : file[2].endsWith('.js') || file[2].endsWith('.mjs') ? 'text/javascript' : 'application/octet-stream');
          res.end(body);
        } catch {
          res.statusCode = 404;
          res.end();
        }
      });
    },
    closeBundle() {
      for (const dir of directories) {
        cpSync(resolve(source, dir), resolve(destination, dir), { recursive: true });
      }
    },
  };
}

export default defineConfig({
  plugins: [tailwindcss(), reactRouter(), brandAssets(), pdfRuntimeAssets()],
  ssr: { noExternal: ['@openai/apps-sdk-ui'] },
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
