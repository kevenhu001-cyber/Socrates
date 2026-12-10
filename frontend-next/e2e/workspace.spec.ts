import { expect, test, type Page } from '@playwright/test';

const chatId = 'dafff464-9e4e-4dd8-b9fd-7f5f17ce764d';
const newId = '0a1bfc9d-6511-452d-abee-b7327f45ed7a';
const turnId = 'baf06ba5-4565-4c3f-b486-fda26e9dd80a';
const answer = 'The slope is **2**. The derivative is $2x$.';
const cursor = { id: chatId, createdAt: '2026-12-08T00:00:00.000Z' };
const richId = 'dafaaace-4212-4e79-9355-c910c6cf6ee8';
const richAnswer = [
  'A **derivative** measures how quickly a function changes. For $f(x)=x^2$, the slope at any point is $f′(x)=2x$.',
  '', '## Example', '', 'At $x=3$, the slope is **6**.', '', '> Think of the derivative as the slope of a tangent line.',
  '', '```python', 'def slope(x):', '    return 2 * x', '```',
  '', '| x | slope |', '|---|---|', '| 2 | 4 |', '| 3 | 6 |',
].join('\n');

function history(start: number, size: number) {
  return Array.from({ length: size }, (_, index) => {
    const num = index + start;
    return { id: `m-${num}`, role: num % 2 ? 'assistant' : 'user', rawText: `History entry ${num}` };
  });
}

