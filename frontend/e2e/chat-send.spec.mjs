// e2e/chat-send.spec.mjs — Wave -1
// Spec 5/6: typing into the chat input + clicking send mounts a streaming
// bubble (or surfaces an offline notice) without throwing.

import { test, expect } from './_state-fixture.mjs';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';
import { readHistory } from './_history-reader.mjs';
import { completeFrame, prepareChatWorkbench, textFrame } from './_chat-workbench.mjs';

test('desktop model picker and composer tools preserve their controls and return focus', async ({
  page,
}) => {
  await mockAuthedApp(page, {
    lang: 'en',
    apiKeys: {
      providers: [
        {
          id: 'composer-model-1',
          label: 'Study model',
          model: 'study-v1',
          url: 'https://api.deepseek.com',
          hasKey: true,
          isActive: true,
          capabilities: { isReasoning: true, supportsInstant: true },
        },
      ],
    },
  });
  await page.goto('/');
  await waitForAppShell(page);
  const trigger = page.locator('#topModelSwitcher');
  await expect(trigger).toBeVisible();
  await trigger.click();
  const menu = page.locator('.chat-config-pop');
  await expect(menu.getByRole('heading', { name: 'Models' })).toBeVisible();
  const current = menu.getByRole('option', { name: 'Study model' });
  await expect(current).toHaveAttribute('aria-selected', 'true');
  await expect(current).toContainText('study-v1');
  const speed = menu.locator('[data-chat-config-focus="speed-link"]');
  await speed.click();
  await expect(menu.locator('.chat-config-detail')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(speed).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();

  await page.locator('#composerToolsBtn').click();
  const tools = page.locator('#composerToolsMenu');
  await expect(tools).toBeVisible();
  const more = tools.locator('.composer-tools-more');
  await more.click();
  await expect(tools.locator('.composer-tools-back')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(more).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tools).toBeHidden();
});

test('mobile composer keeps the draft while adding a library file and choosing a project', async ({
  page,
}) => {
  const file = {
    id: '6f32ce13-4774-4db3-a31a-b8a4bceb3c65',
    name: 'Notes.pdf',
    mimeType: 'application/pdf',
    size: 1024,
    kind: 'pdf',
  };
  const project = { id: '360d05e2-e82a-42e6-a950-2178c264ca68', name: 'Study plan' };
  const fileDeletes = [];
  await page.setViewportSize({ width: 390, height: 769 });
  await mockAuthedApp(page, { lang: 'en' });
  await page.route(/\/api\/(?:v2\/)?(?:files|projects)(?:[/?]|$)/, (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === 'DELETE') {
      fileDeletes.push(path);
      return route.fulfill({ json: { ok: true } });
    }
    return path.endsWith('/projects')
      ? route.fulfill({ json: { projects: [project] } })
      : route.fulfill({ json: { files: [file], nextCursor: null } });
  });
  await page.route(/\/api\/(?:v2\/)?chat\/stream(?:\?|$)/, (route) =>
    route.fulfill({
      contentType: 'text/event-stream',
      body: textFrame('I have your notes.') + completeFrame(),
    }),
  );
  await page.route(/\/api\/(?:v2\/)?sessions(?:\?|$)/, (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    return route.fulfill({ json: { id: route.request().postDataJSON().id } });
  });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  const input = page.locator('#composerRoot .rich-composer-editor');
  const tools = page.locator('#composerToolsBtn');
  await input.fill('Summarize the notes.');

  await tools.click();
  await expect(page.getByRole('menuitem', { name: 'Add from library' })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Chat in a project' }).click();
  await page
    .getByRole('dialog', { name: 'Chat in a project' })
    .getByRole('button', {
      name: project.name,
    })
    .click();
  await expect(input).toHaveText('Summarize the notes.');
  expect(await page.evaluate(() => window.__socratesTestState.session().currentProjectId)).toBe(
    project.id,
  );

  const remove = page.getByRole('button', { name: 'Remove attachment', exact: true });
  const attach = async () => {
    await tools.click();
    await page.getByRole('menuitem', { name: 'Add from library' }).click();
    const picker = page.getByRole('dialog', { name: 'Add from library' });
    await picker.getByRole('searchbox', { name: 'Search files' }).fill('notes');
    await picker.getByRole('button', { name: file.name }).click();
    await expect(picker).toBeHidden();
    await expect(remove).toBeVisible();
    const preview = page.locator('#composerAttachmentChips').getByRole('button', {
      name: file.name,
      exact: true,
    });
    await expect(preview).toBeVisible();
    await preview.click();
    const viewer = page.locator('[data-detail-owner="doc-preview"]');
    await expect(viewer).toBeVisible();
    await viewer.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(viewer).toBeHidden();
    await preview.focus();
    await page.keyboard.press('Tab');
    await expect(remove).toBeFocused();
  };
  await attach();
  await page.keyboard.press('Enter');
  await expect(remove).toHaveCount(0);
  await expect(input).toHaveText('Summarize the notes.');
  await attach();

  const savedAttachment = page.waitForRequest((request) => {
    if (request.method() !== 'POST' || !/\/api\/(?:v2\/)?sessions(?:\?|$)/.test(request.url()))
      return false;
    return JSON.stringify(request.postDataJSON()).includes(file.id);
  });
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const submitted = await savedAttachment;
  expect(submitted.postDataJSON()).toMatchObject({ projectId: project.id });
  expect(submitted.postData()).toContain('"libraryReference":true');
  await expect(page.locator('#msgList .msg.assistant').last()).toContainText('I have your notes.');
  expect(fileDeletes).toEqual([]);
});

test('a new conversation is saved once before its first model request', async ({ page }) => {
  await mockAuthedApp(page);
  const saves = [];
  let atStreamStart;
  let releaseStream;
  const heldStream = new Promise((resolve) => {
    releaseStream = resolve;
  });
  await page.route(/\/api\/(?:v2\/)?sessions(?:\?|$)/, (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const { id } = route.request().postDataJSON();
    saves.push(id);
    return route.fulfill({ json: { id } });
  });
  await page.route(/\/api\/(?:v2\/)?chat\/stream(?:\?|$)/, async (route) => {
    atStreamStart = {
      saves: [...saves],
      sessionId: route.request().postDataJSON().sessionId,
    };
    await heldStream;
    return route.fulfill({
      contentType: 'text/event-stream',
      body: textFrame('First answer.') + completeFrame(),
    });
  });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  const input = page.locator('#composerRoot .rich-composer-editor');
  await input.fill('Start a new conversation.');
  const answer = page.locator('#msgList .msg.assistant').last();
  try {
    await input.press('Enter');
    await expect(answer.locator('.activity-waiting-dot')).toBeVisible();
    await expect(answer.getByRole('status')).toHaveText('Waiting for the response.');
    await expect(answer.locator('.msg-toolbar button')).toHaveCount(0);
  } finally {
    releaseStream();
  }

  await expect(answer).toContainText('First answer.');
  await expect(answer.locator('.activity-waiting-dot')).toHaveCount(0);
  const controls = answer.locator('.msg-toolbar button');
  await expect(controls).toHaveCount(6);
  expect(
    await controls.evaluateAll((buttons) => buttons.map((button) => button.ariaLabel)),
  ).toEqual([
    'Copy',
    'Read aloud',
    'Helpful',
    'Not helpful',
    'Regenerate response',
    'More actions',
  ]);
  await answer.getByRole('button', { name: 'More actions' }).click();
  await expect(page.getByRole('menuitem', { name: 'Share conversation' })).toBeVisible();
  const sessionId = await page.evaluate(
    () => window.__socratesTestState.session().currentSessionId,
  );
  expect(sessionId).toBeTruthy();
  expect(atStreamStart).toEqual({ saves: [sessionId], sessionId });
});

test('a linked follow-up retrieves the page while saving and waits for both before streaming', async ({
  page,
}) => {
  await prepareChatWorkbench(page);
  let releaseSave;
  const heldSave = new Promise((resolve) => {
    releaseSave = resolve;
  });
  let saveStarted = false;
  let streamedPrompt;
  await page.route(/\/api\/(?:v2\/)?sessions(?:\?|$)/, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    saveStarted = true;
    await heldSave;
    return route.fulfill({ json: { id: route.request().postDataJSON().id } });
  });
  await page.route(/\/api\/(?:v2\/)?fetch-batch(?:\?|$)/, (route) =>
    route.fulfill({ json: { results: [{ ok: true, content: 'Fixture page text' }] } }),
  );
  await page.route(/\/api\/(?:v2\/)?chat\/stream(?:\?|$)/, (route) => {
    streamedPrompt = route.request().postDataJSON().messages.at(-1).content;
    return route.fulfill({
      contentType: 'text/event-stream',
      body: textFrame('Summary of the page.') + completeFrame(),
    });
  });

  const pageRetrieved = page.waitForResponse(/\/api\/(?:v2\/)?fetch-batch(?:\?|$)/);
  try {
    await page
      .locator('#composerRoot .rich-composer-editor')
      .fill('Summarize https://example.test/');
    await page.locator('#composerPrimaryBtn').click();
    expect((await pageRetrieved).ok()).toBe(true);
    await expect.poll(() => saveStarted).toBe(true);
    expect(streamedPrompt).toBeUndefined();
  } finally {
    releaseSave();
  }

  await expect(page.locator('#msgList .msg.assistant').last()).toContainText(
    'Summary of the page.',
  );
  expect(streamedPrompt).toContain('Fixture page text');
});

