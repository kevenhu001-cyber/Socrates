import tailwindcss from '@tailwindcss/vite';
import { reactRouter } from '@react-router/dev/vite';
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postcss from 'postcss';
import { defineConfig, type Plugin } from 'vite';
import { createLocalApiStubPlugin } from './dev-stub/localApiStub.mjs';

const apiPort = process.env.API_PORT || '3037';

/* Dev-only: when server/ is not listening on API_PORT, the stub answers
   /api/v2/* with canned auth/session/chat responses (mirrors the legacy
   frontend/dev-stub). Set LOCAL_AUTH_BYPASS=0 to always proxy instead. */
const LOCAL_AUTH_BYPASS = process.env.LOCAL_AUTH_BYPASS !== '0';
const localApiStub = () =>
  createLocalApiStubPlugin({
    localAuthBypass: LOCAL_AUTH_BYPASS,
    forceAuthBypass: process.env.FORCE_LOCAL_AUTH_BYPASS === '1',
  });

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
      mkdirSync(destRoot, { recursive: true });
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

/* maplibre ships one stylesheet for every control it supports. This app only
   instantiates zoom controls, so drop the icon-heavy rules for controls that
   can never appear instead of shipping their embedded SVG sprites. */
function trimMaplibreCss(): Plugin {
  const unusedControls = [
    'maplibregl-ctrl-compass',
    'maplibregl-ctrl-geolocate',
    'maplibregl-ctrl-fullscreen',
    'maplibregl-ctrl-scale',
    'maplibregl-ctrl-terrain',
    'maplibregl-ctrl-globe',
  ];
  return {
    name: 'socrates-trim-maplibre-css',
    transform(code, id) {
      if (!id.endsWith('node_modules/maplibre-gl/dist/maplibre-gl.css')) return null;
      const root = postcss.parse(code);
      root.walkRules((rule) => {
        const kept = rule.selectors.filter((selector) =>
          !unusedControls.some((control) => selector.includes(control)),
        );
        if (kept.length === 0) rule.remove();
        else if (kept.length !== rule.selectors.length) rule.selectors = kept;
      });
      return { code: root.toString(), map: null };
    },
  };
}

/* The apps-sdk-ui stylesheet declares its KaTeX faces against
   cdn.openai.com. That makes production math typesetting depend on a
   third-party CDN (unreachable in some networks) and, worse, the SPA's
   font-src 'self' CSP blocks every fetch — the console fills with
   violations and the glyphs fall back to system serif. The katex package
   ships the identical woff2 files, so rewrite the URLs onto this origin
   and copy the fonts next to the other runtime assets. */
function katexCdnFonts(): Plugin {
  const cdnPrefix = 'https://cdn.openai.com/common/fonts/katex/';
  const localPrefix = '/assets/katex-fonts/';
  const source = resolve(import.meta.dirname, 'node_modules/katex/dist/fonts');
  const destination = resolve(import.meta.dirname, 'build/client/assets/katex-fonts');
  return {
    name: 'socrates-katex-cdn-fonts',
    /* The SDK stylesheet reaches the bundle through nested css @imports, and
       vite inlines those before/instead of handing the file to the module
       graph — so match any css module whose content carries the CDN prefix,
       regardless of which import layer is holding it at this point. */
    transform(code, id) {
      if (!id.includes('.css') || !code.includes(cdnPrefix)) return null;
      return { code: code.split(cdnPrefix).join(localPrefix), map: null };
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = /^\/assets\/katex-fonts\/([\w.-]+\.woff2)$/.exec(req.url?.split('?')[0] ?? '');
        if (!file) return next();
        try {
          res.setHeader('Content-Type', 'font/woff2');
          res.end(readFileSync(resolve(source, file[1])));
        } catch {
          res.statusCode = 404;
          res.end();
        }
      });
    },
    closeBundle() {
      mkdirSync(destination, { recursive: true });
      for (const file of readdirSync(source)) {
        if (file.endsWith('.woff2')) copyFileSync(resolve(source, file), resolve(destination, file));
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
  /* The worker is served at a fixed versioned path instead of the bundler's
     hashed `.mjs` asset: Ubuntu's nginx mime.types has no `.mjs` mapping, so
     the production edge served it as application/octet-stream — and module
     workers (plus the fake-worker's dynamic import fallback) are rejected by
     strict MIME checking, killing every PDF render. A `.js` name gets the
     correct MIME type even on a stock nginx, and embedding the pdfjs version
     keeps the URL immutable-cache safe: upgrades change the URL, so no CDN or
     browser cache can ever pin a stale worker. */
  const workerVersion = JSON.parse(readFileSync(resolve(source, 'package.json'), 'utf8')).version as string;
  const workerName = `pdf.worker.${workerVersion}.js`;
  return {
    name: 'socrates-pdf-runtime-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = req.url?.split('?')[0] ?? '';
        if (pathname === `/assets/pdfjs/${workerName}`) {
          res.setHeader('Content-Type', 'text/javascript');
          res.end(readFileSync(resolve(source, 'build/pdf.worker.min.mjs')));
          return;
        }
        const file = /^\/assets\/pdfjs\/(cmaps|standard_fonts|wasm|iccs)\/([\w.-]+\.\w+)$/.exec(pathname);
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
      copyFileSync(resolve(source, 'build/pdf.worker.min.mjs'), resolve(destination, workerName));
      // Keep the nowasm fallback decoders: they are fetched only when wasm
      // instantiation fails, so they cost nothing until they rescue a render.
    },
  };
}

/* The pinned SDK publishes these as ordinary ESM modules. The icon
 * barrel only re-exports SVG functions, and CopyButton does its work
 * when rendered. Unused re-exports must not preload the icon catalogue
 * through Button on the prerendered shell. */
function treeShakeSdkIcons(): Plugin {
  const sdkPureModule = /\/node_modules\/@openai\/apps-sdk-ui\/dist\/es\/components\/(?:Icon\/(?:index|svg\/[^/]+)|Button\/CopyButton)\.js$/;
  return {
    name: 'socrates-sdk-icon-tree-shaking',
    transform(code, id) {
      if (sdkPureModule.test(id)) return { code, moduleSideEffects: false };
    },
  };
}

export default defineConfig({
  plugins: [localApiStub(), tailwindcss(), reactRouter(), trimMaplibreCss(), treeShakeSdkIcons(), brandAssets(), katexCdnFonts(), pdfRuntimeAssets()],
  ssr: { noExternal: ['@openai/apps-sdk-ui'] },
  resolve: {
    // The pure OpenUI function catalog is shared with the legacy client.
    dedupe: ['react', 'react-dom', '@openuidev/react-lang', '@openuidev/lang-core', 'zod', 'maplibre-gl'],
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
          if (id.includes('node_modules/katex/')) return 'katex';
          /* Rolldown otherwise emits one network chunk for each of these
             two dozen–byte shared utilities. Keep them independent of the
             Mantine component chunks so lazy Mantine surfaces stay lazy. */
          if (
            id.includes('/app/lib/motionPreference.ts') ||
            id.includes('node_modules/@mantine/core/esm/core/utils/noop/') ||
            id.includes('node_modules/@mantine/hooks/esm/use-merged-ref/') ||
            id.includes('node_modules/react-merge-refs/')
          ) return 'shared-motion-utils';
          return undefined;
        },
      },
    },
  },
});