async function fixture(page: Page, holdResponse?: Promise<void>, streamSessionId: string | null = newId) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('socrates-cookie-consent', 'essential'));
  let nextPage = 0;
  let userText = '';
  let sent = false;
  let lastRequest: { webSearch?: boolean; sessionId?: string; ephemeral?: boolean; clientTurn?: unknown; turnId?: unknown; messages: { role: string; content: string }[] } | undefined;
  let visibility: string | null = null;
  let sessionCreates = 0;
  let runningResearch = false;
  const researchJob = {
    id: 'job-fixture', query: 'How should I learn calculus?', status: 'running',
    plan: ['Review prerequisites'], searched: 0, sourceCount: 0,
  };
  await page.route('**/api/v2/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    switch (url.pathname) {
      case '/api/v2/auth/me':
        return route.fulfill({ json: { user: { id: 'fixture-user', email: 'student@example.test', displayName: 'Student', preferences: {} } } });
      case '/api/v2/auth/csrf-token':
        return route.fulfill({ json: { ok: true }, headers: { 'set-cookie': 'csrf=fixture-token; Path=/; SameSite=Lax' } });
      case '/api/v2/config':
        return route.fulfill({ json: { hasBeagleKey: true } });
      case '/api/v2/api-keys':
        return route.fulfill({ json: { providers: [] } });
      case '/api/v2/sessions':
        if (request.method() === 'POST') {
          sessionCreates += 1;
          expect(request.headers()['x-csrf-token']).toBe('fixture-token');
          return route.fulfill({ json: { id: newId }, status: 201 });
        }
        return route.fulfill({ json: { sessions: [
          { id: chatId, title: 'Long conversation', updatedAt: cursor.createdAt },
          { id: richId, title: 'Understanding derivatives', updatedAt: new Date().toISOString() },
        ] } });
      case `/api/v2/sessions/${richId}`:
        return route.fulfill({ json: { id: richId, title: 'Understanding derivatives', messages: [
          { id: 'example-user', role: 'user', rawText: 'What is a derivative?' },
          { id: 'example-assistant', role: 'assistant', rawText: richAnswer },
        ] } });
      case `/api/v2/sessions/${richId}/share`:
        if (request.method() === 'POST') visibility = request.postDataJSON().visibility;
        return route.fulfill({ json: { token: visibility ? 'share-fixture' : null, visibility } });
      case '/api/v2/research-jobs':
        if (request.method() === 'POST') {
          runningResearch = true;
          return route.fulfill({ json: { job: researchJob }, status: 201 });
        }
        return route.fulfill({ json: { jobs: runningResearch ? [researchJob] : [] } });
      case '/api/v2/research-jobs/job-fixture':
        return route.fulfill({ json: { job: researchJob } });
      case '/api/v2/users/me/preferences':
        return route.fulfill({ json: { preferences: request.postDataJSON() } });
      case `/api/v2/sessions/${chatId}`:
        expect(url.searchParams.get('tail')).toBe('40');
        return route.fulfill({ json: { id: chatId, title: 'Long conversation', messages: history(120, 40), messagesPage: { cursor, total: 160 } } });
      case `/api/v2/sessions/${chatId}/messages`:
        nextPage += 1;
        return route.fulfill({ json: { messages: history(120 - 40 * nextPage, 40), cursor: nextPage < 3 ? cursor : null } });
      case '/api/v2/shares/exam-fixture':
        return route.fulfill({ json: { id: 'exam', kind: 'exam', messages: [], examData: {
          topic: 'Arithmetic exam', questions: [{ q: 'What is 2 + 2?', type: 'fill-blank', answers: ['4'] }],
          answers: { 0: '4' }, submitted: true,
        } } });
      case `/api/v2/sessions/${newId}`:
        return route.fulfill({ json: { id: newId, title: userText, messages: [
          { id: 'user', role: 'user', rawText: userText },
          { id: 'assistant', role: 'assistant', rawText: answer, summary: 'Applied the power rule.' },
        ] } });
      case '/api/v2/chat/stream': {
        const body = request.postDataJSON();
        expect(body.sessionId).toBe(streamSessionId ?? undefined);
        expect(body.providerId).toBe('beagle-built-in');
        expect(body.reasoning_effort).toBe('medium');
        expect(body.messages.at(-1).role).toBe('user');
        userText = body.messages.at(-1).content;
        lastRequest = body;
        sent = true;
        await holdResponse;
        return route.fulfill({
          status: 200,
          contentType: 'text/event-stream',
          body: [
            ...(streamSessionId === null ? [] : [`event: turn_bound\ndata: ${JSON.stringify({ turnId })}`]),
            `data: ${JSON.stringify({ delta: 'The slope is **2**. ' })}`,
            'event: turn_summary\ndata: {"summary":"Applied the power rule."}',
            `data: ${JSON.stringify({ delta: 'The derivative is $2x$.' })}`,
            'data: [DONE]',
          ].join('\n\n') + '\n\n',
        });
      }
      case '/api/v2/scheduled-tasks':
        return route.fulfill({ json: { tasks: [] } });
      case '/api/v2/project-connectors':
        return route.fulfill({ json: { configured: true, connectors: [], openConnector: false } });
      case '/api/v2/files':
        return route.fulfill({ json: { files: [] } });
      case '/api/v2/search':
        return route.fulfill({ json: { hits: [] } });
      case '/api/v2/prompts':
        return route.fulfill({ json: { templates: [] } });
      default:
        return route.fulfill({ status: 404, json: { message: 'Unknown fixture endpoint' } });
    }
  });
  return { errors, wasSent: () => sent, request: () => lastRequest, shareVisibility: () => visibility, sessionCreates: () => sessionCreates };
}

async function chooseMediumEffort(page: Page) {
  await page.getByRole('button', { name: /Model selection: Beagle/ }).click();
  await page.getByRole('menuitem', { name: 'Reasoning effort' }).click();
  await page.getByRole('menuitemradio', { name: 'Medium' }).click();
  if (await page.getByRole('menuitem', { name: 'Reasoning effort' }).isVisible()) await page.keyboard.press('Escape');
}