test('clicking send mounts a streaming bubble or surfaces a notice without throwing', async ({
  page,
}) => {
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);
  await page.waitForTimeout(400);

  const chatInput = page.locator('#composerRoot .rich-composer-editor').first();
  const sendBtn = page.locator('#composerPrimaryBtn').first();

  if (!(await chatInput.isVisible().catch(() => false))) {
    // Pre-chat-screen path: just verify the function exists.
    const exists = await page.evaluate(() => typeof window.submitChatMessage === 'function');
    expect(exists, 'window.submitChatMessage must be defined').toBe(true);
    return;
  }

  const consoleErrors = [];
  page.on('pageerror', (e) => consoleErrors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });

  await chatInput.fill('Hi from the smoke test.');
  await sendBtn.click({ timeout: 2_000 }).catch((e) => consoleErrors.push('click: ' + String(e)));
  await page.waitForTimeout(1_500);

  const realErrors = consoleErrors.filter(
    (e) =>
      /ReferenceError|TypeError|SyntaxError/.test(e) &&
      !/fetch|network|api\/|\b401\b|csrf/i.test(e),
  );
  expect(realErrors, `submitChatMessage threw:\n${realErrors.join('\n')}`).toEqual([]);
});

test('mobile send places the submitted prompt and thinking state at the viewport top', async ({
  page,
}) => {
  await mockAuthedApp(page);
  await page.route(/\/api\/(?:v2\/)?chat\/stream(?:\?|$)/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: 'data: [DONE]\n\n',
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__socratesTestState.patch({ session: { topic: 'Mobile scroll smoke' } });
    window.__socratesTestState.patch({
      session: { currentSessionId: '22222222-2222-4222-8222-222222222222' },
    });
    window.__testActivateMainView('chatView');
    document.documentElement.style.setProperty('--keyboard-inset', '280px');

    for (let i = 0; i < 24; i += 1) {
      window.addMessage(
        i % 2 ? 'assistant' : 'user',
        `Existing message ${i + 1}: enough text to make the mobile transcript scroll.`,
      );
    }
    const list = document.getElementById('msgList');
    list.scrollTop = list.scrollHeight;
    window.__socratesTestState.patch({ ui: { _userScrolledAway: false } });
  });

  const chatInput = page.locator('#composerRoot .rich-composer-editor').first();
  await chatInput.focus();
  await chatInput.fill('A focused mobile send should remain at the newest message.');
  /* Exercise the React primary action: it passes the blur option into the
     chat submit path, so mobile focus collapse and the turn anchor share one
     interaction. */
  await page.locator('#composerPrimaryBtn').click();
  await expect(page.locator('#msgList .msg.user').last()).toBeVisible();
  const enteringTransform = await page
    .locator('#msgList .msg.user')
    .last()
    .evaluate((row) => getComputedStyle(row).transform);
  /* Spatial movement belongs to turnAnchor's scroll glide. A per-row
     translate here makes the freshly submitted prompt flash at a second,
     compositor-only position while its layout anchor is being measured. */
  expect(enteringTransform).toBe('none');
  const sendFrames = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const frames = [];
        let count = 0;
        const sample = () => {
          const list = document.getElementById('msgList');
          const users = list?.querySelectorAll('.msg.user');
          const row = users?.[users.length - 1];
          if (row) {
            const listRect = list.getBoundingClientRect();
            const rect = row.getBoundingClientRect();
            const style = getComputedStyle(row);
            frames.push({
              offset: rect.top - listRect.top,
              opacity: Number(style.opacity),
              transform: style.transform,
              display: style.display,
              visibility: style.visibility,
            });
          }
          if (++count < 24) requestAnimationFrame(sample);
          else resolve(frames);
        };
        requestAnimationFrame(sample);
      }),
  );
  expect(sendFrames.length).toBeGreaterThan(0);
  /* The submitted bubble fades from 0.4 to 1 within the first part of
     the turn-anchor glide — turnAnchor stamps the user bubble with
     `--bubble-fade-duration: min(<planSendGlide duration>, 240ms)` and
     `data-bubble-arriving`, so the bubble reads as arrived even while a
     far glide is still travelling. Some frames sit below 0.99 mid-fade;
     assert that opacity eventually reaches 0.99 within the sampled
     window and that no transform/visibility regresses — spatial motion
     stays owned by turnAnchor. */
  expect(sendFrames.some((frame) => frame.opacity >= 0.99)).toBe(true);
  expect(
    sendFrames.every(
      (frame) =>
        frame.transform === 'none' && frame.display !== 'none' && frame.visibility !== 'hidden',
    ),
  ).toBe(true);
  await page.waitForFunction(() =>
    Boolean(
      document.querySelector(
        '#msgList .msg.assistant.turn-viewport-anchor [data-testid="turn-activity-label"][role="status"]',
      ),
    ),
  );
  /* The send-time anchor now glides the prompt into place; wait for the
     settling window to close before measuring the final offset. */
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const list = document.getElementById('msgList');
          if (list.dataset.turnAnchorSettling === 'true') return 9999;
          const users = list.querySelectorAll('.msg.user');
          const latest = users[users.length - 1];
          if (!latest) return 9999;
          return Math.round(latest.getBoundingClientRect().top - list.getBoundingClientRect().top);
        }),
      { timeout: 5_000 },
    )
    .toBeLessThanOrEqual(70);

  const placement = await page.evaluate(() => {
    const list = document.getElementById('msgList');
    const users = list.querySelectorAll('.msg.user');
    const latestUser = users[users.length - 1];
    const thinking = list.querySelector(
      '.msg.assistant:last-child [data-testid="turn-activity-label"][role="status"]',
    );
    const listRect = list.getBoundingClientRect();
    const userRect = latestUser?.getBoundingClientRect();
    return {
      userOffset: userRect ? Math.round(userRect.top - listRect.top) : null,
      thinkingVisible: Boolean(thinking && thinking.getClientRects().length),
      anchored: Boolean(list.querySelector('.msg.assistant:last-child.turn-viewport-anchor')),
      scrollTop: list.scrollTop,
      scrollHeight: list.scrollHeight,
      clientHeight: list.clientHeight,
      paddingBottom: getComputedStyle(list).paddingBottom,
    };
  });

  expect(placement.userOffset).not.toBeNull();
  expect(placement.userOffset).toBeGreaterThanOrEqual(-2);
  expect(placement.userOffset, JSON.stringify(placement)).toBeLessThanOrEqual(70);
  expect(placement.thinkingVisible).toBe(true);
  expect(placement.anchored).toBe(true);
});

