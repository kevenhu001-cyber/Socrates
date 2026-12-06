// e2e/tool-output-lifecycle.spec.mjs — tool OUTPUT visibility and lifecycle.
//
// The tool-run specs cover rows and prose order; the visualization specs cover
// a single chart. This file covers the seam the two never met: a chart or file
// that belongs to a call inside a multi-call run. The run's open/closed state
// may hide arguments and stdout, but never an output — and history restore must
// land in the same host React already rendered instead of mounting a twin.
//
// Fixtures put the calls at the same textOffset so they fold into ONE run. In
// RN-2 the run's rows live in the turn's collapsible activity timeline
// (`.rn-turn-activity`, a 「Used N tools」 group); its outputs must stay in the
// transcript, never inside that collapsed surface.
//
// Charts are observed by e2e/_viz-probe.mjs (a MutationObserver over
// `.visualization-card`) where mount counts matter; the invalid-spec and
// mobile-overflow cases use the real renderer too, but assert layout.

import { test, expect } from './_state-fixture.mjs';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';
import { installVizProbe, readVizProbe } from './_viz-probe.mjs';

const SESSION_ID = '66666666-6666-4666-8666-666666666666';
const RAW = 'Lead paragraph.';

/* 1×1 transparent PNG for the artifact route. */
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

function vizSpec(title) {
  return {
    version: 1,
    template: 'function',
    title,
    caption: 'A probe chart',
    accessibilitySummary: 'The graph of y equals x squared.',
    payload: {
      functions: [{ expression: 'x^2', label: 'y = x²' }],
      xLabel: 'x',
      yLabel: 'y',
    },
  };
}

const BAD_SPEC = {
  version: 1,
  template: 'pie',
  title: 'Broken pie',
  caption: 'Missing series',
  accessibilitySummary: 'A pie with no data.',
  payload: { categories: [], series: [{ data: null }] },
};

const SEARCH_RESULTS = [
  { title: 'Alpha', url: 'https://example.test/alpha' },
  { title: 'Beta', url: 'https://example.test/beta' },
];

function searchCall(id, query) {
  return {
    id,
    name: 'web_search',
    input: { query },
    output: '2 results',
    results: SEARCH_RESULTS,
    durationMs: 900,
    status: 'completed',
    textOffset: 0,
  };
}

function vizCall(id, title) {
  const spec = vizSpec(title);
  return {
    id,
    name: 'render_intelligent_ui',
    input: { version: 1, nodes: [{ ...spec, id: 'visual', type: 'visualization' }] },
    output: 'Visualization ready',
    visualizations: [{ ...spec, nodeId: 'visual', index: 0 }],
    durationMs: 400,
    status: 'completed',
    textOffset: 0,
  };
}

function userMessage() {
  return { id: 'lifecycle-user', role: 'user', rawText: 'Draw it', html: '<p>Draw it</p>' };
}

function assistantMessage(toolCalls, rawText = RAW) {
  return {
    id: 'lifecycle-assistant',
    role: 'assistant',
    rawText,
    // Deliberately stale: the declarative renderer must never read this.
    html: '<p>stale snapshot</p>',
    toolCalls,
  };
}

/**
 * Boot the mocked app, stub the artifact endpoint and the session read, then
 * load a fixture through the real `loadSession`. The probe (when enabled) is
 * installed before the messages land so every mount is recorded.
 */
async function openAssistantFixture(page, messages, options = {}) {
  const sessionId = options.sessionId || SESSION_ID;
  await mockAuthedApp(page);
  await page.route('**/api/files/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'image/png',
      body: PNG_1PX,
    }),
  );
  await page.route(new RegExp('/api/(?:v2/)?sessions/' + sessionId + '(?:\\?.*)?$'), (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id: sessionId,
        topic: 'Tool output lifecycle',
        title: 'Tool output lifecycle',
        domain: 'math',
        mode: 'chat',
        kind: 'chat',
        phase: 'chat',
        messages,
        kbNodes: [],
        mistakes: [],
      }),
    }),
  );
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  if (options.probe !== false) await installVizProbe(page);
  if (options.beforeLoadSession) await options.beforeLoadSession(page);
  await page.waitForFunction(() => typeof window.loadSession === 'function', null, {
    timeout: 15_000,
  });
  await page.evaluate((id) => window.loadSession(id), sessionId);
  return page.locator('#msgList .msg.assistant').last().locator('.msg-body');
}