test('desktop keeps the composer while docking and sends the selected context', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  let finishResponse = () => {};
  const holdResponse = new Promise<void>((resolve) => { finishResponse = resolve; });
  const { errors, wasSent, request } = await fixture(page, holdResponse);
  await page.route('**/api/v2/project-connectors', (route) => route.fulfill({ json: { connectors: [
    { id: 'gdrive', name: 'Google Drive', connection: { status: 'connected' } },
    { id: 'notion', name: 'Notion', connection: { status: 'disconnected' } },
  ] } }));
  await page.goto('/');
  await expect(page).toHaveTitle('Socrates');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What would you like to learn, Student?');
  const composer = page.getByRole('textbox', { name: 'Ask anything' });
  const form = page.locator('[data-composer-root]');
  const homeBox = await form.boundingBox();
  await page.screenshot({ path: testInfo.outputPath('desktop-home.png'), animations: 'disabled' });
  await page.keyboard.press('Control+\\');
  const nav = page.getByRole('navigation', { name: 'Navigation' });
  await expect(nav).toHaveCSS('width', '52px');
  await page.reload();
  await expect(nav).toHaveCSS('width', '52px');
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  await chooseMediumEffort(page);
  await expect(page.getByRole('button', { name: 'Turn off web search' })).toHaveCount(0);
  const editor = await composer.elementHandle();
  await page.getByRole('button', { name: 'Tools and attachments' }).click();
  await page.getByRole('menuitem', { name: 'Connected apps' }).click();
  const picker = page.getByRole('dialog', { name: 'Connected apps' });
  await picker.getByRole('checkbox', { name: 'Google Drive' }).check();
  await expect(picker.getByRole('checkbox', { name: 'Notion' })).toHaveCount(0);
  await picker.getByRole('button', { name: 'Done' }).click();
  const connector = page.getByRole('button', { name: 'Remove Google Drive from next message' });
  await expect(connector).toBeVisible();
  await composer.fill('How do I differentiate x²?');
  try {
    await composer.press('Enter');
    await expect.poll(wasSent).toBe(true);
    expect(request()?.webSearch).toBe(true);
    expect(request()?.messages[0].content).toContain('Google Drive');
    expect(request()?.messages.at(-1)?.content).toBe('How do I differentiate x²?');
    await expect(connector).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Stop generating' })).toBeVisible();
    expect(await editor.evaluate((node) => node.isConnected)).toBe(true);
    await expect.poll(async () => (await form.boundingBox())!.y).toBeGreaterThan(homeBox!.y + 200);
  } finally {
    finishResponse();
  }
  await expect(page).toHaveURL(`/chat/${newId}`);
  await expect(page.getByText('The slope is')).toBeVisible();
  await page.getByText('Thoughts', { exact: true }).click();
  await expect(page.getByText('Applied the power rule.')).toBeVisible();
  expect(wasSent()).toBe(true);
  await page.reload();
  await expect(page.getByText('The slope is')).toBeVisible();
  const followUp = page.getByRole('textbox', { name: 'Follow up' });
  await followUp.press('ArrowUp');
  await expect(followUp).toHaveValue('How do I differentiate x²?');
  await followUp.press('ControlOrMeta+f');
  const find = page.getByRole('searchbox', { name: 'Find in conversation' });
  await expect(find).toBeFocused();
  await find.press('Escape');
  await expect(followUp).toBeFocused();
  expect(errors).toEqual([]);
});

test('incognito streams ephemeral requests without creating a session or durable turn binding', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { errors, wasSent, request, sessionCreates } = await fixture(page, undefined, null);
  await page.goto('/');
  await page.getByRole('button', { name: 'Incognito chat' }).click();
  await expect(page.getByRole('button', { name: 'Incognito chat' })).toHaveAttribute('aria-pressed', 'true');
  await chooseMediumEffort(page);
  const composer = page.getByRole('textbox', { name: 'Ask anything' });
  await composer.fill('A private question');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('socrates-next-draft:fixture-user:new'))).toBeNull();
  await composer.press('Enter');
  await expect.poll(wasSent).toBe(true);
  expect(sessionCreates()).toBe(0);
  expect(request()?.ephemeral).toBe(true);
  expect(request()?.sessionId).toBeUndefined();
  expect(request()?.clientTurn).toBeUndefined();
  expect(request()?.turnId).toBeUndefined();
  await expect(page.getByText('The slope is')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Good response' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Poor response' })).toHaveCount(0);
  await expect(page).toHaveURL('/');
  expect(errors).toEqual([]);
});

