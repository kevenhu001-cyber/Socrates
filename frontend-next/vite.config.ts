import tailwindcss from '@tailwindcss/vite';
import { reactRouter } from '@react-router/dev/vite';
import { hash } from 'node:crypto';
import { copyFileSync, cpSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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

/* Browser heuristics may otherwise cache the dev HTML document on localhost.
   When a port is reused after a production preview, that stale shell can keep
   importing assets the dev server no longer owns. Documents stay immutable in
   production through the edge config; dev must always revalidate. */
function noStoreDevDocuments(): Plugin {
  return {
    name: 'socrates-no-store-dev-documents',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (
          (req.method === 'GET' || req.method === 'HEAD') &&
          req.headers.accept?.includes('text/html')
        )
          res.setHeader('Cache-Control', 'no-store');
        next();
      });
    },
  };
}

/* maplibre ships one stylesheet for every control and overlay it supports.
   This app only instantiates zoom controls and markers, so drop rules
   for features that can never appear instead of shipping their sprites. */
function trimMaplibreCss(): Plugin {
  const unusedControls = [
    'maplibregl-ctrl-compass',
    'maplibregl-ctrl-geolocate',
    'maplibregl-ctrl-fullscreen',
    'maplibregl-ctrl-scale',
    'maplibregl-ctrl-terrain',
    'maplibregl-ctrl-globe',
    'maplibregl-user-location',
    'maplibregl-popup',
    'maplibregl-cooperative-gestures',
    'maplibregl-cooperative-gesture-screen',
    'maplibregl-desktop-message',
    'maplibregl-mobile-message',
    'maplibregl-pseudo-fullscreen',
  ];
  return {
    name: 'socrates-trim-maplibre-css',
    transform(code, id) {
      if (!id.endsWith('node_modules/maplibre-gl/dist/maplibre-gl.css')) return null;
      const root = postcss.parse(code);
      root.walkRules((rule) => {
        const kept = rule.selectors.filter(
          (selector) => !unusedControls.some((control) => selector.includes(control)),
        );
        if (kept.length === 0) rule.remove();
        else if (kept.length !== rule.selectors.length) rule.selectors = kept;
      });
      root.walkAtRules('keyframes', (rule) => {
        if (
          rule.params === 'maplibregl-spin' ||
          unusedControls.some((control) => rule.params.includes(control))
        ) {
          rule.remove();
        }
      });
      return { code: root.toString(), map: null };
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
  const workerVersion = JSON.parse(readFileSync(resolve(source, 'package.json'), 'utf8'))
    .version as string;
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
        const file = /^\/assets\/pdfjs\/(cmaps|standard_fonts|wasm|iccs)\/([\w.-]+\.\w+)$/.exec(
          pathname,
        );
        if (!file) return next();
        try {
          const body = readFileSync(resolve(source, file[1], file[2]));
          res.setHeader(
            'Content-Type',
            file[2].endsWith('.wasm')
              ? 'application/wasm'
              : file[2].endsWith('.js') || file[2].endsWith('.mjs')
                ? 'text/javascript'
                : 'application/octet-stream',
          );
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
  const sdkPureModule =
    /\/node_modules\/@openai\/apps-sdk-ui\/dist\/es\/components\/(?:Icon\/(?:index|svg\/[^/]+)|Button\/CopyButton)\.js$/;
  return {
    name: 'socrates-sdk-icon-tree-shaking',
    transform(code, id) {
      if (sdkPureModule.test(id)) return { code, moduleSideEffects: false };
    },
  };
}

/* These Mantine modules are always part of the document shell through
   root.tsx. Rolldown otherwise emits a cascade of tiny static chunks for
   Box/style props, color-scheme context and the four layout primitives;
   grouping only this fixed shell set reduces request and compression
   overhead without pulling lazy Mantine surfaces into the first load. */
const mantineShellModules = [
  'node_modules/@mantine/core/esm/core/Box/',
  'node_modules/@mantine/core/esm/core/MantineProvider/',
  'node_modules/@mantine/core/esm/core/utils/units-converters/',
  'node_modules/@mantine/core/esm/components/Center/',
  'node_modules/@mantine/core/esm/components/Group/',
  'node_modules/@mantine/core/esm/components/Stack/',
  'node_modules/@mantine/core/esm/components/Text/',
];

// Number local classes in stylesheet order, never in route import order.
// A per-file namespace keeps server and client names identical even when
// their module graphs differ. Leave vendor selectors and keyframes readable.
const classIds = new Map<string, Map<string, string>>();

export default defineConfig({
  plugins: [
    localApiStub(),
    noStoreDevDocuments(),
    tailwindcss(),
    reactRouter(),
    trimMaplibreCss(),
    treeShakeSdkIcons(),
    pdfRuntimeAssets(),
  ],
  css: {
    modules: {
      generateScopedName(local, filename, css) {
        const path = relative(import.meta.dirname, filename).replaceAll('\\', '/');
        const prefix = hash('sha256', path, 'base64url').slice(0, 6);
        if (
          process.env.NODE_ENV !== 'production' ||
          !path.startsWith('app/') ||
          css.includes(`@keyframes ${local}`)
        ) {
          return `_${prefix}_${local}`;
        }
        let ids = classIds.get(path);
        if (!ids) {
          ids = new Map();
          classIds.set(path, ids);
        }
        if (!ids.has(local)) ids.set(local, ids.size.toString(36));
        return `_${prefix}${ids.get(local)}`;
      },
    },
  },
  ssr: { noExternal: ['@openai/apps-sdk-ui'] },
  resolve: {
    // Keep renderer/runtime package copies unified across the route graph.
    dedupe: [
      'react',
      'react-dom',
      '@openuidev/react-lang',
      '@openuidev/lang-core',
      'zod',
      'maplibre-gl',
      // Mermaid, rehype-katex and visualization formulas share renderToString.
      'katex',
    ],
    alias: [
      { find: '@socrates/core', replacement: resolve(import.meta.dirname, '../packages/core/src') },
      // Plate's per-function default imports can reuse Mermaid's ESM utilities.
      { find: /^lodash\//, replacement: 'lodash-es/' },
      // Plate's MDX path loads the same parser through ESM and acorn-jsx's require().
      { find: /^acorn$/, replacement: fileURLToPath(import.meta.resolve('acorn')) },
    ],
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
        codeSplitting: {
          groups: [
            { name: 'katex', test: 'node_modules/katex/' },
            // Keep the optional DOCX engine cacheable and within the per-file budget.
            { name: 'docx-core', test: 'node_modules/@docx-editor.dev/core/dist/chunk-' },
            {
              // These modules are already imported by the root layout. Keep them
              // together with the preload helper so optional DOCX never claims it.
              name: 'mantine-shell',
              priority: 110,
              test: (id) =>
                id === '\0vite/preload-helper.js' ||
                mantineShellModules.some((part) => id.includes(part)) ||
                /\/app\/lib\/(appQueryClient|display|language|markdownScrollbars)\.ts$/.test(id),
            },
            {
              name: 'shared-motion-utils',
              priority: 100,
              test: (id) =>
                id.includes('/app/lib/motionPreference.ts') ||
                id.includes('node_modules/@mantine/core/esm/core/utils/noop/') ||
                id.includes('node_modules/@mantine/hooks/esm/use-merged-ref/') ||
                id.includes('node_modules/@mantine/hooks/esm/use-isomorphic-effect/') ||
                id.includes('node_modules/react-merge-refs/'),
            },
          ],
        },
      },
    },
  },
});