async function recordLegacyArtifactAppender(page) {
  await page.evaluate(() => {
    const postRender = window.__socratesLegacy?.postRender;
    if (!postRender) throw new Error('legacy post-render bridge is not ready');
    window.__legacyArtifactAppenderPresent = typeof postRender.appendInlineArtifact === 'function';
  });
}

async function expectFullWidthOutput(body, output) {
  const bodyWidth = await body.evaluate((element) => {
    const style = getComputedStyle(element);
    return element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  });
  const host = output.locator(
    'xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " tool-inline-attachments ")][1]',
  );
  await expect
    .poll(async () => (await host.boundingBox())?.width ?? 0)
    .toBeGreaterThanOrEqual(bodyWidth - 2);
  // A small inset is fine; a fixed narrow column is not.
  expect((await output.boundingBox()).width).toBeGreaterThanOrEqual(bodyWidth * 0.88);
}

/* ── visibility under a collapsed run ─────────────────────────────────── */

test('a settled visualization beside visible tool activities stays on screen', async ({ page }) => {
  const body = await openAssistantFixture(page, [
    userMessage(),
    assistantMessage([searchCall('search-1', 'parabola'), vizCall('viz-1', 'Probe parabola')]),
  ]);

  await expect(body.getByTestId('turn-activity-toggle')).toBeVisible();
  await body.getByTestId('turn-activity-toggle').click();
  const panel = page.locator('.activity-inline-body:not([aria-hidden="true"])');
  await expect(panel.locator('.rn-tool-row')).toHaveCount(2);
  await expect(panel.getByTestId('tool-row-search-1')).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Escape');

  const card = body.locator('.visualization-card');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Probe parabola');
  // The chart is not buried inside the collapsed activity (nor inside the
  // tool group whose shape changes as members settle).
  await expect(body.locator('.rn-tool-row .visualization-card')).toHaveCount(0);

  const probe = await readVizProbe(page);
  expect(probe.created).toHaveLength(1);
  expect(probe.created[0].cardId).toMatch(/^openui-/);
  expect(probe.created[0].hostConnected).toBe(true);
  expect(probe.removed).toEqual([]);

  /* Visual contract: the collapsed run shows its chart below the summary. */
  await body.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await body.screenshot({ path: 'test-results/tool-output-collapsed.png' });
});

test('opening a mobile tool detail does not move or duplicate call outputs', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const code = {
    id: 'code-1',
    name: 'code_interpreter',
    input: { code: 'plot(x, y)' },
    output: 'saved plot.png',
    artifacts: [{ id: 'file-1', mimeType: 'image/png', name: 'plot.png' }],
    durationMs: 500,
    status: 'completed',
    textOffset: 0,
  };
  const body = await openAssistantFixture(page, [
    userMessage(),
    assistantMessage([
      searchCall('search-1', 'curve'),
      vizCall('viz-a', 'Probe A'),
      code,
      vizCall('viz-b', 'Probe B'),
    ]),
  ]);

  const charts = body.locator('.visualization-card');
  await expect(charts).toHaveCount(2);
  await expect(charts.nth(0)).toContainText('Probe A');
  await expect(charts.nth(1)).toContainText('Probe B');
  await expect(body.locator('.exec-artifact')).toHaveCount(0);

  await body.getByTestId('turn-activity-toggle').click();
  const panel = page.locator('.activity-inline-body:not([aria-hidden="true"])');
  const group = panel.getByTestId('tool-group-search-1');
  if (await group.count()) await group.click();
  await panel.locator('[data-testid="tool-row-search-1"]').click();
  /* The detail opens inside Thoughts; outputs in the transcript stay untouched. */
  const sheet = panel.locator('[data-testid="tool-detail"]');
  await expect(sheet).toBeVisible();
  await expect(page.locator('[data-tool-run-sheet="1"]')).toHaveCount(0);
  await expect(charts).toHaveCount(2);
  await expect(body.locator('.exec-artifact')).toHaveCount(0);
  await expect(panel.locator('.rn-tool-row :is(.visualization-card, .exec-artifact)')).toHaveCount(
    0,
  );
  await expect(sheet.locator('.visualization-card, .exec-artifact')).toHaveCount(0);

  const probe = await readVizProbe(page);
  expect(probe.created).toHaveLength(2);
  for (const mount of probe.created) expect(mount.cardId).toMatch(/^openui-/);
  expect(probe.removed).toEqual([]);
});