test('settling a reply keeps its action row and does not pull the reader from history', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 680 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('mantine-color-scheme-value', 'light'));
  let finishResponse = () => {};
  const holdResponse = new Promise<void>((resolve) => { finishResponse = resolve; });
  const { errors, wasSent } = await fixture(page, holdResponse, chatId);
  await page.goto(`/chat/${chatId}`);
  await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'light');
  await chooseMediumEffort(page);
  const composer = page.getByRole('textbox', { name: 'Follow up' });
  const reply = page.locator('[data-author="assistant"]').last();
  const actions = reply.locator('[data-turn-actions]');
  const earlier = page.getByText('History entry 125', { exact: true });
  const latest = page.getByRole('button', { name: 'Jump to latest message' });
  let actionHeight: number;
  try {
    await composer.fill('Show me the derivative of x².');
    await composer.press('Enter');
    await expect.poll(wasSent).toBe(true);
    const waiting = reply.getByRole('status').filter({ hasText: 'Waiting for a response' });
    await expect(waiting).toBeVisible();
    expect(await waiting.evaluate((element) => getComputedStyle(element, '::before').animationName)).toBe('none');
    await expect(actions).toHaveAttribute('inert', '');
    await expect(reply.getByRole('button', { name: 'Copy message' })).toHaveCount(0);
    actionHeight = (await actions.boundingBox())!.height;
    expect(actionHeight).toBeGreaterThan(0);
    await earlier.scrollIntoViewIfNeeded();
    await expect(earlier).toBeInViewport({ ratio: 1 });
    await expect(latest).toBeVisible();
  } finally {
    finishResponse();
  }
  await expect(reply).toContainText('The slope is');
  await expect(actions).not.toHaveAttribute('inert');
  expect((await actions.boundingBox())!.height).toBe(actionHeight);
  await expect(earlier).toBeInViewport({ ratio: 1 });
  await latest.click();
  await expect(reply.getByText('The slope is')).toBeInViewport();
  await expect(reply.getByRole('button', { name: 'Copy message' })).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath('settled-reply.png'), animations: 'disabled' });
  expect(errors).toEqual([]);
});

test('restores the composer when the first send fails', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { errors } = await fixture(page);
  let failed = false;
  await page.route('**/api/v2/sessions', async (route) => {
    if (route.request().method() !== 'POST' || failed) return route.fallback();
    failed = true;
    await route.fulfill({ status: 503, json: { message: 'Could not create conversation' } });
  });
  await page.goto('/');
  await chooseMediumEffort(page);
  const prompt = 'How do I differentiate x²?';
  const composer = page.getByRole('textbox', { name: 'Ask anything' });
  await composer.fill(prompt);
  await composer.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Could not create conversation');
  await expect(composer).toHaveValue(prompt);
  await page.reload();
  await expect(composer).toHaveValue(prompt);
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page).toHaveURL(`/chat/${newId}`);
  await page.getByRole('link', { name: 'New chat' }).click();
  await expect(composer).toHaveValue('');
  await composer.fill('/explain');
  await page.getByRole('link', { name: 'Long conversation' }).click();
  await expect(page).toHaveURL(`/chat/${chatId}`);
  await page.getByRole('link', { name: 'New chat' }).click();
  await expect(composer).toHaveValue('/explain');
  const templates = page.getByRole('listbox', { name: 'Prompt templates' });
  await expect(templates).toBeVisible();
  await composer.press('ArrowDown');
  await expect(templates.getByRole('option', { name: 'Manage templates' })).toHaveAttribute('aria-selected', 'true');
  await composer.press('ArrowUp');
  await composer.press('Enter');
  await expect(composer).toHaveValue(/Explain this from first principles/);
  await composer.fill('/explain');
  await composer.press('Escape');
  await expect(templates).toBeHidden();
  expect(errors).toEqual([]);
});