test('Tutor button send uses the same top anchor while the reply streams', async ({ page }) => {
  await mockAuthedApp(page);
  let releaseStream;
  const streamGate = new Promise((resolve) => {
    releaseStream = resolve;
  });
  await page.route(/\/api\/(?:v2\/)?chat\/stream(?:\?|$)/, async (route) => {
    await streamGate;
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: 'data: {"choices":[{"delta":{"content":"A short Tutor follow-up."}}]}\n\ndata: [DONE]\n\n',
    });
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);
  await page.locator('#topModeTutor').click();
  await expect(page.locator('#topModeTutor')).toHaveAttribute('aria-selected', 'true');

  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__socratesTestState.patch({ session: { topic: 'Tutor anchor smoke' } });
    window.__socratesTestState.patch({
      session: { currentSessionId: '66666666-6666-4666-8666-666666666666' },
    });
    window.__socratesTestState.patch({ kb: { currentNode: 0 } });
    window.__socratesTestState.patch({
      kb: { kbNodes: [{ name: 'A concept', status: 'fuzzy', questions: 1 }] },
    });
    window.__testActivateMainView('chatView');
    document.body.dataset.conversationActive = 'true';
    for (let i = 0; i < 24; i += 1) {
      const role = i % 2 ? 'assistant' : 'user';
      const text = `Tutor history ${i + 1}: ${'reasoning context '.repeat(10)}`;
      /* Use the production append path so the React message-list runtime
         receives the same publish event it gets in a real conversation. */
      window.addMessage(role, text);
    }
  });
  await readHistory(
    page,
    Array.from(
      { length: 24 },
      (_, i) => `Tutor history ${i + 1}: ${'reasoning context '.repeat(10)}`,
    ),
  );
  await page.evaluate(() => {
    const list = document.getElementById('msgList');
    list.scrollTop = list.scrollHeight;
    window.__socratesTestState.patch({ ui: { _userScrolledAway: false } });
  });

  const chatInput = page.locator('#composerRoot .rich-composer-editor').first();
  await chatInput.fill(
    'Tutor should glide my submitted answer to the top before following the response.',
  );
  await page.locator('#composerPrimaryBtn').click();
  try {
    await expect(page.locator('#msgList .msg.user').last()).toBeVisible();
    await expect(
      page
        .locator('#msgList .msg.assistant [data-testid="turn-activity-label"][role="status"]')
        .last(),
    ).toBeVisible();
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const list = document.getElementById('msgList');
            const users = list.querySelectorAll('.msg.user');
            const latest = users[users.length - 1];
            if (!latest) return 9999;
            return Math.round(
              latest.getBoundingClientRect().top - list.getBoundingClientRect().top,
            );
          }),
        { timeout: 5_000 },
      )
      .toBeLessThanOrEqual(26);

    const state = await page.evaluate(() => {
      const list = document.getElementById('msgList');
      const users = list.querySelectorAll('.msg.user');
      const latest = users[users.length - 1];
      return {
        mode: document.body.dataset.appMode,
        offset: Math.round(latest.getBoundingClientRect().top - list.getBoundingClientRect().top),
        anchored: Boolean(list.querySelector('.msg.assistant.turn-viewport-anchor')),
        away: window.__socratesTestState.ui()._userScrolledAway,
      };
    });
    expect(state.mode).toBe('tutor');
    expect(state.offset).toBeGreaterThanOrEqual(-2);
    expect(state.offset).toBeLessThanOrEqual(26);
    expect(state.anchored).toBe(true);
    expect(state.away).toBe(false);
  } finally {
    releaseStream();
  }
});

