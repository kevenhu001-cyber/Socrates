import { posix } from 'node:path';
import { staticPaths } from './entry-graph.mjs';

// Rolldown 1.3 adds a unique 32-hex suffix for each Vite preload call.
const preloadMarker = /^__VITE_PRELOAD__(?:[0-9a-f]{32})?$/;

const preflightModules = new Set([
  'src/react/auth/authGateHost.tsx',
  'src/react/composer-input/index.ts',
  'src/react/message-list/MessageList.tsx',
  'src/react/sidebar/SidebarNav.tsx',
  'src/react/tool-run/AssistantTurn.tsx',
  'src/react/topbar/TopBar.tsx',
  'src/chat/turn/streaming.ts',
  // These navigation surfaces already use retryImport (or share the settings
  // preload). Give their lazy static dependencies the same in-place recovery.
  'src/react/pages/workspace/WorkspacePage.tsx',
  'src/react/pages/scheduled/ScheduledPage.tsx',
  'src/react/settings/SettingsPage.tsx',
  'src/react/profile/ProfilePage.tsx',
  'src/react/adminModal/AdminPage.tsx',
]);

function retryPlan(path, importer, chunks) {
  if (!chunks) return { assets: [], hasCss: false };
  const directory = posix.dirname(importer.fileName);
  const target = posix.normalize(posix.join(directory, path));
  const deps = (file) => (chunks[file]?.imports || []).filter((dep) => chunks[dep]);
  const available = staticPaths([importer.fileName], deps);
  const pending = [...staticPaths([target], deps).keys()].filter((file) => !available.has(file));

  // Vite discovers lazy stylesheets by inspecting native import expressions.
  // Replacing the expression can also drop CSS from a shared dependency.
  const hasCss = pending.some((file) =>
    chunks[file]?.moduleIds?.some((id) => /\.css(?:\?|$)/.test(id)),
  );
  const preflight = chunks[target]?.moduleIds?.some((id) => {
    const source = id.replaceAll('\\', '/');
    return [...preflightModules].some((module) => source.endsWith('/' + module));
  });
  // A fresh URL for the target alone cannot recover a failed static dependency.
  // Check the required graph before native import can cache a failed module.
  return {
    hasCss,
    assets: preflight ? pending.map((file) => posix.relative(directory, file)) : [],
  };
}

/* Preserve Vite/Rolldown's namespace adapters, and give a
   failed native import a fresh URL on its next attempt. Chromium retains a
   rejected module-map entry even after connectivity returns. */
export function createRetryDynamicImportsPlugin() {
  return {
    name: 'retry-dynamic-imports',
    apply: 'build',
    enforce: 'post',
    renderChunk(code, chunk, _options, meta) {
      const edits = [];
      const chunks = meta?.chunks;
      let needsPreflight = false;
      let needsImportRetry = false;
      const visit = (node, preloadCall) => {
        if (!node || typeof node !== 'object') return;
        if (node.type === 'CallExpression') {
          const argument = node.arguments[1];
          const marker = argument?.name ?? argument?.value;
          if (typeof marker === 'string' && preloadMarker.test(marker)) preloadCall = node;
        }
        if (
          node.type === 'ImportExpression' &&
          !node.options &&
          node.source?.type === 'Literal' &&
          typeof node.source.value === 'string' &&
          /^\.\.?\//.test(node.source.value)
        ) {
          const { assets, hasCss } = retryPlan(node.source.value, chunk, chunks);
          if (hasCss) {
            if (assets.length) {
              // Run the check before Vite's modulepreload links can prime the
              // module map, and keep the literal import for its CSS analysis.
              const expression = preloadCall ?? node;
              needsPreflight = true;
              edits.push([
                expression.start,
                expression.start,
                '__socratesPreflight(' + JSON.stringify(assets) + ').then(() => ',
              ]);
              edits.push([expression.end, expression.end, ')']);
            }
            return;
          }
          if (assets.length) {
            needsPreflight = true;
            edits.push([node.end - 1, node.end - 1, ', ' + JSON.stringify(assets)]);
          }
          needsImportRetry = true;
          edits.push([node.start, node.start + 6, '__socratesImport']);
        }
        for (const value of Object.values(node)) {
          if (Array.isArray(value)) value.forEach((child) => visit(child, preloadCall));
          else if (value && typeof value === 'object' && typeof value.type === 'string')
            visit(value, preloadCall);
        }
      };
      visit(this.parse(code));
      if (!edits.length) return null;
      for (const [start, end, replacement] of edits.sort((a, b) => b[0] - a[0])) {
        code = code.slice(0, start) + replacement + code.slice(end);
      }
      return {
        code:
          code +
          (needsImportRetry
            ? `
const __socratesFailedImports = new Map();
function __socratesImport(path${needsPreflight ? ', assets' : ''}) {
  const attempt = __socratesFailedImports.get(path) || 0;
  const url = new URL(path, import.meta.url);
  if (attempt) url.searchParams.set('__load_retry', String(attempt));
  const load = () => import(url.href).catch(error => {
    if (/Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(String(error))) {
      __socratesFailedImports.set(path, attempt + 1);
    }
    throw error;
  });
  return ${needsPreflight ? 'assets ? __socratesPreflight(assets).then(load) : load()' : 'load()'};
}
`
            : '') +
          (needsPreflight
            ? `
const __socratesRejectedAssets = new Set();
const __socratesAssetChecks = new Map();
function __socratesPreflight(assets) {
  return Promise.all(assets.map(path => {
    const existing = __socratesAssetChecks.get(path);
    if (existing) return existing;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const check = (async () => {
      const url = new URL(path, import.meta.url);
      const response = await fetch(url, {
        credentials: 'same-origin',
        signal: controller.signal,
        cache: __socratesRejectedAssets.has(path) ? 'reload' : 'force-cache',
      });
      if (!response.ok || !/(?:java|ecma)script/i.test(response.headers.get('content-type') || '')) {
        throw new Error(url.pathname + ' (' + response.status + ')');
      }
      await response.arrayBuffer();
      __socratesRejectedAssets.delete(path);
    })().catch(error => {
      __socratesRejectedAssets.add(path);
      throw new TypeError('Failed to fetch dynamically imported module: ' + String(error));
    }).finally(() => {
      clearTimeout(timeout);
      __socratesAssetChecks.delete(path);
    });
    __socratesAssetChecks.set(path, check);
    return check;
  }));
}
`
            : ''),
        map: null,
      };
    },
  };
}