test('searches and opens a conversation by keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { errors } = await fixture(page);
  await page.goto('/');
  const composer = page.getByRole('textbox', { name: 'Ask anything' });
  await composer.fill('draft in progress');
  await expect(page.getByRole('button', { name: 'Search chats' })).toBeVisible();
  await page.getByRole('button', { name: 'Search chats' }).click();
  const dialog = page.getByRole('dialog', { name: 'Search' });
  await expect(dialog).toBeVisible();
  const input = dialog.getByRole('combobox', { name: 'Search' });
  await expect(input).toBeFocused();
  await input.press('Enter');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Search chats' })).toBeFocused();
  await expect(composer).toHaveValue('draft in progress');
  await page.getByRole('button', { name: 'Search chats' }).click();
  await expect(input).toBeFocused();
  await input.fill('long');
  const option = dialog.getByRole('option', { name: /Long conversation/ });
  await expect(option).toBeVisible();
  await input.press('ArrowDown');
  await expect(option).toHaveAttribute('aria-selected', 'true');
  await expect(input).toHaveAttribute('aria-activedescendant', (await option.getAttribute('id'))!);
  await expect(input).toBeFocused();
  await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  await expect(dialog).toBeVisible();
  await input.press('Enter');
  await expect(page).toHaveURL(`/chat/${chatId}`);
  expect(errors).toEqual([]);
});

test('mobile reasoning and model picker uses the configured models', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 769 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const { errors } = await fixture(page);
  await page.route('**/api/v2/api-keys', (route) => route.fulfill({
    json: { providers: [{ id: 'test-provider', label: 'Study model', model: 'study-v1', hasKey: true }] },
  }));
  await page.goto('/');
  const trigger = page.getByRole('button', { name: 'Reasoning effort: Auto' });
  await trigger.click();
  const slider = page.getByRole('slider');
  await slider.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuetext', 'Instant');
  await slider.press('ArrowRight');
  await slider.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuetext', 'Medium');
  await page.screenshot({ path: testInfo.outputPath('mobile-reasoning.png'), animations: 'disabled' });
  await page.getByRole('button', { name: 'Model selection' }).click();
  await expect(page.getByRole('button', { name: 'Beagle', pressed: true })).toBeVisible();
  const study = page.getByRole('button', { name: /Study model/ });
  await expect(study).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('mobile-models.png'), animations: 'disabled' });
  await study.click();
  const mediumTrigger = page.getByRole('button', { name: 'Reasoning effort: Medium' });
  await expect(mediumTrigger).toBeFocused();
  await mediumTrigger.click();
  await page.getByRole('button', { name: 'Model selection' }).click();
  await expect(page.getByRole('button', { name: /Study model/, pressed: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(mediumTrigger).toBeFocused();
  await expect(page.getByRole('slider')).toBeHidden();
  expect(errors).toEqual([]);
});

test('mobile dark mode keeps composer in view and opens the attachment and navigation menus', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const { errors } = await fixture(page);
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'dark');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What’s on your mind?');
  await expect(page.getByRole('textbox', { name: 'Ask anything' })).toBeInViewport();
  const composer = await page.locator('[data-composer-root]').boundingBox();
  expect(composer?.y).toBeGreaterThan(620);
  expect(composer?.height).toBe(86);
  const tools = page.getByRole('button', { name: 'Tools and attachments' });
  for (const control of [tools, page.getByRole('button', { name: 'Send message' })]) {
    const bounds = await control.boundingBox();
    expect(bounds?.width).toBeGreaterThanOrEqual(44);
    expect(bounds?.height).toBeGreaterThanOrEqual(44);
  }
  await page.screenshot({ path: testInfo.outputPath('mobile-home.png'), animations: 'disabled' });
  await tools.click();
  const menu = page.getByRole('menu', { name: 'Tools and attachments' });
  await expect(menu.getByText('Build a sourced report')).toBeVisible();
  await expect.poll(async () => {
    const bounds = await menu.boundingBox();
    if (!bounds) return false;
    const gap = composer!.y - (bounds.y + bounds.height);
    return gap >= 2 && gap <= 6;
  }).toBe(true);
  const templateItem = menu.getByRole('menuitem', { name: 'Prompt templates' });
  await expect(templateItem).toBeAttached();
  await templateItem.scrollIntoViewIfNeeded();
  await expect(templateItem).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: testInfo.outputPath('mobile-tools.png'), animations: 'disabled' });
  await expect(menu.getByRole('menuitemcheckbox', { name: 'Web search' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(tools).toBeFocused();
  await tools.click();
  await expect(menu.getByRole('menuitem', { name: /Canvas/ })).toBeAttached();
  await menu.getByRole('menuitem', { name: 'Canvas' }).click();
  await expect(page.getByRole('dialog', { name: 'Canvas' })).toBeVisible();
  await page.keyboard.press('Escape');
  await tools.click();
  await page.getByRole('menuitem', { name: 'Add from library' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByText('No files found')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 460 });
  await tools.click();
  await expect(menu).toBeInViewport();
  const scrollable = await menu.evaluate((element) => element.scrollHeight > element.clientHeight);
  expect(scrollable).toBe(true);
  await menu.getByRole('menuitem', { name: 'Prompt templates' }).scrollIntoViewIfNeeded();
  await expect(menu.getByRole('menuitem', { name: 'Prompt templates' })).toBeInViewport();
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Scheduled tasks' }).click();
  await expect(page).toHaveURL('/scheduled');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const overflows = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflows).toBe(false);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  await expect(page.getByRole('textbox', { name: 'Ask anything' })).toBeVisible();
  const narrowComposer = await page.locator('[data-composer-root]').boundingBox();
  expect(narrowComposer?.x).toBe(16);
  expect(narrowComposer?.height).toBe(86);
  for (const name of ['Tools and attachments', 'Send message']) {
    const bounds = await page.getByRole('button', { name }).boundingBox();
    expect(bounds?.width).toBeGreaterThanOrEqual(44);
    expect(bounds?.height).toBeGreaterThanOrEqual(44);
  }
  const narrowOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(narrowOverflow).toBe(false);
  expect(errors).toEqual([]);
});

