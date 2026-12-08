#!/usr/bin/env node
/**
 * gen-error-pages.mjs — source of truth for the edge error documents.
 *
 * WHY THIS EXISTS
 * ---------------
 * nginx answers failures before any application code runs: an unknown host,
 * a retired vhost, a dead upstream. Those responses used to be nginx's own
 * boilerplate, which says nothing and looks nothing like the product. This
 * script renders the documents that replace it, so every status looks the
 * same and there is exactly one place to edit the copy.
 *
 * The pages land in `ops/nginx/errors/` and the matching `error_page` wiring
 * lands in `ops/nginx/error-pages.conf`. deploy.sh installs both; see
 * `install_error_pages` there.
 *
 * DESIGN CONSTRAINTS (do not relax them)
 * -------------------------------------
 * - Self-contained: the stylesheet is inlined, there is no webfont and no
 *   request beyond the HTML itself. An error page must render when the
 *   origin, the bundle and the font CDN are all unavailable, so a page that
 *   depends on a second fetch is a page that can fail to render.
 * - No JavaScript. A failure document that needs script execution hides its
 *   own message whenever the failure is why script execution stopped.
 * - System font stack plus `prefers-color-scheme`: the palette below mirrors
 *   the Geist neutrals in frontend/src/styles/themes.css (page #0a0a0a /
 *   #ffffff, secondary text #8f8f8f / #5d5d5d, border #2a2a2a / #e6e6e6) and
 *   the canonical accent #3a83f7. Keep them in sync by hand; this tree is
 *   deliberately not wired into the token pipeline, because doing so would
 *   make the error pages depend on the build that produced the error.
 * - Bilingual (Chinese first, English second) because the product serves
 *   both audiences and these documents cannot negotiate a locale: no script,
 *   no server-side templating. `lang` is set per span so screen readers and
 *   CJK font selection still behave.
 *
 * USAGE
 * -----
 *   node scripts/gen-error-pages.mjs            # verify (default; fails on drift)
 *   node scripts/gen-error-pages.mjs --check    # same, explicit
 *   node scripts/gen-error-pages.mjs --update   # write the artifacts
 *
 * Wired into `npm run lint` as `lint:error-pages`, following the same
 * shrink-proof convention as gen-csp-hashes.mjs.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PAGES_DIR = join(ROOT, 'ops/nginx/errors');
const SNIPPET_PATH = join(ROOT, 'ops/nginx/error-pages.conf');

/** Where the product lives. The pages always point at absolute hosts: a
 *  relative `/` on an unknown subdomain would resolve to the same dead host
 *  and loop the visitor straight back into the error. */
const HOME_URL = 'https://app.topodrive.top/';
const SITE_URL = 'https://topodrive.top/';

/**
 * `action` picks the button pair:
 *   'home'  — the address is wrong or retired; send the visitor somewhere real.
 *   'retry' — the address is right but the service failed; retrying is the
 *             only sensible move, and an empty href re-requests this URL
 *             without needing script.
 */
