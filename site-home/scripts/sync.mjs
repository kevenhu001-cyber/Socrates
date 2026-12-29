// Emit the built single-file page as the experimental marketing site under
// /test on the site vhost:
//   dist/index.html → ../site/test/index.html    (English default)
//                   → ../site/test/zh/index.html (Chinese default)
// The runtime still honours ?lang=, localStorage and the browser language;
// these copies only differ in the static head and the default language.
// The production home pages (site/index.html, site/zh/index.html) are NOT
// touched — this is an experiment, not the launch.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const siteDir = join(root, '..', 'site', 'test');

const PER_LANG = {
  en: {
    HTML_LANG: 'en',
    TITLE: 'Socrates | The AI tutor that asks before it answers',
    DESCRIPTION:
      'An AI tutor for people who want to understand — built around Socratic dialogue, durable recall, and a knowledge map.',
    OG_DESCRIPTION:
      'An AI tutor for people who want to understand — built around Socratic dialogue, durable recall, and a knowledge map that ages with the learner.',
    CANONICAL: 'https://topodrive.top/test',
    ALT_EN: 'https://topodrive.top/test',
    ALT_ZH: 'https://topodrive.top/test/zh/',
    MD_TWIN: 'https://topodrive.top/test/index.md',
    MD_TITLE: 'Markdown twin of the experimental home page',
    OG_LOCALE: 'en_US',
    OG_LOCALE_ALT: 'zh_CN',
    N_HOME: '/test/',
    N_PRODUCT: '/product',
    N_PRODUCT_T: 'Product',
    N_GUIDE: '/guide',
    N_GUIDE_T: 'Guide',
    N_PRICING: '/pricing',
    N_PRICING_T: 'Pricing',
    N_ABOUT: '/about',
    N_ABOUT_T: 'About',
  },
  zh: {
    HTML_LANG: 'zh-CN',
    TITLE: 'Socrates｜先提问，再回答的 AI 导师',
    DESCRIPTION:
      '为真正想理解的人打造的 AI 导师——以苏格拉底式对话、持久回忆与知识地图为核心。',
    OG_DESCRIPTION:
      '为真正想理解的人打造的 AI 导师——以苏格拉底式对话、持久回忆与知识地图为核心。',
    CANONICAL: 'https://topodrive.top/test/zh/',
    ALT_EN: 'https://topodrive.top/test',
    ALT_ZH: 'https://topodrive.top/test/zh/',
    MD_TWIN: 'https://topodrive.top/test/zh/index.md',
    MD_TITLE: '实验首页的 Markdown 版本',
    OG_LOCALE: 'zh_CN',
    OG_LOCALE_ALT: 'en_US',
    N_HOME: '/test/zh/',
    N_PRODUCT: '/zh/product',
    N_PRODUCT_T: '产品',
    N_GUIDE: '/zh/guide',
    N_GUIDE_T: '学习指南',
    N_PRICING: '/zh/pricing',
    N_PRICING_T: '定价',
    N_ABOUT: '/zh/about',
    N_ABOUT_T: '关于',
  },
};

const html = readFileSync(join(root, 'dist', 'index.html'), 'utf8');
if (!html.includes('__HTML_LANG__')) {
  console.error('dist/index.html has no placeholders — is this the site-home build?');
  process.exit(1);
}

// vite copies the document verbatim; substitutions run on the built file.
function render(lang) {
  const values = PER_LANG[lang];
  let out = html;
  for (const [key, value] of Object.entries(values)) {
    out = out.replaceAll(`__${key}__`, value);
  }
  const leftover = Object.keys(PER_LANG.en).find((key) => out.includes(`__${key}__`));
  if (leftover) {
    console.error(`unresolved placeholder __${leftover}__ in ${lang} output`);
    process.exit(1);
  }
  // The experiment lives under /test — keep crawlers from indexing it as the
  // real home page.
  out = out.replace('</title>', '</title>\n    <meta name="robots" content="noindex, follow" />');
  return out;
}

// A short Markdown twin so the rel=alternate link in the head resolves; the
// full long-form twin ships with the production launch.
function renderMd(lang) {
  const v = PER_LANG[lang];
  const today = new Date().toISOString().slice(0, 10);
  const body =
    lang === 'zh'
      ? `# ${v.TITLE}\n\n${v.OG_DESCRIPTION}\n\n这是 topodrive.top 新首页的实验版本（noindex）。\n\n[打开页面](https://topodrive.top/test/zh/) · [当前首页](https://topodrive.top/zh/) · [进入应用](https://app.topodrive.top)\n`
      : `# ${v.TITLE}\n\n${v.OG_DESCRIPTION}\n\nThis is the experimental next homepage for topodrive.top (noindex).\n\n[Open the page](https://topodrive.top/test) · [Current site](https://topodrive.top/) · [Open the app](https://app.topodrive.top)\n`;
  return `---\ntitle: ${v.TITLE}\ndescription: ${v.DESCRIPTION}\ncanonical: ${v.CANONICAL}\nlast-updated: ${today}\n---\n\n${body}`;
}

for (const [lang, target, mdTarget] of [
  ['en', join(siteDir, 'index.html'), join(siteDir, 'index.md')],
  ['zh', join(siteDir, 'zh', 'index.html'), join(siteDir, 'zh', 'index.md')],
]) {
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, render(lang));
  writeFileSync(mdTarget, renderMd(lang));
  console.log(`wrote ${target}`);
  console.log(`wrote ${mdTarget}`);
}