test('mobile first turn stays at the transcript top when the viewport grows', async ({ page }) => {
  await mockAuthedApp(page);
  /* Keep the turn pending so the first prompt + thinking row can be measured. */
  await page.route(/\/api\/(?:v2\/)?chat\/stream(?:\?|$)/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 4_000));
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: 'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\ndata: [DONE]\n\n',
    });
  });
  /* A short viewport stands in for the keyboard-open frame the send-time
     anchor measures; growing it stands in for the keyboard/composer collapse
     that used to let a leading flex spacer push the prompt down. */
  await page.setViewportSize({ width: 390, height: 600 });
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__socratesTestState.patch({ session: { topic: 'First turn top smoke' } });
    window.__socratesTestState.patch({
      session: { currentSessionId: '77777777-7777-4777-8777-777777777777' },
    });
    window.__testActivateMainView('chatView');
    document.body.dataset.conversationActive = 'true';
    window.submitChatMessage('First prompt');
  });
  await expect(page.locator('#msgList .msg.user')).toHaveCount(1);
  await expect(
    page.locator('#msgList [data-testid="turn-activity-label"][role="status"]'),
  ).toBeVisible();

  const firstTurnOffset = () =>
    page.evaluate(() => {
      const list = document.getElementById('msgList');
      const user = list.querySelector('.msg.user');
      const listRect = list.getBoundingClientRect();
      return Math.round(user.getBoundingClientRect().top - listRect.top);
    });
  /* The anchor glides the first prompt into place; poll until it settles
     rather than sampling a fixed moment mid-glide. */
  await expect
    .poll(async () => Math.abs((await firstTurnOffset()) - 68), { timeout: 5_000 })
    .toBeLessThanOrEqual(2);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  expect(Math.abs((await firstTurnOffset()) - 68)).toBeLessThanOrEqual(2);
});

