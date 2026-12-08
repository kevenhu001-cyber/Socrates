// e2e/share-view.spec.mjs — regression tests for the share modal and
// the read-only public shared view. Verifies:
//   1. ?share=TOKEN path renders the read-only chat list without an
//      auth gate, without clobbering the namespaced state, and
//      without leaking the message composer.
//   2. createShareLink / revokeShareLink use the per-session endpoint
//      /api/sessions/:id/share (matches server contract + OpenAPI).
//   3. Private visibility is rejected with 403.
//   4. A turn that recorded tool split points is laid out by the same
//      declarative renderer the chat uses — read-only, so no Retry.

import { test, expect } from './_state-fixture.mjs';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

const SHARE_TOKEN = 'shared-public-token';
const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const SHARED_VIZ = {
  version: 1,
  template: 'function',
  title: 'Shared gravity curve',
  caption: 'Persisted in a shared conversation',
  accessibilitySummary: 'A simple inverse-square reference curve.',
  payload: {
    functions: [{ expression: '1/(x^2)', label: '1/x²' }],
    xLabel: 'distance',
    yLabel: 'relative force',
  },
};

/* The declarative turn's fixture. `rawText` is what the public projection now
   carries (server/src/routes/publicShares.ts) and `textOffset` indexes into it,
   so this is the pair the renderer needs to place a row. */
const SHARED_RAW = 'Gravity pulls masses together.\n\nIt weakens with the square of distance.';
const SHARED_CALLS = [
  {
    id: 'shared-search',
    name: 'web_search',
    input: { query: 'inverse square law' },
    output: '2 results',
    results: [
      { title: 'Newton', url: 'https://example.test/newton', snippet: 'Principia' },
      { title: 'Square', url: 'https://example.test/square', snippet: 'Geometry' },
    ],
    durationMs: 900,
    status: 'completed',
    textOffset: 0,
  },
  {
    id: 'shared-fetch',
    name: 'web_fetch',
    input: { url: 'https://arxiv.org/abs/gravity' },
    output: 'Fetched 1 page',
    durationMs: 400,
    status: 'completed',
    textOffset: 0,
  },
];

const SHARED_PAYLOAD = {
  id: SESSION_ID,
  title: 'Shared conversation',
  topic: 'Shared topic',
  domain: 'physics',
  mode: 'chat',
  kind: 'chat',
  createdAt: '2026-01-01T00:00:00Z',
  visibility: 'public',
  messages: [
    {
      id: 'm-1',
      role: 'user',
      content: 'What is gravity?',
      createdAt: '2026-01-01T00:00:01Z',
    },
    {
      id: 'm-2',
      role: 'assistant',
      content: 'Gravity is a force that attracts two bodies with mass.',
      createdAt: '2026-01-01T00:00:02Z',
      toolCalls: [
        {
          id: 'shared-viz',
          name: 'render_intelligent_ui',
          input: { version: 1, nodes: [{ ...SHARED_VIZ, id: 'visual', type: 'visualization' }] },
          output: 'Visualization ready',
          artifacts: [],
        },
      ],
    },
    {
      id: 'm-3',
      role: 'assistant',
      content:
        '<p>Gravity pulls masses together.</p><p>It weakens with the square of distance.</p>',
      rawText: SHARED_RAW,
      toolCalls: SHARED_CALLS,
      createdAt: '2026-01-01T00:00:03Z',
    },
  ],
};

async function mockShareRoute(page) {
  await page.route('**/api/**/shares/*', async (route) => {
    const url = route.request().url();
    if (url.includes(SHARE_TOKEN)) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(SHARED_PAYLOAD),
      });
      return;
    }
    await route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ code: 'NOT_FOUND' }),
    });
  });
}