const PAGES = [
  {
    code: 400,
    zh: '请求无法识别',
    en: 'Bad request',
    zhMsg: '浏览器发出的请求格式不正确。',
    enMsg: 'The request could not be understood.',
    action: 'home',
  },
  {
    code: 403,
    zh: '没有访问权限',
    en: 'Access denied',
    zhMsg: '这个地址不允许直接打开。',
    enMsg: 'You are not allowed to open this address.',
    action: 'home',
  },
  {
    code: 404,
    zh: '页面不存在',
    en: 'Page not found',
    zhMsg: '这个地址没有内容。请检查链接是否完整。',
    enMsg: 'Nothing is served at this address. Check the link.',
    action: 'home',
  },
  {
    code: 429,
    zh: '请求过于频繁',
    en: 'Too many requests',
    zhMsg: '请求次数超过上限，稍等一会再试。',
    enMsg: 'Too many requests. Wait a moment and try again.',
    action: 'retry',
  },
  {
    code: 500,
    zh: '服务器出错',
    en: 'Server error',
    zhMsg: '服务端遇到了意外问题，已经记录。',
    enMsg: 'Something broke on our side.',
    action: 'retry',
  },
  {
    code: 502,
    zh: '服务未响应',
    en: 'Service unavailable',
    zhMsg: '后端服务没有响应，可能正在重启。',
    enMsg: 'The service behind this page is not responding.',
    action: 'retry',
  },
  {
    code: 503,
    zh: '暂时不可用',
    en: 'Temporarily unavailable',
    zhMsg: '服务正在维护或已经过载。',
    enMsg: 'The service is down for maintenance or overloaded.',
    action: 'retry',
  },
  {
    code: 504,
    zh: '响应超时',
    en: 'Gateway timeout',
    zhMsg: '后端处理超过时限，没有返回结果。',
    enMsg: 'The service took too long to respond.',
    action: 'retry',
  },
];

const STYLE = `    :root {
      color-scheme: light dark;
      --bg: #ffffff;
      --surface: #f9f9f9;
      --surface-hover: #f3f3f3;
      --text: #0d0d0d;
      --muted: #5d5d5d;
      --border: #e6e6e6;
      --accent: #3a83f7;
    }

    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #0a0a0a;
        --surface: #171717;
        --surface-hover: #212121;
        --text: #ffffff;
        --muted: #8f8f8f;
        --border: #2a2a2a;
      }
    }

    *,
    *::before,
    *::after {
      box-sizing: border-box;
    }

    body {
      min-height: 100vh;
      min-height: 100dvh;
      margin: 0;
      display: flex;
      flex-direction: column;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB',
        'Microsoft YaHei', 'Noto Sans SC', sans-serif;
      font-size: 15px;
      line-height: 1.6;
      -webkit-font-smoothing: antialiased;
    }

    main {
      flex: 1 0 auto;
      width: 100%;
      max-width: 30rem;
      margin: 0 auto;
      padding: 4rem 1.5rem 2.5rem;
      display: flex;
      flex-direction: column;
      justify-content: center;
    }

    .code {
      margin: 0 0 1.25rem;
      font-size: clamp(2.75rem, 9vw, 4rem);
      font-weight: 300;
      line-height: 1;
      letter-spacing: -0.03em;
      color: var(--accent);
      font-variant-numeric: tabular-nums;
    }

    h1 {
      margin: 0;
      font-size: 1.375rem;
      font-weight: 600;
      letter-spacing: -0.01em;
    }

    .subtitle {
      margin: 0.25rem 0 0;
      font-size: 0.9375rem;
      color: var(--muted);
    }

    .msg {
      margin: 1.5rem 0 0;
    }

    .msg-en {
      margin: 0.25rem 0 0;
      font-size: 0.9375rem;
      color: var(--muted);
    }

    .actions {
      margin: 2rem 0 0;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 1rem;
    }

    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 36px;
      padding: 0 1rem;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--surface);
      color: var(--text);
      font-size: 0.9375rem;
      text-decoration: none;
      transition:
        background-color 120ms ease,
        border-color 120ms ease;
    }

    .btn:hover {
      background: var(--surface-hover);
    }

    .link {
      font-size: 0.9375rem;
      color: var(--muted);
      text-decoration: none;
    }

    .link:hover {
      color: var(--text);
      text-decoration: underline;
    }

    .btn:focus-visible,
    .link:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
      border-radius: 8px;
    }

    footer {
      flex: 0 0 auto;
      width: 100%;
      max-width: 30rem;
      margin: 0 auto;
      padding: 0 1.5rem 2rem;
      font-size: 0.8125rem;
      color: var(--muted);
    }

    @media (prefers-reduced-motion: reduce) {
      .btn {
        transition: none;
      }
    }`;

