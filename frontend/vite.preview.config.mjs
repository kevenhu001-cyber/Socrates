import { defineConfig, mergeConfig } from 'vite';
import base from './vite.config.js';

const previewTls = process.env.PREVIEW_TLS === '1';

/* EdgeOne in front of the dev server does not forward WebSocket upgrades, so
   Vite's own HMR socket cannot connect through https://dev-preview.topodrive.top.
   This local-only plugin keeps the preview live by polling a version endpoint
   and reloading the page when the dev server sees a file change. */
let previewVersion = Date.now();

function previewReloadPlugin() {
  return {
    name: 'socrates-preview-reload',
    configureServer(server) {
      const bump = () => {
        previewVersion = Date.now();
      };
      server.watcher.on('change', bump);
      server.watcher.on('add', bump);
      server.watcher.on('unlink', bump);
      server.middlewares.use('/__preview_version', (req, res) => {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.setHeader('Content-Type', 'text/plain');
        res.end(String(previewVersion));
      });
    },
    transformIndexHtml() {
      return [
        {
          tag: 'script',
          attrs: { type: 'module' },
          children: `
            let previewVersion = null;
            async function pollPreviewVersion() {
              try {
                const response = await fetch('/__preview_version?t=' + Date.now(), { cache: 'no-store' });
                const value = await response.text();
                if (previewVersion === null) previewVersion = value;
                else if (value !== previewVersion) location.reload();
              } catch (_) {}
              setTimeout(pollPreviewVersion, 2000);
            }
            pollPreviewVersion();
          `,
          injectTo: 'body',
        },
      ];
    },
  };
}

export default mergeConfig(
  base,
  defineConfig({
    plugins: [previewReloadPlugin()],
    server: {
      host: '0.0.0.0',
      port: 5173,
      strictPort: true,
      allowedHosts: ['localhost', '.topodrive.top', '.trycloudflare.com'],
      ws: false,
      ...(previewTls ? {} : {}),
    },
  }),
);