test('a generated image stays hidden until assistant prose references it', async ({ page }) => {
  const code = {
    id: 'code-1',
    name: 'code_interpreter',
    input: { code: 'plt.plot(x, y)' },
    output: 'saved plot.png',
    artifacts: [{ id: 'file-1', mimeType: 'image/png', name: 'plot.png' }],
    durationMs: 1200,
    status: 'completed',
    textOffset: 0,
  };
  const body = await openAssistantFixture(page, [
    userMessage(),
    assistantMessage([code, vizCall('viz-1', 'Probe scatter')]),
  ]);

  await body.getByTestId('turn-activity-toggle').click();
  await expect(
    page.locator('.activity-inline-body:not([aria-hidden="true"]) .rn-tool-row'),
  ).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(body.locator('.visualization-card')).toBeVisible();
  await expect(body.locator('.exec-artifact, .exec-artifact-image')).toHaveCount(0);
  await expect(body.locator('.rn-tool-row .visualization-card')).toHaveCount(0);
});

test('an explicit markdown reference renders the generated image in assistant prose', async ({
  page,
}) => {
  const code = {
    id: 'code-1',
    name: 'code_interpreter',
    input: { code: 'plt.plot(x, y)' },
    output: 'saved plot.png',
    artifacts: [{ id: 'file-1', mimeType: 'image/png', name: 'plot.png' }],
    durationMs: 1200,
    status: 'completed',
    textOffset: 0,
  };
  const body = await openAssistantFixture(page, [
    userMessage(),
    assistantMessage(
      [code],
      'The trend is clearer in the plot.\n\n![Generated plot](/api/files/file-1/raw)',
    ),
  ]);

  const image = body.locator('.tool-run-prose img[src="/api/files/file-1/raw"]');
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute('alt', 'Generated plot');
  await expect(body.locator('.tool-inline-attachments .exec-artifact-image')).toHaveCount(0);
});

test('two visualizations in one run mount once each, in call order', async ({ page }) => {
  const body = await openAssistantFixture(page, [
    userMessage(),
    assistantMessage([vizCall('viz-a', 'Probe A'), vizCall('viz-b', 'Probe B')]),
  ]);

  const cards = body.locator('.visualization-card');
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0)).toContainText('Probe A');
  await expect(cards.nth(1)).toContainText('Probe B');
  await expect(body.locator('.rn-turn-activity .visualization-card')).toHaveCount(0);

  const probe = await readVizProbe(page);
  expect(probe.created).toHaveLength(2);
  for (const mount of probe.created) expect(mount.cardId).toMatch(/^openui-/);
  expect(probe.removed).toEqual([]);
});

test('visualization mount safely handles CSS-special tool-call ids', async ({ page }) => {
  const callId = 'viz"]provider';
  const body = await openAssistantFixture(page, [
    userMessage(),
    assistantMessage([vizCall(callId, 'Escaped provider id')]),
  ]);

  const card = body.locator('.visualization-card');
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('Escaped provider id');
});

/* ── live transition ──────────────────────────────────────────────────── */