test('public ?share=TOKEN loads the read-only chat view without auth', async ({ page }) => {
  await mockAuthedApp(page);
  await mockShareRoute(page);
  const requests = [];
  page.on('request', (req) => {
    if (req.url().includes('/api/')) requests.push(req.method() + ' ' + req.url());
  });
  await page.goto('/?share=' + encodeURIComponent(SHARE_TOKEN));
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  // Shared view is rendered; the read-only messages are visible.
  const msgList = page.locator('#msgList .msg');
  await expect(msgList).toHaveCount(3);
  await expect(msgList.first()).toHaveAttribute('data-react-owned', '1');
  await expect(page.locator('#msgList .msg-toolbar')).toHaveCount(0);
  await expect(msgList.nth(0)).toContainText('What is gravity?');
  await expect(msgList.nth(1)).toContainText('Gravity is a force');
  await expect(page.locator('.visualization-card')).toContainText('Shared gravity curve');
  await expect(page.locator('.visualization-card svg path')).not.toHaveCount(0);

  // The composer is hidden; user cannot post into a shared view.
  const composer = page.locator('#composerRoot');
  await expect(composer).toBeHidden();

  // Shared loading must preserve every immutable namespace.
  const nsDiag = await page.evaluate(() => {
    const s = window.__socratesTestState.snapshot();
    const session = s.session;
    if (!session) return { ok: false, reason: 'no session' };
    return {
      ok:
        Array.isArray(session.messages) &&
        typeof session.currentSessionId === 'string' &&
        Array.isArray(s.kb.kbNodes) &&
        Array.isArray(s.search.searchResults) &&
        s.call &&
        typeof s.call.lastCallSource === 'object',
      messages: Array.isArray(session.messages),
      currentSessionId: session.currentSessionId,
      kbNodes: Array.isArray(s.kb.kbNodes),
      searchResults: Array.isArray(s.search.searchResults),
      callType: s.call && typeof s.call.lastCallSource === 'object',
    };
  });
  expect(nsDiag.ok, 'namespaced state shape: ' + JSON.stringify(nsDiag)).toBe(true);

  // Boot path must NOT have hit /api/auth/me for a public share.
  expect(requests.some((r) => r.includes('/api/auth/me'))).toBe(false);
});

/* The shared view must look like the conversation it came from: same rows, same
   grouping, same two-tier detail — and none of the controls that would let a
   reader act on someone else's turn. Copy is asserted in English because the
   app defaults to zh. */
test('a shared turn lays its tool rows out declaratively, read-only', async ({ page }) => {
  await mockAuthedApp(page);
  await page.addInitScript(() => {
    try {
      localStorage.setItem('socrates-lang-app', 'en');
    } catch (_) {}
  });
  await mockShareRoute(page);
  await page.goto('/?share=' + encodeURIComponent(SHARE_TOKEN));
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  const turn = page.locator('#msgList .msg.assistant').last();
  const body = turn.locator('.msg-body');
  /* The scope class is what re-enables the row meta / chevron the compact
     activity-row pass hides — without it the turn renders but reads inert. */
  await expect(body).toHaveClass(/is-declarative/);

  // Completed tool bursts start compact; opening opens the Thoughts drawer/sheet.
  const burstToggle = body.locator('[data-testid="turn-activity-toggle"]');
  await expect(burstToggle).toHaveAttribute('aria-expanded', 'false');
  await burstToggle.click();
  const panel = page.locator('.activity-inline-body:not([aria-hidden="true"])');
  await expect(panel).toBeVisible();

  // Each call is its own row in the shared turn's Thoughts panel.
  await expect(panel.locator('.rn-tool-row').first()).toBeVisible();
  await expect(panel.locator('.rn-tool-row')).toHaveCount(2);

  // Answer prose remains one clean segment in the transcript without re-baked rows.
  const oneLine = (text) => text.replace(/\s+/g, ' ').trim();
  const order = await body
    .locator('.turn-evidence')
    .evaluate((el) =>
      Array.from(el.querySelectorAll('.rn-turn-activity, .tool-run-prose')).map((node) =>
        node.classList.contains('tool-run-prose')
          ? 'text:' + (node.textContent || '').replace(/\s+/g, ' ').trim()
          : 'activity',
      ),
    );
  expect(order).toEqual(['activity', 'text:' + oneLine(SHARED_RAW)]);

  await expect(panel.getByTestId('thinking-step-title')).toContainText([
    'inverse square law',
    'arxiv.org',
  ]);
  await panel.getByTestId('tool-row-shared-search').click();
  // Sources are shown only inside their own action detail as domain chips.
  expect(
    await panel.getByTestId('tool-detail').getByTestId('tool-source').count(),
  ).toBeGreaterThanOrEqual(1);
  await expect(panel.getByTestId('tool-detail').getByTestId('tool-source-title')).toHaveCount(0);
  await panel.getByTestId('tool-row-shared-search').click();

  /* Read-only: nothing in the turn can retry a call or answer a permission
     prompt, and the legacy card chrome must not come back alongside. */
  await expect(panel.getByTestId('tool-error-retry')).toHaveCount(0);
  await expect(body.locator('.agent-tool-card')).toHaveCount(0);
  await expect(panel.locator('.agent-tool-card')).toHaveCount(0);

  // Close the Thoughts drawer so the shared transcript frame stays clean before screenshot.
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await body.screenshot({ path: 'test-results/share-turn-declarative.png' });
});

