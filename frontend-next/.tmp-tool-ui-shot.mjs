// Screenshot harness for the tool-execution UI. Renders a saved session
// carrying every tool-output shape, expands disclosures, and captures
// desktop/mobile in dark and light.
import { chromium } from '@playwright/test';

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5181';
const OUT = process.env.OUT_DIR ?? '/tmp/soc-tool-ui';
const sessionId = '11111111-2222-4333-8444-555555555555';

const markdownResult = [
  '## 开普勒第三定律',
  '',
  '轨道周期的平方与半长轴的立方成正比：',
  '',
  '$$T^2 = \\frac{4\\pi^2}{GM} a^3$$',
  '',
  '其中 $T$ 是周期，$a$ 是半长轴。对月球轨道代入 $a = 3.844 \\times 10^8\\,\\text{m}$：',
  '',
  '- **周期** $T \\approx 27.3$ 天',
  '- **偏心率** $e \\approx 0.055$',
  '',
  '> 近圆轨道意味着距离变化不超过 12%。',
  '',
  '| 参数 | 数值 |',
  '| --- | --- |',
  '| 近地点 | 363,300 km |',
  '| 远地点 | 405,500 km |',
].join('\n');

const thinking = [
  '用户问的是月球轨道的扁平程度。我需要先确认偏心率的定义：$e = \\sqrt{1 - \\frac{b^2}{a^2}}$。',
  '',
  '根据观测数据，近地点约 363300 km，远地点约 405500 km。可以用 $e = \\frac{r_a - r_p}{r_a + r_p}$ 估算。',
].join('\n');

const messages = [
  { id: 'u1', role: 'user', rawText: '月球的轨道有多扁？用数据说明。' },
  {
    id: 'a1',
    role: 'assistant',
    rawText: '月球轨道接近圆形，偏心率约为 0.055。\n\n根据开普勒第三定律 $T^2 \\propto a^3$，周期约 27.3 天。计算方式：\n\n```python\ne = (ra - rp) / (ra + rp)\nprint(f"e = {e:.4f}")\n```',
    reasoningContent: thinking,
    toolCalls: [
      {
        id: 'search-1',
        name: 'web_search',
        input: { query: '月球轨道 偏心率 近地点 远地点' },
        results: [
          { url: 'https://zh.wikipedia.org/wiki/月球轨道', title: '月球轨道 - 维基百科' },
          { url: 'https://science.nasa.gov/moon/orbit', title: 'Moon orbit - NASA' },
          { url: 'https://example.com/kepler', title: '开普勒定律入门' },
        ],
        ok: true,
        status: 'completed',
        durationMs: 1250,
      },
      {
        id: 'fetch-1',
        name: 'web_fetch',
        input: { urls: ['https://zh.wikipedia.org/wiki/月球轨道'] },
        ok: true,
        status: 'completed',
        url: 'https://zh.wikipedia.org/wiki/月球轨道',
        title: '月球轨道 - 维基百科',
        output: markdownResult,
        durationMs: 2100,
      },
      {
        id: 'exec-1',
        name: 'code_interpreter',
        input: {
          code: 'ra = 405500\nrp = 363300\ne = (ra - rp) / (ra + rp)\nprint(f"偏心率 e = {e:.4f}")',
        },
        output: 'First output\n',
        stderr: 'One warning\n',
        ok: true,
        status: 'completed',
        durationMs: 840,
      },
      {
        id: 'exec-2',
        name: 'code_interpreter',
        input: {
          code: 'import numpy as np\nprint(np.linalg.det([[1, 2], [3]]))',
        },
        ok: false,
        status: 'error',
        errorText: 'Traceback (most recent call last):\n  File "<stdin>", line 2, in <module>\nValueError: setting an array element with a sequence.',
        durationMs: 620,
      },
      {
        id: 'conn-1',
        name: 'github_search_code',
        input: { query: 'kepler orbit calculation' },
        ok: true,
        status: 'completed',
        output: {
          content: [
            {
              type: 'text',
              text: '找到 3 个相关仓库。最常用的轨道积分公式为 $r = \\frac{a(1-e^2)}{1 + e\\cos\\nu}$，其中 $\\nu$ 是真近点角。\n\n- `orbit-toolkit` — **342** stars\n- `kepler-solver` — 128 stars',
            },
          ],
        },
        durationMs: 1620,
      },
    ],
  },
];

function json(route, body, status = 200) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