test('the phone plugin directory searches, filters and opens connection details', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const { errors } = await fixture(page);
  let driveConnected = false;
  await page.route('**/api/v2/project-connectors', (route) => route.fulfill({
    json: {
      configured: true,
      connectors: [
        { id: 'gmail', name: 'Gmail', description: 'Read and manage mail', connection: { status: 'connected' } },
        { id: 'googledrive', name: 'Google Drive', description: 'Find documents and spreadsheets', authType: 'no_auth',
          connection: driveConnected ? { status: 'connected' } : null },
        { id: 'linear', name: 'Linear', description: 'Find issues and projects', available: false },
      ],
    },
  }));
  await page.route('**/api/v2/project-connectors/googledrive/connect', (route) => {
    driveConnected = true;
    return route.fulfill({ json: { status: 'connected' } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Plugins', exact: true }).click();
  await expect(page).toHaveURL('/plugins');
  await expect(page.getByRole('heading', { name: 'Plugins', exact: true })).toBeVisible();
  const connect = page.getByRole('button', { name: 'Connect Google Drive' });
  await expect(connect).toBeVisible();
  await expect(connect).toHaveCSS('width', '44px');
  await expect(connect).toHaveCSS('height', '44px');
  await expect(connect.locator('svg')).toHaveAttribute('aria-hidden', 'true');
  await expect(connect.locator('svg')).toHaveAttribute('focusable', 'false');
  await page.getByRole('button', { name: 'Add plugin' }).click();
  await page.getByRole('menuitem', { name: 'Google Drive' }).click();
  await expect(page.getByRole('dialog', { name: 'Google Drive' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Plugin settings' }).click();
  await expect(page.getByRole('menuitem', { name: 'Refresh plugins' })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Refresh plugins' }).click();
  await expect(page.getByRole('button', { name: 'Connect Google Drive' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('mobile-plugins.png'), animations: 'disabled' });
  const search = page.getByRole('searchbox', { name: 'Search plugins' });
  await search.fill('spreadsheets');
  await expect(page.getByRole('listitem')).toHaveCount(1);
  await page.getByRole('button', { name: 'Connect Google Drive' }).click();
  await expect(page.getByRole('button', { name: 'Manage Google Drive' })).toBeVisible();
  await search.clear();
  await page.getByRole('tab', { name: 'My connections' }).click();
  await expect(page.getByRole('listitem')).toHaveCount(2);
  const manage = page.getByRole('button', { name: 'Manage Gmail' });
  await manage.click();
  await expect(page.getByRole('dialog', { name: 'Gmail' })).toBeVisible();
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await page.keyboard.press('Escape');
  await expect(manage).toBeFocused();
  await expect(manage).toHaveCSS('outline-style', 'solid');
  await expect(manage).toHaveCSS('outline-width', '2px');
  await expect(manage).toHaveCSS('transition-duration', '0s, 0s');
  await expect(page.getByRole('tab', { name: 'My connections', selected: true })).toHaveCSS('outline-width', '1px');
  await page.screenshot({ path: testInfo.outputPath('mobile-plugins-forced-colors.png'), animations: 'disabled' });
  expect(errors).toEqual([]);
});

test('geometry SVGs preserve equal units and scope each arrow to its own figure', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { errors } = await fixture(page);
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) => route.fulfill({
    json: { id: richId, title: 'Geometry', messages: [
      { id: 'geometry-user', role: 'user', rawText: 'Draw two geometric constructions.' },
      { id: 'geometry-reply', role: 'assistant', rawText: 'Here are the constructions.', toolCalls: [1, 2].map((index) => ({
        id: `construction-${index}`, name: 'render_visualization',
        input: {
          template: 'math_construction', title: `Construction ${index}`,
          payload: { commands: ['A=(0,0)', 'B=(1,1)', 'C=(8,0)', 'Vector(A,B)', 'Segment(A,C)', 'Circle(C,2)'] },
        },
      })) },
    ] },
  }));
  await page.goto(`/chat/${richId}`);
  const arrowIds = new Set<string>();
  for (const index of [1, 2]) {
    const figure = page.getByRole('img', { name: `Construction ${index}` });
    await expect(figure).toBeVisible();
    const arrowId = await figure.locator('marker').getAttribute('id');
    expect(arrowId).toBeTruthy();
    arrowIds.add(arrowId!);
    const vector = figure.locator('line[marker-end]');
    await expect(vector).toHaveAttribute('marker-end', `url(#${arrowId})`);
    const { dx, dy } = await vector.evaluate((line: SVGLineElement) => ({
      dx: line.x2.baseVal.value - line.x1.baseVal.value,
      dy: line.y1.baseVal.value - line.y2.baseVal.value,
    }));
    expect(dx).toBeCloseTo(dy);
    expect(dx).toBeGreaterThan(0);
    const circle = await figure.locator('circle[r]:not(g circle)').evaluate((element: SVGCircleElement) => ({
      right: element.cx.baseVal.value + element.r.baseVal.value,
      limit: element.ownerSVGElement!.viewBox.baseVal.width,
    }));
    expect(circle.right).toBeLessThan(circle.limit);
  }
  expect(arrowIds.size).toBe(2);
  await page.screenshot({ path: testInfo.outputPath('geometry-phone.png'), animations: 'disabled' });
  expect(errors).toEqual([]);
});

test('long chat fetches earlier pages and mounts a limited number of message rows', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { errors } = await fixture(page);
  await page.goto(`/chat/${chatId}`);
  await expect(page.getByText('History entry 159', { exact: true })).toBeVisible();
  const more = page.getByRole('button', { name: 'Load earlier messages' });
  await more.click();
  await expect(page.getByText('History entry 80', { exact: true })).toBeAttached();
  await more.click();
  const list = page.locator('[data-virtual-transcript]');
  await expect(list).toBeAttached();
  await expect.poll(() => list.locator('[data-author]').count()).toBeGreaterThan(0);
  expect(await list.locator('[data-author]').count()).toBeLessThan(55);
  expect(errors).toEqual([]);
});

test('shared exam restores the submitted answers and grade', async ({ page }) => {
  const { errors } = await fixture(page);
  await page.goto('/a/exam-fixture');
  await expect(page.getByRole('heading', { name: 'Arithmetic exam' })).toBeVisible();
  await expect(page.getByText('1 / 1 correct · 100%')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Question 1' })).toHaveValue('4');
  await expect(page.getByRole('textbox', { name: 'Question 1' })).toBeDisabled();
  expect(errors).toEqual([]);
});


test('shared appearance and chat controls follow the reference across desktop and phone', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => {
    if (!localStorage.getItem('mantine-color-scheme-value')) localStorage.setItem('socrates-theme', 'dark');
    localStorage.setItem('socrates-cookie-consent', 'essential');
  });
  const { errors, shareVisibility } = await fixture(page);
  await page.goto(`/chat/${richId}`);
  await expect(page.getByRole('heading', { name: 'Example' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Today' }).getByRole('link', { name: 'Understanding derivatives' })).toBeVisible();
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(13, 13, 13)');
  await expect(page.locator('pre .hljs-keyword').first()).toHaveText('def');
  await expect(page.locator('table')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('conversation-dark.png'), animations: 'disabled' });

  await page.getByRole('button', { name: 'Expand code' }).click();
  await expect(page.getByRole('dialog')).toContainText('def slope(x):');
  await page.keyboard.press('Escape');
  const shareTrigger = page.getByRole('button', { name: 'Share this conversation' });
  await shareTrigger.click();
  const shareDialog = page.getByRole('dialog', { name: 'Share conversation' });
  await expect(shareDialog.getByRole('radio', { name: 'Anyone with the link' })).toBeChecked();
  const shareBounds = await shareDialog.boundingBox();
  expect(shareBounds && shareBounds.y + shareBounds.height / 2).toBeCloseTo(400, 0);
  await page.screenshot({ path: testInfo.outputPath('share-dark.png'), animations: 'disabled' });
  await shareDialog.getByRole('radio', { name: 'Only you' }).check();
  await shareDialog.getByRole('button', { name: 'Create share link' }).click();
  await expect(shareDialog.getByText('Only you can use this link.')).toBeVisible();
  expect(shareVisibility()).toBe('private');
  await page.keyboard.press('Escape');
  await expect(shareTrigger).toBeFocused();

  const tools = page.getByRole('button', { name: 'Tools and attachments' });
  await tools.click();
  await page.getByRole('menuitem', { name: 'Deep Research' }).click();
  const researchDialog = page.getByRole('dialog');
  await researchDialog.getByRole('textbox', { name: 'Research question' }).fill('How should I learn calculus?');
  await researchDialog.getByRole('button', { name: 'Start research' }).click();
  await expect(researchDialog.getByText('Researching')).toBeVisible();
  await page.keyboard.press('Escape');
  await tools.click();
  await page.getByRole('menuitem', { name: 'Deep Research' }).click();
  await expect(researchDialog.getByText('Review prerequisites', { exact: false })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Toggle theme' }).click();
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('searchbox', { name: 'Search settings' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'General', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.screenshot({ path: testInfo.outputPath('settings-light.png'), animations: 'disabled' });
  await page.getByRole('button', { name: /Theme style/ }).click();
  await page.getByRole('option', { name: 'Philosophy' }).click();
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(247, 244, 238)');
  await page.getByRole('link', { name: 'Close settings' }).click();
  await expect(page).toHaveURL(`/chat/${richId}`);
  await page.getByRole('button', { name: 'Toggle theme' }).click();
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(18, 17, 16)');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme-style', 'philosophy');

  await page.setViewportSize({ width: 393, height: 852 });
  await expect(page.getByRole('heading', { name: 'Example' })).toBeVisible();
  await tools.click();
  const menu = page.getByRole('menu', { name: 'Tools and attachments' });
  await expect(menu.getByRole('menuitem', { name: 'Photos' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Camera' })).toBeVisible();
  await expect(menu.getByRole('menuitemcheckbox', { name: 'Web search' })).toHaveCount(0);
  await expect.poll(async () => {
    const bounds = await menu.boundingBox();
    return Boolean(bounds && bounds.x >= 12 && bounds.x + bounds.width <= 381 && bounds.height <= 416);
  }).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('tools-phone.png'), animations: 'disabled' });
  await menu.getByRole('menuitem', { name: 'Prompt templates' }).scrollIntoViewIfNeeded();
  await expect(menu.getByRole('menuitem', { name: 'Prompt templates' })).toBeVisible();

  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/settings');
  const displayLink = page.getByRole('link', { name: 'Display', exact: true });
  await expect(displayLink).toHaveCSS('min-height', '44px');
  await page.screenshot({ path: testInfo.outputPath('settings-phone.png'), animations: 'disabled' });
  await displayLink.click();
  await page.getByRole('link', { name: 'Back to settings' }).click();
  await expect(displayLink).toBeFocused();
  expect(errors).toEqual([]);
});