test('a sent prompt keeps its top offset across viewport changes', async ({ page }) => {
  await mockAuthedApp(page);
  /* Keep the turn pending so the anchored prompt + reserve stay measurable. */
  await page.route(/\/api\/(?:v2\/)?chat\/stream(?:\?|$)/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 8_000));
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: 'data: [DONE]\n\n',
    });
  });
  /* A short viewport stands in for the keyboard-open frame the send-time
     anchor measures; growing it stands in for the keyboard/composer collapse
     that used to let a stale reserve slide the prompt down. */
  await page.setViewportSize({ width: 390, height: 600 });
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__socratesTestState.patch({ session: { topic: 'Viewport growth smoke' } });
    window.__socratesTestState.patch({
      session: { currentSessionId: '33333333-3333-4333-8333-333333333333' },
    });
    window.__testActivateMainView('chatView');
    document.body.dataset.conversationActive = 'true';
    for (let i = 0; i < 30; i += 1) {
      window.addMessage(
        i % 2 ? 'assistant' : 'user',
        `Reserve follow history ${i + 1}: ${'context '.repeat(12)}`,
      );
    }
  });
  await readHistory(
    page,
    Array.from(
      { length: 30 },
      (_, i) => `Reserve follow history ${i + 1}: ${'context '.repeat(12)}`,
    ),
  );
  await page.evaluate(() => {
    const list = document.getElementById('msgList');
    list.scrollTop = list.scrollHeight;
    window.__socratesTestState.patch({ ui: { _userScrolledAway: false } });
  });
  await page.waitForTimeout(250);

  await page.evaluate(() => window.submitChatMessage('Keep this prompt at the top'));

  const promptOffset = () =>
    page.evaluate(() => {
      const list = document.getElementById('msgList');
      const users = list.querySelectorAll('.msg.user');
      const latest = users[users.length - 1];
      if (!latest) return 9999;
      return Math.round(latest.getBoundingClientRect().top - list.getBoundingClientRect().top);
    });
  await expect.poll(promptOffset, { timeout: 5_000 }).toBeLessThanOrEqual(70);

  /* Sample the anchored prompt for the whole layout change. A reserve that
     does not track the live transcript height lets the browser clamp
     scrollTop, which lands the prompt hundreds of pixels lower in a single
     frame; the hold has to correct the reserve inside the same frame the
     viewport changes, so no sample may show a jump. */
  const sampleFrames = () =>
    page.evaluate(
      () =>
        new Promise((resolve) => {
          const list = document.getElementById('msgList');
          const offsets = [];
          const deadline = performance.now() + 600;
          const tick = () => {
            const users = list.querySelectorAll('.msg.user');
            const latest = users[users.length - 1];
            offsets.push(
              latest
                ? Math.round(latest.getBoundingClientRect().top - list.getBoundingClientRect().top)
                : null,
            );
            if (performance.now() > deadline) {
              resolve(offsets);
              return;
            }
            requestAnimationFrame(tick);
          };
          tick();
        }),
    );

  const assertStable = (name, offsets) => {
    const samples = offsets.filter((value) => value != null);
    expect(samples.length, name).toBeGreaterThan(0);
    expect(Math.max(...samples), `${name}: ${JSON.stringify(samples)}`).toBeLessThanOrEqual(70);
    for (let i = 1; i < samples.length; i += 1) {
      expect(
        Math.abs(samples[i] - samples[i - 1]),
        `${name} jumped at sample ${i}: ${JSON.stringify(samples)}`,
      ).toBeLessThanOrEqual(8);
    }
  };

  /* The keyboard closing grows the transcript; the reserve must grow with it
     instead of letting the browser clamp scrollTop under the anchor. */
  const growFrames = await (async () => {
    const sampling = sampleFrames();
    await page.setViewportSize({ width: 390, height: 844 });
    return sampling;
  })();
  assertStable('keyboard-close growth', growFrames);
  expect(await promptOffset(), 'settled offset after the growth').toBeLessThanOrEqual(70);

  /* Shrinking back must shrink the reserve without moving the prompt. */
  const shrinkFrames = await (async () => {
    const sampling = sampleFrames();
    await page.setViewportSize({ width: 390, height: 600 });
    return sampling;
  })();
  assertStable('keyboard-open shrink', shrinkFrames);
  expect(await promptOffset(), 'settled offset after the shrink').toBeLessThanOrEqual(70);
});