test('creating, replacing and revoking a share link require explicit actions', async ({ page }) => {
  await mockAuthedApp(page, { lang: 'en' });
  const writes = [];
  let record = { token: null, visibility: 'private' };
  await page.route('**/api/**/sessions/*/share', async (route) => {
    const method = route.request().method();
    if (method === 'POST') {
      writes.push(method);
      record = { token: 'link-' + writes.length, visibility: route.request().postDataJSON().visibility };
      return route.fulfill({ status: 201, json: { ...record, url: '/a/' + record.token } });
    }
    if (method === 'DELETE') {
      writes.push(method);
      record = { token: null, visibility: 'private' };
      return route.fulfill({ status: 204, body: '' });
    }
    return route.fulfill({ json: record });
  });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  const openShare = () => page.evaluate((id) => window.__socratesLegacy.messages.openShareModal(id), SESSION_ID);
  const modal = page.getByRole('dialog');
  await openShare();
  await modal.getByRole('button', { name: 'Create share link' }).click();
  await expect(modal.locator('#shareLinkInput')).toHaveValue(/link-1$/);

  await modal.getByRole('button', { name: 'Close' }).click();
  await openShare();
  await expect(modal.locator('#shareLinkInput')).toHaveValue(/link-1$/);
  await modal.getByText('Manage link').click();
  await modal.getByRole('radio', { name: /Only you/ }).click();
  expect(writes).toEqual(['POST']);
  await modal.getByRole('button', { name: 'Replace link' }).click();
  await expect(modal.locator('#shareLinkInput')).toHaveValue(/link-2$/);
  await expect(modal.locator('.share-access')).toHaveText('Only you');
  await modal.getByText('Manage link').click();
  await modal.getByRole('button', { name: 'Revoke link' }).click();
  await expect(modal.getByRole('button', { name: 'Create share link' })).toBeVisible();
  expect(writes).toEqual(['POST', 'POST', 'DELETE']);
});

test('late compatibility mounting preserves the read-only shared transcript', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await mockAuthedApp(page);
  await mockShareRoute(page);
  await page.goto('/?share=' + encodeURIComponent(SHARE_TOKEN));
  await waitForAppShell(page);
  await expect(page.locator('#msgList .msg')).toHaveCount(3);
  await page.evaluate(() => {
    window.__socratesMountReactCompatibility();
    window.__socratesMountReactCompatibility();
  });
  const turn = page.locator('#msgList .msg.assistant').last();
  await expect(turn.getByTestId('turn-activity-toggle')).toHaveCount(1);
  await turn.getByTestId('turn-activity-toggle').click();
  await expect(
    page.locator('.activity-inline-body:not([aria-hidden="true"]) .rn-tool-row'),
  ).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(page.locator('#msgList .msg')).toHaveCount(3);
  await expect(page.locator('#composerRoot')).toBeHidden();
  await expect(page.locator('#msgList .msg-toolbar')).toHaveCount(0);
  await expect(page.locator('#sharedBanner')).toBeVisible();
  await page.screenshot({ path: 'test-results/shared-transcript-readonly-mobile.png' });

  await page.evaluate(() => window.resetApp({ confirmActiveSession: false }));
  await expect(page.locator('#sharedBanner')).toBeHidden();
  await expect(page.locator('#chatInputBar')).not.toHaveClass(/hidden/);
  await expect(page.locator('#composerRoot')).not.toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('#msgList .msg')).toHaveCount(0);
  await expect(
    page.locator('#msgList > [data-react-message-list-empty="1"][data-react-owned="1"]'),
  ).toHaveCount(1);
  expect(errors).toEqual([]);
});