async function mock(page) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('socrates-cookie-consent', 'essential');
    } catch {}
  });
  await page.route('**/api/mistakes**', (route) => json(route, { items: [], total: 0 }));
  await page.route('**/api/knowledge-boundary**', (route) =>
    json(route, { items: [], summary: { total: 0, fuzzy: 0, internalized: 0, blank: 0 } }),
  );
  await page.route('**/api/v2/**', (route) => {
    const url = new URL(route.request().url());
    switch (url.pathname) {
      case '/api/v2/auth/me':
        return json(route, {
          user: { id: 'fixture-user', email: 'student@example.test', displayName: 'Student', preferences: {} },
        });
      case '/api/v2/auth/csrf-token':
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: { 'set-cookie': 'csrf=fixture-token; Path=/; SameSite=Lax' },
          body: JSON.stringify({ ok: true }),
        });
      case '/api/v2/config':
        return json(route, { hasBeagleKey: true });
      case '/api/v2/api-keys':
        return json(route, { providers: [] });
      case '/api/v2/sessions':
        return json(route, {
          sessions: [{ id: sessionId, title: '月球轨道', updatedAt: new Date().toISOString() }],
        });
      case `/api/v2/sessions/${sessionId}`:
        return json(route, { id: sessionId, title: '月球轨道', messages });
      case '/api/v2/research-jobs':
        return json(route, { jobs: [] });
      case '/api/v2/scheduled-tasks':
        return json(route, { tasks: [] });
      case '/api/v2/projects':
        return json(route, { projects: [] });
      case '/api/v2/project-connectors':
        return json(route, { configured: true, connectors: [], openConnector: false });
      case '/api/v2/files':
        return json(route, { files: [] });
      case '/api/v2/artifacts':
        return json(route, { artifacts: [] });
      case '/api/v2/search':
        return json(route, { hits: [] });
      case '/api/v2/prompts':
        return json(route, { templates: [] });
      default:
        return json(route, { message: 'unknown' }, 404);
    }
  });
}

