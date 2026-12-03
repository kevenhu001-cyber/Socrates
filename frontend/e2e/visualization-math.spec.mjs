import { test, expect } from './_state-fixture.mjs';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

async function show(page, template, payload) {
  const spec = {
    version: 1,
    template,
    title: '$E=mc^2$',
    accessibilitySummary: 'Formula regression',
    payload,
  };
  await mockAuthedApp(page);
  await page.route('**/api/**/chat/stream', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: [
        'event: tool_use\ndata: ' +
          JSON.stringify([
            {
              id: 'math',
              name: 'render_intelligent_ui',
              input: { version: 1, nodes: [{ ...spec, id: 'visual', type: 'visualization' }] },
            },
          ]) +
          '\n\n',
        'event: tool_result\ndata: ' +
          JSON.stringify({
            id: 'math',
            name: 'render_intelligent_ui',
            ok: true,
            status: 'completed',
            visualizations: [{ ...spec, nodeId: 'visual', index: 0 }],
            output: 'Ready',
          }) +
          '\n\n',
        'data: [DONE]\n\n',
      ].join(''),
    }),
  );
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.evaluate(async () => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__socratesTestState.patch({
      session: { currentSessionId: '99999999-9999-4999-8999-999999999999' },
    });
    window.__socratesTestState.patch({
      session: { messages: [{ clientId: 'u', role: 'user', rawText: 'draw', html: null }] },
    });
    window.__testActivateMainView('chatView');
    await window.askChatTurn('draw');
  });
  const card = page.locator('.visualization-card').last();
  await expect(card).toBeVisible();
  // The interactive result owns its promoted title. The chart must not
  // display a second title, but the visible one must still typeset the math.
  const surface = page.locator('.intui-surface-shell').filter({ has: card });
  const title = surface.locator('.intui-surface-title .katex');
  await expect(title).toBeVisible();
  await expect(title.locator('annotation')).toHaveText('E=mc^2');
  await expect(card.locator('h3 .katex')).toBeHidden();
  return card;
}

test('SVG chart formula labels are typeset', async ({ page }) => {
  const card = await show(page, 'bar', {
    categories: ['$ct$', '$xy$'],
    series: [{ name: 'n', data: [2, 3] }],
  });
  await expect(card.locator('svg foreignObject .katex').first()).toBeVisible();
  await expect(card.locator('svg foreignObject .katex annotation').first()).toHaveText('ct');
  // Shape animation must preserve formula DOM rather than rebuilding every label.
  const stable = await card
    .locator('svg foreignObject')
    .first()
    .evaluate(async (overlay) => {
      const svg = overlay.closest('svg');
      const shape = svg.querySelector('path');
      for (let i = 0; i < 12; i++) {
        shape?.setAttribute('transform', `translate(${i / 10},0)`);
        await new Promise(requestAnimationFrame);
      }
      return overlay.isConnected;
    });
  expect(stable).toBe(true);
  await card.screenshot({ path: 'test-results/visualization-math-chart.png' });
});

test('sandbox formulas rerender after local calculation without replacing controls', async ({
  page,
}) => {
  const card = await show(page, 'interactive_simulation', {
    source:
      '<button id="inc">Increment</button><p id="product">\\vec{v}</p><p id="result">$x^2=4$</p><svg width="300" height="60"><text id="axis" x="12" y="30"><tspan>$x</tspan><tspan>^2$</tspan></text></svg><script>let x=2;document.getElementById("inc").onclick=()=>{x++;document.getElementById("result").textContent="$x^2="+(x*x)+"$";document.getElementById("axis").textContent="$x^2$"}</script>',
  });
  const frame = card.frameLocator('iframe');
  await expect(frame.locator('#product math')).toBeVisible();
  await expect(frame.locator('svg foreignObject math annotation')).toHaveText('x^2');
  await expect(frame.locator('#result math')).toBeVisible();
  await frame.locator('#inc').click();
  await expect(frame.locator('#result math')).toBeVisible();
  await expect(frame.locator('#result')).toContainText('9');
  await frame.locator('#inc').click();
  await expect(frame.locator('#result')).toContainText('16');
  await expect(frame.locator('#result math')).toBeVisible();
  await expect(frame.locator('svg foreignObject math annotation')).toHaveText('x^2');
  await card.screenshot({ path: 'test-results/visualization-math-simulation.png' });
});

test('static SVG illustrations typeset LaTeX in their native renderer', async ({ page }) => {
  const card = await show(page, 'svg_illustration', {
    source:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 160"><text x="30" y="80" font-size="24">$\\frac{a}{b}$</text></svg>',
  });
  await expect(card.locator('svg foreignObject')).toHaveCount(1);
  await expect(card.locator('svg foreignObject .katex')).toBeVisible();
  const label = card.locator('svg text');
  expect(await label.evaluate((node) => getComputedStyle(node).fill)).toBe(
    await card.evaluate((node) => getComputedStyle(node).color),
  );
  await card.screenshot({ path: 'test-results/visualization-math-illustration.png' });
});

test('Mermaid formula labels retain long expressions and absolute-value bars', async ({ page }) => {
  const formula = '\\[\\frac{|x|+x^2+x^3+x^4+x^5+x^6+x^7+x^8}{\\sqrt{1+x^2}}\\]';
  const card = await show(page, 'flowchart', {
    nodes: [{ id: 'formula', label: formula }],
    edges: [],
  });
  await expect(card.locator('.visualization-fallback')).toHaveCount(0);
  const math = card.locator('svg foreignObject .katex').first();
  await expect(math).toBeVisible();
  await expect(math.locator('annotation')).toHaveText(formula.slice(2, -2));
  await card.screenshot({ path: 'test-results/visualization-mermaid-formula.png' });
});

test('sandbox math queue drains beyond its in-flight limit', async ({ page }) => {
  const labels = Array.from({ length: 220 }, (_, i) => `<p>$ct=${i}$</p>`).join('');
  const card = await show(page, 'interactive_simulation', { source: labels });
  await expect(card.frameLocator('iframe').locator('p math')).toHaveCount(220);
});

test('Plotly labels have one math owner across a theme redraw', async ({ page }) => {
  const card = await show(page, 'paper_chart', {
    categories: ['A', 'B'],
    xLabel: '$ct$',
    series: [{ name: 'Counts', kind: 'bar', data: [3, 4] }],
  });
  const formula = card.locator('svg foreignObject .katex annotation');
  await expect(formula).toHaveCount(1);
  await expect(formula).toHaveText('ct');
  await page.evaluate(() => {
    const root = document.documentElement;
    root.setAttribute('data-mode', root.getAttribute('data-mode') === 'dark' ? 'light' : 'dark');
  });
  await expect(formula).toHaveCount(1);
  await expect(formula).toHaveText('ct');
  await card.screenshot({ path: 'test-results/visualization-math-plotly.png' });
});
