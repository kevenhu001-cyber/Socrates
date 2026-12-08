import { test, expect } from './_state-fixture.mjs';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';
import {
  completeFrame,
  expectNoGlobalError,
  prepareChatWorkbench,
  textFrame,
} from './_chat-workbench.mjs';
import { openSecondaryDestination, publishChatRuntime } from './_lib.mjs';

for (const fixture of [
  {
    name: 'desktop-light',
    viewport: { width: 1280, height: 800 },
    mode: 'light',
    lang: 'en',
    retry: 'Try again',
    status: 'basic editor',
  },
  {
    name: 'phone-dark-zh',
    viewport: { width: 390, height: 844 },
    mode: 'dark',
    lang: 'zh',
    retry: '重试',
    status: '简易编辑器',
  },
]) {
  test(`a failed composer chunk recovers locally without reloading (${fixture.name})`, async ({
    page,
  }) => {
    const graph = JSON.parse(
      readFileSync(resolve(import.meta.dirname, '../dist/.vite/entry-graph.json'), 'utf8'),
    );
    const composer = graph.modules.find(
      (entry) => entry.id === 'src/react/composer-input/index.ts',
    );
    expect(composer, 'the editor must remain a lazy module').toBeTruthy();
    await page.setViewportSize(fixture.viewport);
    await mockAuthedApp(page, { lang: fixture.lang });
    await page.addInitScript((mode) => localStorage.setItem('socrates-theme', mode), fixture.mode);
    let blocked = true;
    let failures = 0;
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.route(`**/${composer.chunk}*`, (route) => {
      if (blocked) {
        failures++;
        return route.abort('failed');
      }
      return route.continue();
    });
    await page.goto('/');
    await waitForAppShell(page);
    const notice = page.locator('#composerInputWrap [data-mount-recovery="composer-shell"]');
    await expect(notice).toBeVisible();
    await expect(notice.getByRole('status')).toContainText(fixture.status);
    const retryButton = notice.getByRole('button', { name: fixture.retry, exact: true });
    await expect(retryButton).toHaveAttribute('type', 'button');
    await expect(page.locator('#sidebarNav')).toBeAttached();
    const topBarControl = fixture.lang === 'zh' ? '#sidebarOpenBtn' : '#topModeChat';
    await expect(page.locator(topBarControl)).toBeVisible();
    expect(failures).toBeGreaterThan(0);
    await retryButton.focus();
    await expect(retryButton).toBeFocused();
    await page.screenshot({
      path: 'test-results/composer-load-recovery-' + encodeURIComponent(fixture.name) + '.png',
    });

    const bootId = await page.evaluate(() => {
      document.documentElement.dataset.recoveryBoot = 'original';
      return performance.timeOrigin;
    });
    const fallback = page.locator('[data-basic-composer]');
    await fallback.fill('Draft typed during network failure');
    blocked = false;
    if (fixture.lang === 'zh') await page.evaluate(() => window.dispatchEvent(new Event('online')));
    else await retryButton.click();
    await expect(page.locator('#composerRoot .rich-composer-editor').first()).toBeVisible();
    await expect(notice).toHaveCount(0);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(bootId);
    await expect(page.locator('html')).toHaveAttribute('data-recovery-boot', 'original');
    const editor = page.locator('#composerRoot .rich-composer-editor').first();
    await expect(editor).toHaveText('Draft typed during network failure');
    await editor.fill('Draft after recovery');
    await page.evaluate(() => window.__socratesMountReactCompatibility());
    await expect(editor).toHaveText('Draft after recovery');
    await expect(page.locator('#composerRoot')).toHaveCount(1);
    expect(pageErrors).toEqual([]);
  });
}

test('a failed transcript chunk recovers stored messages without changing the composer draft', async ({
  page,
}) => {
  const graph = JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../dist/.vite/entry-graph.json'), 'utf8'),
  );
  const transcript = graph.modules.find(
    (entry) => entry.id === 'src/react/message-list/MessageList.tsx',
  );
  expect(graph.chunks.find((chunk) => chunk.file === transcript.chunk).eager).toBe(false);
  let blocked = true;
  await page.route(`**/${transcript.chunk}*`, (route) =>
    blocked ? route.abort('failed') : route.continue(),
  );
  // This scenario intentionally blocks the transcript; the shared helper
  // otherwise waits for the very messages whose renderer cannot load yet.
  await prepareChatWorkbench(page, { messages: [] });
  await page.evaluate(() =>
    window.__socratesTestState.patch({
      session: {
        messages: [
          {
            id: 'recovery-answer',
            role: 'assistant',
            rawText: 'Preserved answer',
            text: 'Preserved answer',
          },
        ],
      },
    }),
  );
  await publishChatRuntime(page, { type: 'state-synced', reason: 'recovery-fixture' });
  const notice = page.locator('#msgList [data-mount-recovery="msg-list"]');
  await expect(notice).toBeVisible();
  const editor = page.locator('#composerRoot .rich-composer-editor').first();
  await editor.fill('Unsent draft');
  const bootId = await page.evaluate(() => performance.timeOrigin);
  blocked = false;
  await notice.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(notice).toHaveCount(0);
  await expect(page.locator('#msgList')).toContainText('Preserved answer');
  await expect(editor).toHaveText('Unsent draft');
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(bootId);
  await expectNoGlobalError(page);
});