test('a visualization stays visible across the running → result transition', async ({ page }) => {
  await page.addInitScript(() => {
    const nativeFetch = window.fetch.bind(window);
    const encoder = new TextEncoder();
    const frame = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    let push = null;
    window.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input && input.url ? input.url : '';
      if (!url.includes('/chat/stream')) return nativeFetch(input, init);
      const stream = new ReadableStream({
        start(controller) {
          push = (text) => controller.enqueue(encoder.encode(text));
          window.__outPushFrame = (event, data) => push(frame(event, data));
          window.__outText = (content) =>
            push('data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\n');
          window.__outFinish = () => {
            push('data: [DONE]\n\n');
            controller.close();
          };
        },
      });
      return Promise.resolve(
        new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        }),
      );
    };
  });
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await installVizProbe(page);
  await page.evaluate(() => {
    const sessionId = '77777777-7777-4777-8777-777777777777';
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__socratesTestState.patch({ session: { currentSessionId: sessionId } });
    window.__socratesTestState.patch({
      session: {
        messages: [
          { clientId: 'lifecycle-live-user', role: 'user', rawText: 'Run both', html: null },
        ],
      },
    });
    window.__testActivateMainView('chatView');
    window.__turnPromise = window.askChatTurn('Run both');
  });
  await page.waitForFunction(() => typeof window.__outPushFrame === 'function', null, {
    timeout: 15_000,
  });

  await page.evaluate(() =>
    window.__outPushFrame('tool_use', [
      { id: 'search-1', name: 'web_search', input: { query: 'parabola' } },
    ]),
  );
  await page.evaluate(
    (results) =>
      window.__outPushFrame('tool_result', {
        id: 'search-1',
        ok: true,
        status: 'completed',
        output: '2 results',
        results,
        durationMs: 100,
      }),
    SEARCH_RESULTS,
  );

  /* Complete arguments alone do not authorize mounting a chart; wait for
     the accepted result. */
  const spec = vizSpec('Probe transition');
  await page.evaluate(
    (input) =>
      window.__outPushFrame('tool_use', [
        {
          id: 'viz-1',
          name: 'render_intelligent_ui',
          input: { version: 1, nodes: [{ ...input, id: 'visual', type: 'visualization' }] },
        },
      ]),
    spec,
  );
  const message = page.locator('.msg.assistant').last();
  // The activity disclosure is the only progress chrome until the server
  // accepts the UI. Never mount speculative attachments or error cards.
  await message.getByTestId('turn-activity-toggle').click();
  const panel = page.locator('.activity-inline-body:not([aria-hidden="true"])');
  await expect(panel.locator('.rn-tool-row[data-tcid="viz-1"]')).toHaveAttribute(
    'data-state',
    'running',
  );
  await expect(message.locator('[data-tool-anchor="viz-1"]')).toHaveCount(0);
  await expect(message.locator('.viz-state-skeleton')).toHaveCount(0);

  await page.evaluate(
    (visualization) =>
      window.__outPushFrame('tool_result', {
        id: 'viz-1',
        ok: true,
        status: 'completed',
        output: 'Visualization ready',
        visualization,
        durationMs: 100,
      }),
    spec,
  );

  await expect(panel.locator('.rn-tool-row[data-tcid="viz-1"]')).toHaveAttribute(
    'data-state',
    'done',
  );
  await page.keyboard.press('Escape');
  const card = message.locator('.visualization-card').last();
  await expect(card).toBeVisible();
  await expect(card).toContainText('Probe transition');
  await expect(message.locator('.rn-tool-row .visualization-card')).toHaveCount(0);
  await expect(message.locator('.visualization-card')).toHaveCount(1);

  /* Only the accepted chart should have mounted, once. */
  const probe = await readVizProbe(page);
  expect(probe.created).toHaveLength(1);
  expect(probe.created[0].cardId).toMatch(/^openui-/);
  expect(probe.removed).toEqual([]);
  expect(probe.disposeCalls.every((call) => call.cardIds.length === 0)).toBe(true);

  await page.evaluate(() => {
    window.__outText('All done.');
    window.__outFinish();
  });
});