function actionsFor(action) {
  if (action === 'retry') {
    return [
      { href: '', label: '重新加载', className: 'btn' },
      { href: HOME_URL, label: '回到首页', className: 'link' },
    ];
  }
  return [
    { href: HOME_URL, label: '回到首页', className: 'btn' },
    { href: SITE_URL, label: '官网', className: 'link' },
  ];
}

function renderPage(page) {
  const links = actionsFor(page.action)
    .map(
      ({ href, label, className }) => `        <a class="${className}" href="${href}">${label}</a>`,
    )
    .join('\n');

  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)" />
    <meta name="theme-color" content="#0a0a0a" media="(prefers-color-scheme: dark)" />
    <title>${page.code} ${page.zh} — Socrates</title>
    <!-- GENERATED by scripts/gen-error-pages.mjs — edit that script, not this file. -->
    <style>
${STYLE}
    </style>
  </head>
  <body>
    <main>
      <p class="code">${page.code}</p>
      <h1>${page.zh}</h1>
      <p class="subtitle" lang="en">${page.en}</p>
      <p class="msg">${page.zhMsg}</p>
      <p class="msg-en" lang="en">${page.enMsg}</p>
      <p class="actions">
${links}
      </p>
    </main>
    <footer>Socrates</footer>
  </body>
</html>
`;
}

function renderSnippet(pages) {
  const directives = pages.map((page) => `error_page ${page.code} /_errors/${page.code}.html;`);

  return `# GENERATED FILE — do not edit by hand.
#
# Source:    scripts/gen-error-pages.mjs
# Refresh:   node scripts/gen-error-pages.mjs --update
#
# Friendly error documents for every vhost on this host.
#
# USAGE — \`include\` this file INSIDE a \`server { }\` block, beside the
# other server-level directives:
#
#     server {
#         ...
#         include /etc/nginx/snippets/socrates-error-pages.conf;
#     }
#
# Why server level and not per location: \`error_page\` is one of the few
# directives a nested location inherits, so a single include covers every
# location in the server. The \`location ^~ /_errors/\` block below is
# server-level by nature and has to sit next to it.
#
# Why \`internal\`: the documents are reachable only through an nginx error
# redirect. A direct GET /_errors/404.html is itself a 404, so the pages can
# never be indexed or mistaken for real content.
#
# Why \`expires -1\` and not \`add_header Cache-Control\`: a location that
# declares an \`add_header\` replaces every add_header it would have inherited
# from the server block (HSTS, nosniff, frame options). \`expires\` is a
# separate directive and leaves those inherited headers intact.
#
# The documents themselves are installed to /var/www/errors/ by deploy.sh;
# see \`install_error_pages\` there.

${directives.join('\n')}

location ^~ /_errors/ {
    internal;
    alias /var/www/errors/;
    expires -1;
    charset utf-8;
}
`;
}

function artifacts() {
  const files = new Map();
  for (const page of PAGES) {
    files.set(join(PAGES_DIR, `${page.code}.html`), renderPage(page));
  }
  files.set(SNIPPET_PATH, renderSnippet(PAGES));
  return files;
}

function main(argv) {
  const update = argv.includes('--update');
  const files = artifacts();
  const stale = [];

  for (const [path, content] of files) {
    const current = existsSync(path) ? readFileSync(path, 'utf8') : null;
    if (current === content) continue;

    if (update) {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, content);
      console.log(`wrote ${path.slice(ROOT.length + 1)}`);
    } else {
      stale.push(path.slice(ROOT.length + 1));
    }
  }

  if (update) return 0;

  if (stale.length) {
    console.error('error pages are out of date:');
    for (const file of stale) console.error(`  ${file}`);
    console.error('\nregenerate with: node scripts/gen-error-pages.mjs --update');
    return 1;
  }

  console.log(`error pages up to date (${files.size} artifacts)`);
  return 0;
}

process.exit(main(process.argv.slice(2)));