test('a failed navigation chunk remains locally retryable while the composer boots', async ({
  page,
}) => {
  const graph = JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../dist/.vite/entry-graph.json'), 'utf8'),
  );
  const navigation = graph.modules.find((entry) => entry.id === 'src/react/sidebar/SidebarNav.tsx');
  let blocked = true;
  await mockAuthedApp(page);
  await page.route(`**/${navigation.chunk}*`, (route) =>
    blocked ? route.abort('failed') : route.continue(),
  );
  await page.goto('/');
  const editor = page.locator('#composerRoot .rich-composer-editor').first();
  await expect(editor).toBeVisible();
  await editor.fill('Draft while navigation is unavailable');
  const notice = page.locator('#sidebarNav [data-mount-recovery="sidebar-nav"]');
  await expect(notice).toBeVisible();
  await expect(notice).toHaveCount(1);
  blocked = false;
  await notice.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(page.locator('#navLibrary')).toBeVisible();
  await expect(notice).toHaveCount(0);
  await expect(editor).toHaveText('Draft while navigation is unavailable');
  await expect(page.locator('#__socrates_global_err_banner')).toHaveCount(0);
});

test('a transient composer fetch failure retries before showing recovery UI', async ({ page }) => {
  const graph = JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../dist/.vite/entry-graph.json'), 'utf8'),
  );
  const composer = graph.modules.find((entry) => entry.id === 'src/react/composer-input/index.ts');
  await mockAuthedApp(page);
  let requests = 0;
  await page.route(`**/${composer.chunk}*`, (route) =>
    ++requests === 1 ? route.abort('failed') : route.continue(),
  );
  await page.goto('/');
  await expect(page.locator('#composerRoot .rich-composer-editor').first()).toBeVisible();
  expect(requests).toBeGreaterThan(1);
  await expect(page.locator('[data-mount-recovery="composer-shell"]')).toHaveCount(0);
});

test('a failed top bar dependency recovers before mounting its controls', async ({ page }) => {
  const graph = JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../dist/.vite/entry-graph.json'), 'utf8'),
  );
  const dependency = graph.modules.find(
    (entry) => entry.id === 'src/react/sidebar-chrome/useMobileViewport.ts',
  );
  const checks = [];
  await mockAuthedApp(page);
  await page.route(`**/${dependency.chunk}*`, (route) => {
    if (route.request().resourceType() === 'fetch') {
      checks.push(route.request().url());
      if (checks.length === 1) return route.abort('failed');
    }
    return route.continue();
  });
  await page.goto('/');
  await waitForAppShell(page);
  await expect(page.locator('#topBar #topModeChat')).toBeVisible();
  await expect(page.locator('[data-mount-recovery="top-bar"]')).toHaveCount(0);
  expect(checks.length).toBeGreaterThan(1);
  await expectNoGlobalError(page);
});

test('a transient streaming module failure still sends the message once', async ({ page }) => {
  const graph = JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../dist/.vite/entry-graph.json'), 'utf8'),
  );
  const streaming = graph.modules.find((entry) => entry.id === 'src/chat/turn/streaming.ts');
  let failed = false;
  await page.route(`**/${streaming.chunk}*`, (route) => {
    if (failed) return route.continue();
    failed = true;
    return route.abort('failed');
  });
  await prepareChatWorkbench(page);
  let sends = 0;
  const answer = 'Answer after the streaming module recovered';
  await page.route(/\/api\/(?:v2\/)?chat\/stream(?:\?|$)/, (route) => {
    sends++;
    return route.fulfill({
      contentType: 'text/event-stream',
      body: textFrame(answer) + completeFrame(),
    });
  });
  await page
    .locator('#composerRoot .rich-composer-editor')
    .fill('Send through a transient failure');
  await page.locator('#composerPrimaryBtn').click();
  await expect(page.locator('#msgList .msg.assistant')).toContainText(answer);
  expect(failed).toBe(true);
  expect(sends).toBe(1);
  await expectNoGlobalError(page);
});