/* ── stability and history ────────────────────────────────────────────── */

test('expanding and collapsing a tool ten times never remounts its chart', async ({ page }) => {
  const body = await openAssistantFixture(page, [
    userMessage(),
    assistantMessage([searchCall('search-1', 'parabola'), vizCall('viz-1', 'Probe stable')]),
  ]);
  const card = body.locator('.visualization-card');
  await expect(card).toBeVisible();
  const handle = await card.elementHandle();

  /* RN-2: a call opens its detail in place; repeated disclosure must not
     remount the chart that lives outside the row. */
  await body.getByTestId('turn-activity-toggle').click();
  const summary = page.locator(
    '.activity-inline-body:not([aria-hidden="true"]) [data-testid="tool-row-search-1"]',
  );
  for (let i = 0; i < 10; i++) {
    await summary.click();
    await expect(summary).toHaveAttribute('aria-expanded', i % 2 === 0 ? 'true' : 'false');
  }
  await summary.click();
  await expect(page.locator('[data-testid="tool-detail"]')).toBeVisible();
  await summary.click();
  await expect(page.locator('[data-testid="tool-detail"]')).toHaveCount(0);
  await page.keyboard.press('Escape');

  const sameNode = await page.evaluate((el) => {
    const now = document.querySelector('.visualization-card');
    return !!now && now === el && now.isConnected;
  }, handle);
  expect(sameNode).toBe(true);

  const probe = await readVizProbe(page);
  expect(probe.created).toHaveLength(1);
  expect(probe.removed).toEqual([]);
  expect(probe.disposeCalls.every((call) => call.cardIds.length === 0)).toBe(true);
});

test('history restore reuses the declarative host instead of mounting a second card', async ({
  page,
}) => {
  const body = await openAssistantFixture(page, [
    userMessage(),
    assistantMessage([searchCall('search-1', 'parabola'), vizCall('viz-1', 'Probe restored')]),
  ]);

  await body.getByTestId('turn-activity-toggle').click();
  const panel = page.locator('.activity-inline-body:not([aria-hidden="true"])');
  await expect(panel.locator('.rn-tool-row[data-tcid="search-1"]')).toHaveAttribute(
    'data-state',
    'done',
  );
  await expect(panel.locator('.rn-tool-row[data-tcid="viz-1"]')).toHaveAttribute(
    'data-state',
    'done',
  );
  await page.keyboard.press('Escape');
  await expect(body.locator('.visualization-card')).toHaveCount(1);
  await expect(body.locator('.tool-inline-attachments')).toHaveCount(1);
  await expect(body.locator('.agent-tool-card')).toHaveCount(0);

  const probe = await readVizProbe(page);
  expect(probe.created).toHaveLength(1);
  expect(probe.removed).toEqual([]);
  expect(probe.disposeCalls.every((call) => call.cardIds.length === 0)).toBe(true);
});

test('a call persisted with the outputs protocol renders the same', async ({ page }) => {
  /* The writer will eventually persist `outputs[]` instead of the legacy
     `visualization` / `artifacts` fields. Inputs stay legacy-free on purpose
     so only the protocol path can produce the card. */
  const protocolSpec = vizSpec('Probe protocol');
  const code = {
    id: 'code-proto',
    name: 'code_interpreter',
    input: { code: 'plot()' },
    output: 'saved',
    durationMs: 10,
    status: 'completed',
    textOffset: 0,
    outputs: [
      { kind: 'artifact', fileId: 'file-proto', mimeType: 'image/png', name: 'proto.png' },
      { kind: 'text', stream: 'stdout', text: 'done' },
    ],
  };
  const viz = {
    id: 'viz-proto',
    name: 'render_intelligent_ui',
    input: {
      version: 1,
      nodes: [{ ...{ note: 'protocol only' }, id: 'visual', type: 'visualization' }],
    },
    output: 'Visualization ready',
    durationMs: 10,
    status: 'completed',
    textOffset: 0,
    outputs: [{ kind: 'visualization', spec: protocolSpec }],
  };
  const body = await openAssistantFixture(page, [userMessage(), assistantMessage([code, viz])]);

  const card = body.locator('.visualization-card');
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('Probe protocol');
  await expect(body.locator('.exec-artifact-image')).toHaveCount(0);

  const probe = await readVizProbe(page);
  expect(probe.created).toHaveLength(1);
  expect(probe.created[0].cardId).toBe('viz-proto');
});