const widths = process.env.WIDTHS ? process.env.WIDTHS.split(',').map(Number) : [1280, 390];
const themes = process.env.THEMES ? process.env.THEMES.split(',') : ['dark', 'light'];
const browser = await chromium.launch();
for (const theme of themes) {
  for (const width of widths) {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    await mock(page);
    if (theme === 'light') {
      await page.addInitScript(() => {
        try {
          localStorage.setItem('mantine-color-scheme-value', 'light');
          document.documentElement.dataset.theme = 'light';
        } catch {}
      });
    }
    await page.goto(`${BASE}/chat/${sessionId}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-author="assistant"]', { timeout: 10000 });
    await page.waitForTimeout(1500);
    await page.locator('[data-author="assistant"]').last().screenshot({
      path: `${OUT}-collapsed-${theme}-${width}.png`,
    });
    const disclosures = page.locator('[data-turn-disclosure-button]');
    const count = await disclosures.count();
    for (let index = 0; index < count; index += 1) {
      const item = disclosures.nth(index);
      if ((await item.getAttribute('aria-expanded')) !== 'true') await item.click();
    }
    for (let round = 0; round < 6; round += 1) {
      const collapsed = page.locator('[data-author="assistant"] [aria-expanded="false"]:not([aria-haspopup]):visible');
      if ((await collapsed.count()) === 0) break;
      await collapsed.first().click().catch(() => {});
      await page.waitForTimeout(200);
    }
    await page.waitForTimeout(1200);
    await page.locator('[data-author="assistant"]').last().screenshot({
      path: `${OUT}-expanded-${theme}-${width}.png`,
    });
    await page.locator('[data-execution-panel]').first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}-natural-${theme}-${width}.png` });
    if (theme === 'dark') {
      const mobilediag = await page.evaluate(() => {
        const content = document.querySelector('[data-execution-panel] [data-slot="code-block-content"]');
        const header = document.querySelector('[data-execution-panel] [data-slot="code-block-header"]');
        const ruleScan = [];
        if (content) {
          for (const sheet of document.styleSheets) {
            let rules;
            try { rules = sheet.cssRules; } catch { continue; }
            const walk = (list) => {
              for (const rule of list) {
                if (rule.cssRules) { walk(rule.cssRules); continue; }
                if (!rule.selectorText || !rule.style?.backgroundColor && !rule.style?.background) continue;
                try {
                  if (content.matches(rule.selectorText)) ruleScan.push(rule.selectorText.slice(0, 80));
                } catch {}
              }
            };
            walk(rules);
          }
        }
        const all = [...document.querySelectorAll('[data-execution-panel]')].map((panel) => {
          const c = panel.querySelector('[data-slot="code-block-content"]');
          const frame = panel.querySelector('[data-slot="code-block"]');
          return {
            contentBg: c ? getComputedStyle(c).backgroundColor : 'none',
            frameDisplay: frame ? getComputedStyle(frame).display : 'none',
            panelVisible: panel.getBoundingClientRect().height,
            classes: c ? [...c.classList].join('|') : '',
            parentClasses: c?.parentElement ? [...c.parentElement.classList].join('|') : '',
          };
        });
        return JSON.stringify({
          width: window.innerWidth,
          count: document.querySelectorAll('[data-execution-panel]').length,
          firstBg: content ? getComputedStyle(content).backgroundColor : null,
          all,
        });
      });
      console.log(`mobilediag-${width}:`, mobilediag);
      const sheetscan = await page.evaluate(() => {
        const probe = document.querySelector('[data-execution-panel] [data-slot="code-block-content"]');
        if (!probe) return 'no probe';
        const cls = [...probe.classList][0];
        const parentCls = [...probe.parentElement.classList][0];
        const hits = [];
        const misses = [];
        for (const sheet of document.styleSheets) {
          let text = '';
          try {
            for (const rule of sheet.cssRules) text += rule.cssText + '\n';
          } catch { misses.push('inaccessible'); continue; }
          const hasCls = text.includes(cls);
          const hasParent = text.includes(parentCls);
          const hasSurfaceRule = /\.output[^,{]*\{[^}]*var\(--surface\)/.test(text) || text.includes('border-end-start-radius');
          hits.push({ cls, hasCls, hasParent, len: text.length, hasSurfaceRule });
          break; // sheets are huge; scan all but record compactly
        }
        // scan every sheet properly
        const report = [];
        for (const sheet of document.styleSheets) {
          let text = '';
          try {
            for (const rule of sheet.cssRules) text += rule.cssText + '\n';
          } catch { continue; }
          report.push({ len: text.length, cls: text.includes(cls), parent: text.includes(parentCls), surface: text.includes('border-end-start-radius') });
        }
        return JSON.stringify({ sheets: report.length, withCls: report.filter(r => r.cls).length, withParent: report.filter(r => r.parent).length, withSurfaceRule: report.filter(r => r.surface).length });
      });
      console.log(`sheetscan-${width}:`, sheetscan);
      const cascadescan = await page.evaluate(() => {
        const probe = document.querySelector('[data-execution-panel] [data-slot="code-block-content"]');
        if (!probe) return 'no probe';
        const out = [];
        const walk = (rules, sheetHref, media) => {
          for (const rule of rules) {
            if (rule.cssRules) { walk(rule.cssRules, sheetHref, rule.conditionText ?? media); continue; }
            if (!rule.selectorText) continue;
            const bg = rule.style?.background || rule.style?.backgroundColor;
            if (!bg) continue;
            try {
              if (probe.matches(rule.selectorText)) {
                out.push({ sel: rule.selectorText.slice(0, 90), bg: (rule.style.background || rule.style.backgroundColor).slice(0, 40), media: media ?? null, spec: rule.selectorText.split(/[\s>+~]+/).pop() });
              }
            } catch {}
          }
        };
        for (const sheet of document.styleSheets) {
          try { walk(sheet.cssRules, sheet.href, null); } catch {}
        }
        return JSON.stringify(out, null, 1);
      });
      console.log(`cascadescan-${width}:`, cascadescan);
      const varscan = await page.evaluate(() => {
        const probe = document.querySelector('[data-execution-panel] [data-slot="code-block-content"]');
        if (!probe) return 'no probe';
        const cs = getComputedStyle(probe);
        return JSON.stringify({
          width: window.innerWidth,
          surface: cs.getPropertyValue('--surface'),
          surfaceSecondary: cs.getPropertyValue('--surface-secondary'),
          bg: cs.backgroundColor,
          bgImage: cs.backgroundImage,
          bgInline: probe.style.background,
          allBgLayers: cs.background,
        });
      });
      console.log(`varscan-${width}:`, varscan);
    }
    if (theme === 'dark' && width === 1280) {
      const hdrdiag = await page.evaluate(() => {
        return JSON.stringify([...document.querySelectorAll('[data-execution-panel]')].map((panel) => {
          const header = panel.querySelector('[data-slot="code-block-header"]');
          const r = header?.getBoundingClientRect();
          const cs = header ? getComputedStyle(header) : null;
          return {
            bg: cs?.backgroundColor,
            display: cs?.display,
            height: r?.height,
            width: r?.width,
            overflow: cs ? `${cs.overflowX}/${cs.overflowY}` : null,
            position: cs?.position,
            clipPath: cs?.clipPath,
            text: header?.textContent?.slice(0, 24),
            childCount: header?.childElementCount,
          };
        }));
      });
      console.log('hdrdiag:', hdrdiag);
      // scrollproof: natural viewport capture with exec-1 in view
      await page.locator('[data-execution-panel]').first().scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await page.screenshot({ path: '/tmp/soc-scrollproof.png' });
    }
    await page.close();
  }
}
await browser.close();
console.log('done');