test('a temporary editor dependency failure preserves typing and recovers in place', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockAuthedApp(page);
  const { promise, resolve } = Promise.withResolvers();
  const requestTypes = [];
  await page.route('**/assets/vendor-editor-*.js', async (route) => {
    requestTypes.push(route.request().resourceType());
    if (requestTypes.length === 1) return route.abort('failed');
    await promise;
    return route.continue();
  });
  const draft = 'Typing while the rich editor reconnects';
  try {
    await page.goto('/');
    const fallback = page.locator('[data-basic-composer]');
    await expect(fallback).toBeVisible();
    await fallback.fill(draft);
    expect(requestTypes[0]).toBe('fetch');
  } finally {
    resolve();
  }
  await expect(page.locator('#composerRoot .rich-composer-editor')).toHaveText(draft);
  await expect(page.locator('[data-basic-composer]')).toHaveCount(0);
  await expect(page.locator('[data-mount-recovery="composer-shell"]')).toHaveCount(0);
  expect(requestTypes.filter((type) => type === 'fetch').length).toBeGreaterThan(1);
  await expectNoGlobalError(page);
});

test('a failed static editor dependency can recover in a fresh document with its draft', async ({
  page,
}) => {
  const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const session = {
    id,
    title: 'Editor recovery fixture',
    kind: 'chat',
    mode: 'chat',
    phase: 'chat',
    messages: [],
  };
  await mockAuthedApp(page, { sessions: { sessions: [session] } });
  await page.route(new RegExp(`/api/(?:v2/)?sessions/${id}(?:\\?|$)`), (route) =>
    route.fulfill({ json: session }),
  );
  let blocked = true;
  await page.route('**/assets/vendor-editor-*.js', (route) =>
    blocked && route.request().resourceType() === 'script'
      ? route.abort('failed')
      : route.continue(),
  );
  await page.goto(`/?chat=${id}`);
  await expect(page.locator('#chatView')).toBeVisible();
  const notice = page.locator('[data-mount-recovery="composer-shell"]');
  await expect(notice).toBeVisible();
  const draft = '中文草稿，刷新后应当保留。';
  await page.locator('[data-basic-composer]').fill(draft);
  const originalBoot = await page.evaluate(() => performance.timeOrigin);

  // The old document has cached a rejected static dependency. Giving just
  // the outer dynamic import a new URL cannot clear that dependency.
  blocked = false;
  const retry = notice.getByRole('button', { name: 'Try again', exact: true });
  await retry.click();
  await expect(retry).toBeEnabled();
  await expect(page.locator('[data-basic-composer]')).toHaveValue(draft);

  const navigation = page.waitForEvent('framenavigated', (frame) => frame === page.mainFrame());
  await notice.getByRole('button', { name: 'Reload page and keep draft' }).click();
  await navigation;
  const editor = page.locator('#composerRoot .rich-composer-editor').first();
  await expect(editor).toHaveText(draft);
  await expect(notice).toHaveCount(0);
  expect(await page.evaluate(() => performance.timeOrigin)).not.toBe(originalBoot);
  await expectNoGlobalError(page);
  await page.screenshot({ path: 'test-results/composer-reload-restored-draft.png' });
  await page.reload();
  await expect(editor).toBeVisible();
  await expect(editor).toBeEmpty();
});

test('a transient plugin dependency failure recovers without reloading or losing the draft', async ({
  page,
}) => {
  const graph = JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../dist/.vite/entry-graph.json'), 'utf8'),
  );
  const dependency = graph.modules.find((entry) => entry.id === 'src/react/ui/v3/checkbox.tsx');
  expect(dependency).toBeDefined();
  expect(graph.chunks.find((chunk) => chunk.file === dependency.chunk).eager).toBe(false);

  let requests = 0;
  await page.route(`**/${dependency.chunk}*`, (route) => {
    requests++;
    if (requests === 1) return route.abort('failed');
    return route.continue();
  });
  await mockAuthedApp(page);
  await page.goto('/');
  await waitForAppShell(page);
  const navigation = await page.evaluate(() => performance.timeOrigin);
  const editor = page.locator('#composerRoot .rich-composer-editor');
  await editor.fill('Draft stays when a workspace dependency fails');

  await openSecondaryDestination(page, 'plugins');
  await expect(page.locator('#pluginsPanel .plugin-directory')).toBeVisible();
  await expect(page.locator('#pluginsPanel [data-page-status="error"]')).toHaveCount(0);
  expect(requests).toBeGreaterThan(1);

  await page.goBack();
  await expect(editor).toBeVisible();
  await expect(editor).toContainText('Draft stays when a workspace dependency fails');
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(navigation);
  await expectNoGlobalError(page);
});