test('HTML artifacts render in React with a sandboxed preview action', async ({ page }) => {
  const artifact = {
    id: 'html-call',
    name: 'code_interpreter',
    input: { code: 'write report' },
    output: 'saved report.html',
    durationMs: 10,
    status: 'completed',
    textOffset: 0,
    outputs: [
      { kind: 'artifact', fileId: 'html-report', mimeType: 'text/html', name: 'report.html' },
    ],
  };
  const body = await openAssistantFixture(page, [userMessage(), assistantMessage([artifact])], {
    beforeLoadSession: recordLegacyArtifactAppender,
  });

  const frame = body.locator('.exec-artifact-html-frame');
  await expect(frame).toHaveCount(1);
  await expect(frame).toHaveAttribute('src', '/api/files/html-report/raw');
  await expect(frame).toHaveAttribute('title', 'report.html');
  await expect(frame).toHaveAttribute(
    'sandbox',
    'allow-scripts allow-forms allow-modals allow-popups',
  );
  await expect(body.locator('[data-artifact-id="html-report"]')).toHaveCount(1);
  await expect(body.locator('.exec-artifact > :first-child')).toContainText('report.html');
  await expect(body.locator('.exec-artifact')).toHaveCSS('border-top-width', '1px');
  await expectFullWidthOutput(body, frame);
  expect((await frame.boundingBox()).height).toBeGreaterThanOrEqual(320);
  await body.locator('.exec-artifact-open').click();
  const detail = page.locator('[data-detail-owner="artifact"]');
  await expect(detail).toBeVisible();
  const download = detail.getByRole('link', { name: 'Download report.html' });
  await expect(download).toHaveAttribute('download', 'report.html');
  await expect(download).toHaveAttribute('href', /\/api\/files\/html-report\/raw$/);
  await expect(detail.getByRole('button', { name: 'Close artifact preview' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(detail).toBeHidden();
  await expect(body.locator('.exec-artifact-open')).toBeFocused();
  expect(await page.evaluate(() => window.__legacyArtifactAppenderPresent)).toBe(false);
});

test('download artifacts use a React-owned link for legacy saved calls', async ({ page }) => {
  const artifact = {
    id: 'csv-call',
    name: 'code_interpreter',
    input: { code: 'write csv' },
    output: 'saved summary.csv',
    artifacts: [{ id: 'summary-file', mimeType: 'text/csv', name: 'summary.csv' }],
    durationMs: 10,
    status: 'completed',
    textOffset: 0,
  };
  const body = await openAssistantFixture(page, [userMessage(), assistantMessage([artifact])], {
    beforeLoadSession: recordLegacyArtifactAppender,
  });

  const link = body.locator('.exec-artifact-link');
  await expect(link).toHaveCount(1);
  await expect(link).toHaveAttribute('data-artifact-id', 'summary-file');
  await expect(link).toHaveAttribute('href', '/api/files/summary-file/raw');
  await expect(link).toHaveAttribute('download', '');
  await expect(link.locator('.exec-artifact-file-icon')).toBeVisible();
  await expect(link.locator('.exec-artifact-download-icon')).toBeVisible();
  await expect(link.locator('.exec-artifact-file-name')).toBeVisible();
  await expectFullWidthOutput(body, link);
  await expect(link).toHaveAccessibleName('Download summary.csv');
  await expect(link).toHaveCSS('text-decoration-line', 'none');
  await expect(link.locator('.exec-artifact-file-name')).toHaveText('summary.csv');
  await expect(link.locator('.exec-artifact-file-description')).toHaveText('CSV');
  expect(await page.evaluate(() => window.__legacyArtifactAppenderPresent)).toBe(false);
});

test('a missing download shows a local error and retries its availability check', async ({
  page,
}) => {
  let headAttempts = 0;
  const artifact = {
    id: 'broken-call',
    name: 'code_interpreter',
    input: { code: 'write pdf' },
    output: 'saved report.pdf',
    durationMs: 10,
    status: 'completed',
    textOffset: 0,
    outputs: [
      { kind: 'artifact', fileId: 'retry-file', mimeType: 'application/pdf', name: 'report.pdf' },
    ],
  };
  const body = await openAssistantFixture(page, [userMessage(), assistantMessage([artifact])], {
    beforeLoadSession: async () => {
      await page.route('**/api/files/retry-file/raw', (route) => {
        if (route.request().method() !== 'HEAD') {
          return route.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.4' });
        }
        headAttempts += 1;
        return route.fulfill({ status: headAttempts === 1 ? 404 : 200, body: '' });
      });
    },
  });

  const error = body.locator('.artifact-error');
  await expect(error).toBeVisible();
  await expect(error.getByRole('status')).toContainText('report.pdf');
  await expect(error.getByRole('status')).toContainText('This file is temporarily unavailable.');
  await error.getByRole('button', { name: 'Retry' }).click();
  await expect.poll(() => headAttempts).toBe(2);
  await expect(error).toHaveCount(0);
  await expect(body.locator('.exec-artifact-link')).toHaveAttribute(
    'data-artifact-id',
    'retry-file',
  );
});

/* ── real renderer cases ──────────────────────────────────────────────── */

test('visible activities with a real chart do not overflow a 390px viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const body = await openAssistantFixture(
    page,
    [
      userMessage(),
      assistantMessage([searchCall('search-1', 'parabola'), vizCall('viz-1', 'Real parabola')]),
    ],
    {
      probe: false,
      beforeLoadSession: () =>
        page.evaluate(() => {
          const bridge = window.__socratesLegacy.postRender;
          const mount = bridge.mountVisualization;
          const loading = new Promise((resolve) => {
            window.__releaseChartRenderer = resolve;
          });
          bridge.mountVisualization = async (...args) => {
            await loading;
            return mount(...args);
          };
        }),
    },
  );

  const skeleton = body.locator('.viz-state-skeleton');
  let placeholderBox;
  try {
    await expect(skeleton).toBeVisible();
    await expect(skeleton).toHaveCSS('border-top-width', '1px');
    await expect(body.getByText('Real parabola', { exact: true })).toHaveCount(1);
    placeholderBox = await skeleton.boundingBox();
  } finally {
    await page.evaluate(() => window.__releaseChartRenderer());
  }
  const card = body.locator('.visualization-card');
  await expect(card).toBeVisible();
  await expect(card).toHaveCSS('border-top-width', '1px');
  await expect(body.getByText('A probe chart', { exact: true })).toHaveCount(1);
  await expect(card.locator('svg path')).not.toHaveCount(0);
  const cardBox = await card.boundingBox();
  expect(Math.abs(placeholderBox.height - cardBox.height)).toBeLessThanOrEqual(2);
  await expectFullWidthOutput(body, card);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
});

test('a broken spec falls back alone and does not take the turn down', async ({ page }) => {
  const bad = {
    id: 'bad-viz',
    name: 'render_intelligent_ui',
    input: { version: 1, nodes: [{ ...BAD_SPEC, id: 'visual', type: 'visualization' }] },
    output: 'Visualization ready',
    visualizations: [{ ...BAD_SPEC, nodeId: 'visual', index: 0 }],
    durationMs: 10,
    status: 'completed',
    textOffset: 0,
  };
  const body = await openAssistantFixture(
    page,
    [userMessage(), assistantMessage([bad, vizCall('viz-good', 'Probe good')])],
    { probe: false },
  );

  await expect(body.locator('.visualization-card')).toHaveCount(2);
  await expect(body.locator('.visualization-fallback')).toHaveCount(1);
  const good = body.locator('.visualization-card').filter({ hasText: 'Probe good' });
  await expect(good).toBeVisible();
  await expect(good.locator('svg path')).not.toHaveCount(0);
  await expect(body.locator('.tool-run-prose')).toContainText('Lead paragraph.');
});

test('a rejected visualization shows the tool error without mounting its input spec', async ({
  page,
}) => {
  const rejected = {
    id: 'bad-viz',
    name: 'render_intelligent_ui',
    input: { version: 1, nodes: [{ ...BAD_SPEC, id: 'visual', type: 'visualization' }] },
    output: 'Invalid visualization spec',
    isError: true,
    status: 'failed',
    textOffset: 0,
  };
  const body = await openAssistantFixture(page, [userMessage(), assistantMessage([rejected])]);
  await body.getByTestId('turn-activity-toggle').click();
  await expect(
    page.locator(
      '.activity-inline-body:not([aria-hidden="true"]) .rn-tool-row[data-tcid="bad-viz"]',
    ),
  ).toHaveAttribute('data-error', '1');
  await page.keyboard.press('Escape');
  await expect(body.locator('.visualization-card')).toHaveCount(0);
});

/* ── teardown and renderer retry ──────────────────────────────────────── */

const SECOND_SESSION_ID = '99999999-9999-4999-8999-999999999999';

test('switching sessions disposes the mounted renderer', async ({ page }) => {
  const body = await openAssistantFixture(page, [
    userMessage(),
    assistantMessage([searchCall('search-1', 'parabola'), vizCall('viz-1', 'Probe dispose')]),
  ]);
  await expect(body.locator('.visualization-card')).toHaveCount(1);

  await page.route(
    new RegExp('/api/(?:v2/)?sessions/' + SECOND_SESSION_ID + '(?:\\?.*)?$'),
    (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: SECOND_SESSION_ID,
          topic: 'Empty',
          title: 'Empty',
          domain: 'math',
          mode: 'chat',
          kind: 'chat',
          phase: 'chat',
          messages: [],
          kbNodes: [],
          mistakes: [],
        }),
      }),
  );
  await page.evaluate((id) => window.loadSession(id), SECOND_SESSION_ID);

  await expect(page.locator('#msgList .visualization-card')).toHaveCount(0);
  await expect
    .poll(async () => {
      const probe = await readVizProbe(page);
      return probe.disposedCards.length > 0 || probe.disposeCalls.length > 0;
    })
    .toBe(true);
});