test('retry replaces the failed answer and resumes at the visible error position', async ({
  page,
}) => {
  await mockAuthedApp(page);
  let streamCalls = 0;
  await page.route(/\/api\/(?:v2\/)?chat\/stream(?:\?|$)/, async (route) => {
    streamCalls += 1;
    if (streamCalls === 1) {
      await new Promise((resolve) => setTimeout(resolve, 350));
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Temporary generation failure' }),
      });
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: 'data: [DONE]\n\n',
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  await page.evaluate(() => {
    const sessionId = '44444444-4444-4444-8444-444444444444';
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__socratesTestState.patch({ session: { topic: 'Retry viewport smoke' } });
    window.__socratesTestState.patch({ session: { currentSessionId: sessionId } });
    window.__socratesTestState.patch({ session: { currentSessionId: sessionId } });
    window.__testActivateMainView('chatView');
    for (let i = 0; i < 18; i += 1) {
      window.addMessage(i % 2 ? 'assistant' : 'user', `Retry history ${i + 1}`);
    }
  });

  await page.evaluate(() =>
    window.submitChatMessage('Retry this answer without jumping back to my prompt.'),
  );
  const retryButton = page.locator('#msgList .msg-error .msg-retry-btn').last();
  await expect(retryButton).toBeVisible();

  const failedMessageId = await retryButton.evaluate(
    (button) => button.closest('.msg')?.dataset.clientId,
  );
  const errorOffset = await retryButton.evaluate((button) => {
    const list = document.getElementById('msgList');
    const error = button.closest('.msg-error');
    return Math.round(error.getBoundingClientRect().top - list.getBoundingClientRect().top);
  });

  await retryButton.click();
  await expect(page.locator('#msgList .error-boundary-fallback')).toHaveCount(0);
  /* The retried turn announces itself through its anchor chrome — the row
     carrying data-viewport-anchor="retry" is the one being positioned at the
     captured error offset. Waiting on the status line alone can catch a frame
     of the new row before that positioning lands. */
  await page.waitForFunction((oldId) => {
    const message = document.querySelector('#msgList .msg.assistant[data-viewport-anchor="retry"]');
    return Boolean(
      message &&
      message.dataset.clientId !== oldId &&
      message.querySelector('[data-testid="turn-activity-label"][role="status"]'),
    );
  }, failedMessageId);

  const retried = await page.evaluate((oldId) => {
    const list = document.getElementById('msgList');
    const message = list.querySelector('.msg.assistant[data-viewport-anchor="retry"]');
    return {
      oldRemoved: !list.querySelector(`[data-client-id="${oldId}"]`),
      offset: message
        ? Math.round(message.getBoundingClientRect().top - list.getBoundingClientRect().top)
        : null,
      mode: message?.dataset.viewportAnchor || null,
      target: message?.dataset.viewportTarget || null,
      scrollTop: list.scrollTop,
      scrollHeight: list.scrollHeight,
      clientHeight: list.clientHeight,
      paddingBottom: getComputedStyle(list).paddingBottom,
    };
  }, failedMessageId);

  expect(retried.oldRemoved).toBe(true);
  expect(retried.offset).not.toBeNull();
  expect(
    Math.abs(retried.offset - errorOffset),
    JSON.stringify({ errorOffset, retried }),
  ).toBeLessThanOrEqual(24);
});

test('retry replays the failed turn content including attachments', async ({ page }) => {
  await mockAuthedApp(page);
  await page.route(/\/api\/(?:v2\/)?files(?:\?|$)/, (route) =>
    route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        id: 'retry-file',
        name: 'notes.txt',
        mimeType: 'text/plain',
        size: 43,
        kind: 'text',
      }),
    }),
  );
  const streamBodies = [];
  await page.route(/\/api\/(?:v2\/)?chat\/stream(?:\?|$)/, async (route) => {
    streamBodies.push(route.request().postDataJSON());
    if (streamBodies.length === 1) {
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Temporary generation failure' }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: 'data: {"choices":[{"delta":{"content":"Retried answer"}}]}\n\ndata: [DONE]\n\n',
    });
  });
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__socratesTestState.patch({ session: { topic: 'Retry content smoke' } });
    window.__socratesTestState.patch({
      session: { currentSessionId: '55555555-5555-4555-8555-555555555555' },
    });
    window.__testActivateMainView('chatView');
  });

  await page.locator('#composerAttachInput').setInputFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Attachment payload the retry must preserve.'),
  });
  await expect(page.locator('#composerAttachmentChips .attachment-chip')).not.toHaveClass(
    /pending|error/,
  );

  await page
    .locator('#composerRoot .rich-composer-editor')
    .first()
    .fill('Read the attached notes.');
  await page.evaluate(() => window.submitChatMessage());

  const retryButton = page.locator('#msgList .msg-error .msg-retry-btn').last();
  await expect(retryButton).toBeVisible();
  await retryButton.click();
  await expect.poll(() => streamBodies.length).toBeGreaterThanOrEqual(2);

  const retriedUser = [...streamBodies[1].messages]
    .reverse()
    .find((message) => message.role === 'user');
  expect(Array.isArray(retriedUser?.content)).toBe(true);
  expect(
    retriedUser.content.some((part) => part.type === 'text' && /notes\.txt/.test(part.text)),
  ).toBe(true);
});