test('a failed GeoGebra load is retried locally instead of replaying the rejection', async ({
  page,
}) => {
  let scriptRequests = 0;
  await page.route('**/deployggb.js', (route) => {
    scriptRequests += 1;
    return route.abort();
  });
  const geoSpec = {
    version: 1,
    template: 'math_construction',
    title: 'Geo probe',
    caption: 'A construction',
    accessibilitySummary: 'A right triangle construction.',
    payload: { appName: 'geometry', commands: ['A=(0,0)', 'B=(2,0)'] },
  };
  const geo = {
    id: 'geo-1',
    name: 'render_intelligent_ui',
    input: { version: 1, nodes: [{ ...geoSpec, id: 'visual', type: 'visualization' }] },
    output: 'Visualization ready',
    visualizations: [{ ...geoSpec, nodeId: 'visual', index: 0 }],
    durationMs: 10,
    status: 'completed',
    textOffset: 0,
  };
  const body = await openAssistantFixture(page, [userMessage(), assistantMessage([geo])], {
    probe: false,
  });

  const fallback = body.locator('.visualization-fallback');
  await expect(fallback).toBeVisible();
  expect(scriptRequests).toBe(1);

  /* The card's own Retry must re-request the CDN script. Before the cache
     reset it replayed the cached rejection, so the request count stayed 1
     and the button could never recover. */
  await fallback.locator('[data-viz-fallback="retry"]').click();
  await expect.poll(() => scriptRequests, { timeout: 10_000 }).toBe(2);
  await expect(body.locator('.visualization-fallback')).toBeVisible();
});