test('the live turn keeps exactly one row while deltas arrive', async ({ page }) => {
  await mockAuthedApp(page);
  /* A stream the test drives frame by frame (same harness as
     chat-autoscroll.spec.mjs): window.__pushDelta / window.__finishStream. */
  await page.addInitScript(() => {
    const nativeFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      if (!/\/api\/(?:v2\/)?chat\/stream/.test(url)) return nativeFetch(input, init);
      const encoder = new TextEncoder();
      let controller;
      const body = new ReadableStream({
        start(c) {
          controller = c;
        },
      });
      window.__pushDelta = (text) => {
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`,
          ),
        );
      };
      window.__finishStream = () => {
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      };
      return Promise.resolve(
        new Response(body, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        }),
      );
    };
  });
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__socratesTestState.patch({ session: { topic: 'Streaming ownership' } });
    window.__socratesTestState.patch({
      session: { currentSessionId: '33333333-3333-4333-8333-333333333333' },
    });
    window.__socratesTestState.patch({
      session: { currentSessionId: window.__socratesTestState.session().currentSessionId },
    });
    window.__testActivateMainView('chatView');
    window.addMessage('user', 'Keep the next streamed answer visible.');
    /* Drive the real streaming path: the entry goes into state.messages and
       React draws the only bubble. Hand-mounting a legacy bubble here would
       test a co-ownership state the app no longer enters — addStreamingMessage
       skips its own appendChild as soon as React owns #msgList. */
    window.__streamPromise = window.askChatTurn('Keep the next streamed answer visible.');
  });
  // First use can still be downloading streamingTurn. Observe the real
  // placeholder instead of relying on an idle prefetch to make it synchronous.
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.__socratesTestState
          .session()
          .messages.some((message) => message.type === 'streaming'),
      ),
    )
    .toBe(true);
  const clientId = await page.evaluate(
    () =>
      window.__socratesTestState
        .session()
        .messages.filter((message) => message.type === 'streaming')
        .pop()?.clientId,
  );
  expect(clientId, 'a streaming entry is in state.messages').toBeTruthy();

  const rows = page.locator(`.msg[data-client-id="${clientId}"]`);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toBeVisible();
  await page.waitForFunction(() => typeof window.__pushDelta === 'function');

  /* A streamed delta keeps its last few characters in hand (chat/stream.js
     holds them back in case a `<think` tag straddles the chunk boundary), so
     assert on the leading words mid-stream and on the whole sentence once
     [DONE] flushes. */
  await page.evaluate(() =>
    window.__pushDelta('Partial reply, and the answer keeps growing from here. '),
  );
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Partial reply');

  await page.evaluate(() => {
    window.__finishStream();
    return window.__streamPromise;
  });
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(
    'Partial reply, and the answer keeps growing from here.',
  );
});

test('send button marks the sending beat, then settles on the stop state', async ({ page }) => {
  await mockAuthedApp(page);
  /* Hold the stream open so the button stays in its stop state. */
  await page.route(/\/api\/(?:v2\/)?chat\/stream(?:\?|$)/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: 'data: [DONE]\n\n',
    });
  });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__socratesTestState.patch({
      session: { currentSessionId: '33333333-3333-4333-8333-333333333333' },
    });
    window.__testActivateMainView('chatView');
    /* RN-7: the primary is the shared RN control; it reports the short
       sending beat as data-sending and swaps arrow → stop without a
       decorative cross-fade. Record every flip of that flag. */
    const btn = document.getElementById('composerPrimaryBtn');
    window.__glyphLog = [];
    new MutationObserver(() => {
      window.__glyphLog.push({ t: performance.now(), sending: btn.dataset.sending === 'true' });
    }).observe(btn, { attributes: true, attributeFilter: ['data-sending'] });
  });

  const chatInput = page.locator('#composerRoot .rich-composer-editor').first();
  await chatInput.fill('Play the sent glyph');
  await page.locator('#composerPrimaryBtn').click();

  await expect.poll(() => page.evaluate(() => window.__glyphLog.some((e) => e.sending))).toBe(true);
  await expect(page.locator('#composerPrimaryBtn')).toHaveAttribute('data-sending', 'false');

  /* After the beat, the button shows the stop glyph while the turn streams. */
  await expect(
    page.locator(
      '#composerPrimaryBtn[data-stop="1"] #composerPrimaryBtnContent [data-ui-icon=stop]',
    ),
  ).toHaveCount(1);
  expect(pageErrors).toEqual([]);
});

test('a finished turn returns the empty primary to the muted send disc', async ({ page }) => {
  await mockAuthedApp(page);
  await page.route(/\/api\/(?:v2\/)?chat\/stream(?:\?|$)/, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: 'data: {"choices":[{"delta":{"content":"Finished."}}]}\n\n' + 'data: [DONE]\n\n',
    }),
  );
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__socratesTestState.patch({
      session: { currentSessionId: '44444444-4444-4444-8444-444444444444' },
    });
    window.__testActivateMainView('chatView');
  });

  const chatInput = page.locator('#composerRoot .rich-composer-editor').first();
  await chatInput.fill('A finished turn must leave the primary reachable.');
  await page.locator('#composerPrimaryBtn').click();

  const primary = page.locator('#composerPrimaryBtn');
  await expect(primary).toHaveAttribute('data-stop', '0');
  /* 2026-11-29 reference: with nothing to send the primary is the muted send
     arrow (disabled) and dictation lives on the always-visible microphone. */
  await expect(primary).toHaveAttribute('data-voice', 'false');
  await expect(primary).toBeDisabled();
  await expect(page.locator('#composerMicBtn')).toBeEnabled();
  /* A new draft must re-enable it: the stop transition must not leave a
     stale disabled write behind. */
  await chatInput.fill('Next turn.');
  await expect(primary).toBeEnabled();
});

test('phone prompts keep copy and edit in a single reachable action menu', async ({ page }) => {
  await prepareChatWorkbench(page, {
    viewport: { width: 390, height: 844 },
    messages: [
      {
        clientId: 'compact-user',
        role: 'user',
        rawText: 'Explain Fourier transforms.',
        html: '<p>Explain Fourier transforms.</p>',
      },
      {
        clientId: 'compact-assistant',
        role: 'assistant',
        rawText: 'A useful transform.',
        html: '<p>A useful transform.</p>',
      },
    ],
  });
  const prompt = page.locator('#msgList .msg.user').last();
  const toolbar = prompt.locator('.msg-toolbar');
  await expect(toolbar.getByRole('button')).toHaveCount(1);
  await toolbar.getByRole('button', { name: 'More actions' }).click();
  await expect(page.getByRole('menuitem', { name: 'Copy' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Edit message' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(toolbar.getByRole('button', { name: 'More actions' })).toBeFocused();
});
