import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { INLINE_UI_EXAMPLES } from '../../server/src/services/intelligentUiInlineExamples';
import { diffractionNodes } from './diffraction';

/* Chromium can serialize a 44px hit area as 43.99999px on fractional mobile
   layouts. Centipixel precision preserves the touch-target contract without
   failing on floating-point noise. */
function expectTouchTarget(bounds: { width: number; height: number } | null) {
  expect(Math.round((bounds?.width ?? 0) * 100) / 100).toBeGreaterThanOrEqual(44);
  expect(Math.round((bounds?.height ?? 0) * 100) / 100).toBeGreaterThanOrEqual(44);
}

type Rgb = [number, number, number];

function relativeLuminance([r, g, b]: Rgb) {
  const channel = (value: number) => {
    const srgb = value / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

async function contrastRatio(page: Page, background: string, foreground: string) {
  const [bg, fg] = await page.evaluate(({ background, foreground }) => {
    const context = document.createElement('canvas').getContext('2d')!;
    const canvas = getComputedStyle(document.body).backgroundColor;
    const paint = (color: string) => {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
    };
    const sample = () => Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3) as Rgb;
    paint(canvas);
    paint(background);
    const bg = sample();
    paint(foreground);
    return [bg, sample()];
  }, { background, foreground });
  const first = relativeLuminance(bg);
  const second = relativeLuminance(fg);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

async function cssVarPixels(page: Page, name: string) {
  return page.evaluate((variable) => {
    const probe = document.createElement('div');
    probe.style.width = `var(${variable})`;
    probe.style.position = 'fixed';
    probe.style.pointerEvents = 'none';
    document.body.appendChild(probe);
    const width = probe.getBoundingClientRect().width;
    probe.remove();
    return width;
  }, name);
}

async function cssVarColor(page: Page, name: string) {
  return page.evaluate((variable) => {
    const probe = document.createElement('div');
    probe.style.color = `var(${variable})`;
    probe.style.position = 'fixed';
    probe.style.pointerEvents = 'none';
    document.body.appendChild(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, name);
}


async function chooseSelect(page: Page, combobox: Locator, label: string) {
  await combobox.click();
  await page.getByRole('option', { name: label, exact: true }).click();
  await expect(page.locator('[data-slot="select-popover"][data-exiting="true"]')).toHaveCount(0);
}

async function stableAttribute(locator: Locator, name: string, settleMs = 350) {
  return locator.evaluate(
    (element, options) =>
      new Promise<string | null>((resolve, reject) => {
        let value = element.getAttribute(options.name);
        let unchangedSince = performance.now();
        const deadline = performance.now() + 2500;
        const sample = () => {
          const current = element.getAttribute(options.name);
          const now = performance.now();
          if (current !== value) {
            value = current;
            unchangedSince = now;
          }
          if (now - unchangedSince >= options.settleMs) resolve(value);
          else if (now >= deadline) reject(new Error(`${options.name} did not settle`));
          else window.setTimeout(sample, 25);
        };
        sample();
      }),
    { name, settleMs },
  );
}

const chatId = 'dafff464-9e4e-4dd8-b9fd-7f5f17ce764d';
const newId = '0a1bfc9d-6511-452d-abee-b7327f45ed7a';
const turnId = 'baf06ba5-4565-4c3f-b486-fda26e9dd80a';
const answer = 'The slope is **2**. The derivative is $2x$.';
const cursor = { id: chatId, createdAt: '2026-12-08T00:00:00.000Z' };
const richId = 'dafaaace-4212-4e79-9355-c910c6cf6ee8';
const richAnswer = [
  'A **derivative** measures how quickly a function changes. For $f(x)=x^2$, the slope at any point is $f′(x)=2x$.',
  '',
  '## Example',
  '',
  'At $x=3$, the slope is **6**.',
  '',
  '> Think of the derivative as the slope of a tangent line.',
  '',
  '```python',
  'def slope(x):',
  '    return 2 * x',
  '```',
  '',
  '| x | slope |',
  '|---|---|',
  '| 2 | 4 |',
  '| 3 | 6 |',
].join('\n');

function history(start: number, size: number) {
  return Array.from({ length: size }, (_, index) => {
    const num = index + start;
    return {
      id: `m-${num}`,
      role: num % 2 ? 'assistant' : 'user',
      rawText: `History entry ${num}`,
    };
  });
}

async function fixture(
  page: Page,
  holdResponse?: Promise<void>,
  streamSessionId: string | null = newId,
  holdFiles?: Promise<void>,
) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    try {
      localStorage.setItem('socrates-cookie-consent', 'essential');
    } catch {
      /* Sandboxed figure frames have no storage access. */
    }
    /* Headless containers have no speech backend: utterances fail within
       milliseconds, before the reading state can even paint. The read-aloud
       contract is a user-intent toggle, so tests drive a queue that starts
       speaking and stays up until the row cancels it. */
    try {
      const synth = {
        paused: false,
        pending: false,
        speaking: false,
        speak(utterance: SpeechSynthesisUtterance) {
          synth.speaking = true;
          window.setTimeout(() => utterance.onstart?.({} as SpeechSynthesisEvent), 0);
        },
        cancel() {
          synth.speaking = false;
          synth.pending = false;
        },
        pause() {},
        resume() {},
        getVoices() {
          return [];
        },
      };
      Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
    } catch {
      /* Speech is optional in tests; leave the native queue when locked. */
    }
  });
  let nextPage = 0;
  let userText = '';
  let sent = false;
  let lastRequest:
    | {
        webSearch?: boolean;
        sessionId?: string;
        ephemeral?: boolean;
        mode?: string;
        redoMistakeId?: string;
        clientTurn?: unknown;
        turnId?: unknown;
        messages: { role: string; content: string }[];
      }
    | undefined;
  let visibility: string | null = null;
  let sessionCreates = 0;
  let runningResearch = false;
  let researchJob = {
    id: 'job-fixture',
    query: 'How should I learn calculus?',
    status: 'running',
    plan: ['Review prerequisites'],
    searched: 2,
    sourceCount: 3,
    eventSequence: 1,
  };
  /* The home review chip reads the legacy mistake book. Keep that background
     read hermetic for tests that are not exercising learning data; individual
     learning tests register their own more specific fixtures afterwards. */
  await page.route('**/api/mistakes**', (route) =>
    route.fulfill({ json: { items: [], total: 0 } }),
  );
  await page.route('**/api/knowledge-boundary**', (route) =>
    route.fulfill({
      json: { items: [], summary: { total: 0, fuzzy: 0, internalized: 0, blank: 0 } },
    }),
  );
  await page.route('**/api/v2/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    switch (url.pathname) {
      case '/api/v2/auth/me':
        return route.fulfill({
          json: {
            user: {
              id: 'fixture-user',
              email: 'student@example.test',
              displayName: 'Student',
              preferences: {},
            },
          },
        });
      case '/api/v2/auth/csrf-token':
        return route.fulfill({
          json: { ok: true },
          headers: { 'set-cookie': 'csrf=fixture-token; Path=/; SameSite=Lax' },
        });
      case '/api/v2/config':
        return route.fulfill({ json: { hasBeagleKey: true } });
      case '/api/v2/memory':
        return route.fulfill({ json: { memories: [], nextCursor: null } });
      case '/api/v2/api-keys':
        return route.fulfill({ json: { providers: [] } });
      case '/api/v2/sessions':
        if (request.method() === 'POST') {
          sessionCreates += 1;
          expect(request.headers()['x-csrf-token']).toBe('fixture-token');
          return route.fulfill({ json: { id: newId }, status: 201 });
        }
        return route.fulfill({
          json: {
            sessions: [
              { id: chatId, title: 'Long conversation', updatedAt: cursor.createdAt },
              {
                id: richId,
                title: 'Understanding derivatives',
                updatedAt: new Date().toISOString(),
              },
            ],
          },
        });
      case `/api/v2/sessions/${richId}`:
        return route.fulfill({
          json: {
            id: richId,
            title: 'Understanding derivatives',
            messages: [
              { id: 'example-user', role: 'user', rawText: 'What is a derivative?' },
              { id: 'example-assistant', role: 'assistant', rawText: richAnswer },
            ],
          },
        });
      case `/api/v2/sessions/${richId}/share`:
        if (request.method() === 'POST') visibility = request.postDataJSON().visibility;
        return route.fulfill({ json: { token: visibility ? 'share-fixture' : null, visibility } });
      case '/api/v2/research-jobs':
        if (request.method() === 'POST') {
          runningResearch = true;
          return route.fulfill({ json: { job: researchJob }, status: 201 });
        }
        return route.fulfill({ json: { jobs: runningResearch ? [researchJob] : [] } });
      case '/api/v2/research-jobs/job-fixture/cancel':
        expect(request.method()).toBe('POST');
        researchJob = { ...researchJob, status: 'cancelled', eventSequence: 2 };
        return route.fulfill({ json: { job: researchJob } });
      case '/api/v2/research-jobs/job-fixture':
        return route.fulfill({ json: { job: researchJob } });
      case '/api/v2/users/me/preferences':
        return route.fulfill({ json: { preferences: request.postDataJSON() } });
      case `/api/v2/sessions/${chatId}`:
        expect(url.searchParams.get('tail')).toBe('40');
        return route.fulfill({
          json: {
            id: chatId,
            title: 'Long conversation',
            messages: history(120, 40),
            messagesPage: { cursor, total: 160 },
          },
        });
      case `/api/v2/sessions/${chatId}/messages`:
        nextPage += 1;
        return route.fulfill({
          json: {
            messages: history(120 - 40 * nextPage, 40),
            cursor: nextPage < 3 ? cursor : null,
          },
        });
      case '/api/v2/shares/exam-fixture':
        return route.fulfill({
          json: {
            id: 'exam',
            kind: 'exam',
            messages: [],
            examData: {
              topic: 'Arithmetic exam',
              questions: [{ q: 'What is 2 + 2?', type: 'fill-blank', answers: ['4'] }],
              answers: { 0: '4' },
              submitted: true,
            },
          },
        });
      case `/api/v2/sessions/${newId}`:
        return route.fulfill({
          json: {
            id: newId,
            title: userText,
            messages: [
              { id: 'user', role: 'user', rawText: userText },
              {
                id: 'assistant',
                role: 'assistant',
                rawText: answer,
                summary: 'Applied the power rule.',
              },
            ],
          },
        });
      case '/api/v2/chat/stream': {
        const body = request.postDataJSON();
        const researchTurn = /Deep research mode|深度调研模式/.test(JSON.stringify(body.messages));
        expect(body.sessionId).toBe(streamSessionId ?? undefined);
        expect(body.providerId).toBe('beagle-built-in');
        if (!researchTurn) expect(body.reasoning_effort).toBe('medium');
        expect(body.messages.at(-1).role).toBe('user');
        userText = body.messages.at(-1).content;
        lastRequest = body;
        sent = true;
        if (researchTurn) {
          runningResearch = true;
          researchJob = { ...researchJob, query: userText, status: 'running' };
        }
        await holdResponse;
        return route.fulfill({
          status: 200,
          contentType: 'text/event-stream',
          body:
            [
              ...(streamSessionId === null
                ? []
                : [`event: turn_bound\ndata: ${JSON.stringify({ turnId })}`]),
              ...(researchTurn
                ? [
                    `event: tool_use\ndata: ${JSON.stringify([{ id: 'research-tool-fixture', name: 'start_deep_research', input: { query: userText, format: 'report' } }])}`,
                    `event: tool_result\ndata: ${JSON.stringify({ id: 'research-tool-fixture', name: 'start_deep_research', ok: true, status: 'completed', output: JSON.stringify({ id: researchJob.id, status: researchJob.status, query: userText }) })}`,
                    `data: ${JSON.stringify({ delta: 'Deep research has started.' })}`,
                  ]
                : [
                    `data: ${JSON.stringify({ delta: 'The slope is **2**. ' })}`,
                    'event: turn_summary\ndata: {"summary":"Applied the power rule."}',
                    `data: ${JSON.stringify({ delta: 'The derivative is $2x$.' })}`,
                  ]),
              'data: [DONE]',
            ].join('\n\n') + '\n\n',
        });
      }
      case '/api/v2/scheduled-tasks':
        return route.fulfill({ json: { tasks: [] } });
      case '/api/v2/projects':
        return route.fulfill({ json: { projects: [] } });
      case '/api/v2/project-connectors':
        return route.fulfill({ json: { configured: true, connectors: [], openConnector: false } });
      case '/api/v2/files':
        await holdFiles;
        return route.fulfill({ json: { files: [] } });
      case '/api/v2/artifacts':
        return route.fulfill({ json: { artifacts: [] } });
      case '/api/v2/search':
        return route.fulfill({ json: { hits: [] } });
      case '/api/v2/prompts':
        return route.fulfill({ json: { templates: [] } });
      default:
        return route.fulfill({ status: 404, json: { message: 'Unknown fixture endpoint' } });
    }
  });
  return {
    errors,
    wasSent: () => sent,
    request: () => lastRequest,
    shareVisibility: () => visibility,
    sessionCreates: () => sessionCreates,
  };
}

/* The composer's thinking-effort level is one segment of a radio group. */
const effortGroup = (page: Page) => page.getByRole('radiogroup', { name: 'Reasoning effort' });
const effortLevel = (page: Page, name: string) => effortGroup(page).getByRole('radio', { name });

async function chooseMediumEffort(page: Page) {
  await page.getByRole('button', { name: /Reasoning effort:/ }).click();
  await effortLevel(page, 'Balanced').click();
  await expect(effortLevel(page, 'Balanced')).toBeChecked();
  await page.keyboard.press('Escape');
}

/* Seed the persisted effort choice for conversation tests that should not
   spend their setup steps driving the combined composer model/effort picker. */
async function seedMediumEffort(page: Page) {
  await page.addInitScript(() => {
    try {
      const stored = JSON.parse(localStorage.getItem('socrates-web-chat-options') ?? 'null') as {
        state?: Record<string, unknown>;
        version?: number;
      } | null;
      localStorage.setItem(
        'socrates-web-chat-options',
        JSON.stringify({
          state: { ...stored?.state, reasoning: 'medium' },
          version: stored?.version ?? 0,
        }),
      );
    } catch {
      /* Storage can be unavailable in a sandboxed frame. */
    }
  });
}

test('desktop keeps the composer while docking and sends the selected context', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  let finishResponse = () => {};
  const holdResponse = new Promise<void>((resolve) => {
    finishResponse = resolve;
  });
  const { errors, wasSent, request } = await fixture(page, holdResponse);
  await page.route('**/api/v2/project-connectors', (route) =>
    route.fulfill({
      json: {
        connectors: [
          { id: 'gdrive', name: 'Google Drive', connection: { status: 'connected' } },
          { id: 'notion', name: 'Notion', connection: { status: 'disconnected' } },
        ],
      },
    }),
  );
  await page.goto('/');
  await expect(page).toHaveTitle('Socrates');
  const composer = page.getByRole('textbox', { name: 'Ask anything' });
  await expect(composer).toBeVisible();
  const form = page.locator('[data-composer-root]');
  const homeBox = await form.boundingBox();
  await expect(page.locator('[data-composer-tray-rail]')).toHaveCount(0);
  const openConnectedApps = async () => {
    await page.getByRole('button', { name: 'Tools and attachments' }).click();
    const menu = page.getByRole('menu', { name: 'Tools and attachments' });
    await expect(menu.getByRole('menuitem', { name: 'Connected apps' })).toHaveCount(0);
    await menu.getByRole('menuitem', { name: 'More tools' }).click();
    await menu.getByRole('menuitem', { name: 'Connected apps' }).click();
  };
  await openConnectedApps();
  const entryPicker = page.getByRole('dialog', { name: 'Connected apps' });
  await expect(entryPicker.getByRole('checkbox', { name: 'Google Drive' })).toBeVisible();
  await expect(entryPicker.locator('img')).toHaveCount(1);
  await expect(entryPicker.getByRole('checkbox', { name: 'Notion' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(entryPicker).toBeHidden();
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
  await openConnectedApps();
  const picker = page.getByRole('dialog', { name: 'Connected apps' });
  const googleDrive = picker.getByRole('checkbox', { name: 'Google Drive' });
  await googleDrive.press('Space');
  await expect(googleDrive).toBeChecked();
  await expect(picker.getByRole('checkbox', { name: 'Notion' })).toHaveCount(0);
  await picker.getByRole('button', { name: 'Done' }).click();
  const connector = page.getByRole('button', { name: 'Remove Google Drive from next message' });
  await expect(connector).toBeVisible();
  await composer.fill('How do I differentiate x²?');
  try {
    await composer.press('Enter');
    await expect.poll(wasSent).toBe(true);
    expect(request()?.webSearch).toBe(true);
    expect(request()?.messages.some((message: { role: string; content: string }) => message.role === 'system' && message.content.startsWith('[Current turn instructions]') && message.content.includes('Google Drive'))).toBe(true);
    expect(request()?.messages.at(-1)?.content).toBe('How do I differentiate x²?');
    await expect(connector).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Stop generating' })).toBeVisible();
    expect(await editor.evaluate((node) => node.isConnected)).toBe(true);
    await expect.poll(async () => (await form.boundingBox())!.y).toBeGreaterThan(homeBox!.y + 200);
  } finally {
    finishResponse();
  }
  await expect(page).toHaveURL(`/chat/${newId}`);
  expect(await editor.evaluate((node) => node.isConnected)).toBe(true);
  await expect(page.getByRole('textbox', { name: 'Follow up' })).toBeFocused();
  await expect(page.getByText('The slope is')).toBeVisible();
  await expect(page.getByRole('button', { name: 'View activity' })).toHaveCount(0);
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

test('sending anchors the prompt below the header with reserved space on desktop and phone', async ({
  context,
}, testInfo) => {
  for (const width of [1440, 390]) {
    const page = await context.newPage();
    let finishResponse = () => {};
    const holdResponse = new Promise<void>((resolve) => {
      finishResponse = resolve;
    });
    const { errors } = await fixture(page, holdResponse, chatId);
    await seedMediumEffort(page);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto(`/chat/${chatId}`);
    const composer = page.getByRole('textbox', { name: 'Follow up' });
    const viewport = page.locator('[data-chat-viewport]');
    const user = page.locator('[data-author="user"]').last();
    const offset = () =>
      page.evaluate(() => {
        const scrollport = document.querySelector('[data-chat-viewport]');
        const rows = [...document.querySelectorAll('[data-author="user"]')];
        const bubble = rows.at(-1);
        if (!scrollport || !bubble) return 9999;
        const target = parseFloat(getComputedStyle(scrollport).scrollPaddingBlockStart) || 0;
        return Math.abs(
          bubble.getBoundingClientRect().top - scrollport.getBoundingClientRect().top - target,
        );
      });
    try {
      await composer.fill('Anchor this prompt at the top.');
      await page.getByRole('button', { name: 'Send message' }).click();
      await expect(user).toContainText('Anchor this prompt at the top.');
      await expect.poll(offset, { timeout: 4000 }).toBeLessThanOrEqual(4);
      const reserved = await page.evaluate(() =>
        parseFloat(
          getComputedStyle(document.querySelector('[data-chat-transcript]')!).paddingBottom,
        ),
      );
      expect(reserved).toBeGreaterThan(80);
    } finally {
      finishResponse();
    }
    await expect(page.getByText('The slope is')).toBeVisible();
    await expect.poll(offset, { timeout: 4000 }).toBeLessThanOrEqual(4);
    const remaining = await page.evaluate(() =>
      parseFloat(getComputedStyle(document.querySelector('[data-chat-transcript]')!).paddingBottom),
    );
    expect(remaining).toBeGreaterThan(80);
    expect(
      await viewport.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
    ).toBe(true);
    expect(errors).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath(`send-anchor-${width}.png`),
      animations: 'disabled',
    });
    await page.close();
  }
});

test('surfaces the response-speed fallback notice', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { errors } = await fixture(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      'socrates-web-chat-options',
      JSON.stringify({
        state: { modelId: null, mode: 'chat', reasoning: 'medium', speed: 'fast', directive: null },
        version: 0,
      }),
    );
  });
  await page.route('**/api/v2/chat/stream', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body:
        [
          `event: turn_bound\ndata: ${JSON.stringify({ turnId })}`,
          'event: preference_fallback\ndata: {"preference":"response_speed","requested":"fast","applied":"standard"}',
          `data: ${JSON.stringify({ delta: answer })}`,
          'data: [DONE]',
        ].join('\n\n') + '\n\n',
    }),
  );
  await page.goto('/');
  const composer = page.getByRole('textbox', { name: 'Ask anything' });
  await composer.fill('How do I differentiate x²?');
  await composer.press('Enter');
  await expect(
    page.getByText('This model does not support Fast mode, so this reply is using Standard speed.'),
  ).toBeVisible();
  await expect(page.getByText('The slope is')).toBeVisible();
  expect(errors).toEqual([]);
});

test('fast first reply keeps the focused editor and finishes docking', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  let finishResponse = () => {};
  const holdResponse = new Promise<void>((resolve) => {
    finishResponse = resolve;
  });
  const { errors, wasSent } = await fixture(page, holdResponse);
  /* Pause the dock flight so adoption lands while it is still in-flight: a
     remount would cancel it and drop the marker attribute. */
  await page.addInitScript(() => {
    const original = Element.prototype.animate;
    Element.prototype.animate = function (keyframes, options) {
      const animation = original.call(this, keyframes, options);
      const first = Array.isArray(keyframes) ? keyframes[0] : keyframes;
      if (
        this.querySelector('[data-composer-root]') &&
        first &&
        typeof first === 'object' &&
        String((first as { transform?: unknown }).transform ?? '').includes('translateY(')
      ) {
        this.setAttribute('data-test-dock', '');
        animation.pause();
      }
      return animation;
    };
  });
  await page.goto('/');
  await chooseMediumEffort(page);
  const composer = page.getByRole('textbox', { name: 'Ask anything' });
  await composer.fill('Differentiate x² quickly.');
  const editor = await composer.elementHandle();
  try {
    await composer.press('Enter');
    await expect.poll(wasSent).toBe(true);
    await expect(page.locator('[data-test-dock]')).toHaveCount(1);
  } finally {
    finishResponse();
  }
  await expect(page).toHaveURL(`/chat/${newId}`);
  await expect(page.getByText('The slope is')).toBeVisible();
  expect(await editor.evaluate((node) => node.isConnected)).toBe(true);
  await expect(page.getByRole('textbox', { name: 'Follow up' })).toBeFocused();
  await page.locator('[data-test-dock]').evaluate(async (target) => {
    const animation = target.getAnimations().find((candidate) => candidate.playState === 'paused');
    if (!animation) throw new Error('dock animation missing');
    animation.play();
    await animation.finished;
  });
  expect(errors).toEqual([]);
});

test('scheduled task starters begin an AI scheduling conversation', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  let finishResponse = () => {};
  const holdResponse = new Promise<void>((resolve) => {
    finishResponse = resolve;
  });
  const { errors, wasSent, request } = await fixture(page, holdResponse);
  await page.addInitScript(() => {
    localStorage.setItem(
      'socrates-web-chat-options',
      JSON.stringify({
        state: { reasoning: 'medium' },
        version: 0,
      }),
    );
    localStorage.setItem('socrates-next-draft:fixture-user:new', 'Keep this draft');
  });
  await page.goto('/scheduled');
  await expect(page.getByRole('heading', { name: 'Scheduled tasks' })).toBeVisible();
  const starter = page.getByRole('button', { name: /Daily briefing/ });
  await expect(starter).toBeVisible();
  expect((await starter.boundingBox())?.y).toBeLessThan(360);
  try {
    await starter.click();
    await expect(page).toHaveURL('/');
    await expect.poll(wasSent).toBe(true);
    const prompt = request()?.messages.at(-1)?.content ?? '';
    expect(prompt).toContain('daily scheduled task');
    expect(prompt).toContain('Create a brief daily plan');
    expect(prompt).toContain('Ask me for any missing');
    await expect(page.getByRole('button', { name: 'Stop generating' })).toBeVisible();
    await expect(page.locator('[data-composer-root] textarea')).toHaveValue('Keep this draft');
  } finally {
    finishResponse();
  }
  await expect(page.getByText('The slope is')).toBeVisible();
  await expect(page).toHaveURL(`/chat/${newId}`);
  await expect(page.locator('[data-composer-root] textarea')).toHaveValue('Keep this draft');
  expect(errors).toEqual([]);
});

test('directory skeletons shimmer while loading', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  let releaseFiles = () => {};
  const holdFiles = new Promise<void>((resolve) => {
    releaseFiles = resolve;
  });
  const { errors } = await fixture(page, undefined, newId, holdFiles);
  await page.goto('/library');
  const skeleton = page
    .getByRole('status', { name: 'Loading library items' })
    .locator('[data-slot="skeleton"]')
    .first();
  await expect(skeleton).toBeVisible();
  const sweep = await skeleton.evaluate((element) => {
    const style = getComputedStyle(element, '::after');
    return {
      name: style.animationName,
      image: style.backgroundImage,
    };
  });
  expect(sweep.name).not.toBe('none');
  expect(sweep.image).toContain('linear-gradient');
  releaseFiles();
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('library first use keeps direct upload visible across phone and desktop', async ({
  page,
}, testInfo) => {
  const { errors } = await fixture(page);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto('/library');
    const upload = page.getByRole('button', { name: 'Upload files' });
    await expect(upload).toBeVisible();
    const card = page.locator('[data-slot="library-first-use-card"]');
    if (width < 768) {
      const create = await page.getByRole('button', { name: 'Create', exact: true }).boundingBox();
      expectTouchTarget(create);
      const title = await page.getByRole('heading', { name: 'Library', exact: true }).boundingBox();
      expect(Math.abs(title!.y + title!.height / 2 - create!.y - create!.height / 2)).toBeLessThan(1);
      await expect(card).toBeVisible();
      const box = await card.boundingBox();
      expect(box!.height / box!.width).toBeCloseTo(5 / 7, 1);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`library-first-use-${width}.png`),
      animations: 'disabled',
    });
  }
  const upload = page.getByRole('button', { name: 'Upload files' });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), upload.click()]);
  expect(chooser.isMultiple()).toBe(true);
  expect(errors).toEqual([]);
});

test('learning dashboard shows empty learning states across narrow and desktop widths', async ({
  page,
}, testInfo) => {
  const { errors } = await fixture(page);
  await page.route('**/api/mistakes**', (route) =>
    route.fulfill({ json: { items: [], total: 0 } }),
  );
  await page.route('**/api/knowledge-boundary**', (route) =>
    route.fulfill({
      json: { items: [], summary: { total: 0, fuzzy: 0, internalized: 0, blank: 0 } },
    }),
  );
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
    await page.goto('/learning/knowledge');
    await expect(page.getByRole('heading', { name: 'Learning', exact: true })).toBeVisible();
    const map = page.getByRole('region', { name: 'Topic mind map' });
    await expect(map.getByRole('heading', { name: 'No learning records yet' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Focus topics' })).toHaveCount(0);
    await expect(map.getByRole('link', { name: 'Start in chat' })).toHaveAttribute('href', '/');
    await expect(page.locator('[data-slot="empty"]')).toHaveCount(1);
    await page.getByRole('radio', { name: 'Exercises' }).click();
    await expect(page.getByRole('region', { name: 'AI generated exercises' })).toContainText(
      'No AI exercises yet',
    );
    await expect(page.getByRole('button', { name: 'Generate with AI' })).toBeVisible();
    await expect(page.locator('[data-slot="empty"]')).toHaveCount(1);
    /* The learning center is a dashboard, not a second chat composer. */
    await expect(page.locator('main [data-composer-root]')).toHaveCount(0);
    await expect(page.getByRole('textbox')).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`learning-dashboard-empty-${width}.png`),
      animations: 'disabled',
    });
  }
  expect(errors).toEqual([]);
});

test('mobile settings detail keeps preferences in a flat full-width list', async ({
  page,
}, testInfo) => {
  const { errors } = await fixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/settings/general');
  const group = page
    .locator('[data-settings-section="general"] [data-slot="settings-preference-group"]')
    .first();
  await expect(group).toBeVisible();
  const groupStyles = await group.evaluate((element) => {
    const styles = getComputedStyle(element);
    return {
      backgroundColor: styles.backgroundColor,
      borderTopWidth: styles.borderTopWidth,
      radius: Number.parseFloat(styles.borderTopLeftRadius),
    };
  });
  expect(groupStyles.backgroundColor).toBe('rgba(0, 0, 0, 0)');
  expect(groupStyles.borderTopWidth).toBe('0px');
  expect(groupStyles.radius).toBe(0);
  const rows = group.locator(':scope > div');
  await expect(rows).toHaveCount(2);
  const groupBox = await group.boundingBox();
  const rowBox = await rows.first().boundingBox();
  expect(rowBox!.width).toBe(groupBox!.width);
  const separator = await rows.first().evaluate((element) => {
    const rowStyles = getComputedStyle(element);
    const lineStyles = getComputedStyle(element, '::after');
    return {
      rowBorderTopWidth: rowStyles.borderTopWidth,
      lineHeight: lineStyles.height,
      lineLeft: Number.parseFloat(lineStyles.left),
      lineRight: Number.parseFloat(lineStyles.right),
      lineBackground: lineStyles.backgroundColor,
    };
  });
  expect(separator.rowBorderTopWidth).toBe('0px');
  expect(separator.lineHeight).toBe('1px');
  expect(separator.lineLeft).toBe(0);
  expect(separator.lineRight).toBe(0);
  expect(separator.lineBackground).toBe(await cssVarColor(page, '--border'));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({
    path: testInfo.outputPath('settings-general-mobile-grouped.png'),
    animations: 'disabled',
  });

  await page.route('**/api/v2/account/usage', (route) =>
    route.fulfill({
      json: {
        user: { cancelAtPeriodEnd: false, subscriptionEnd: null },
        plan: { name: 'Pro', price: 0 },
        usage: { sessionCount: 2, providerCount: 0, graphNodes: 0, beagleUsed: 0, beagleLimit: 0 },
      },
    }),
  );
  await page.goto('/settings/account');
  const usage = page.locator('[data-slot="settings-usage-group"]');
  await expect(usage).toBeVisible();
  const usageStyles = await usage.evaluate((element) => {
    const styles = getComputedStyle(element);
    return {
      backgroundColor: styles.backgroundColor,
      radius: Number.parseFloat(styles.borderTopLeftRadius),
    };
  });
  expect(usageStyles.backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
  expect(usageStyles.radius).toBeGreaterThanOrEqual(12);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({
    path: testInfo.outputPath('settings-account-mobile-grouped.png'),
    animations: 'disabled',
  });
  expect(errors).toEqual([]);
});

test('incognito streams ephemeral requests without creating a session or durable turn binding', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { errors, wasSent, request, sessionCreates } = await fixture(page, undefined, null);
  await page.goto('/');
  await page.getByRole('button', { name: 'Temporary chat' }).click();
  await expect(page.getByRole('button', { name: 'Temporary chat' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await chooseMediumEffort(page);
  const composer = page.getByRole('textbox', { name: 'Ask anything' });
  await composer.fill('A private question');
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('socrates-next-draft:fixture-user:new')))
    .toBeNull();
  await composer.press('Enter');
  await expect.poll(wasSent).toBe(true);
  expect(sessionCreates()).toBe(0);
  expect(request()?.ephemeral).toBe(true);
  expect(request()?.sessionId).toBeUndefined();
  expect(request()?.clientTurn).toBeUndefined();
  expect(request()?.turnId).toBeUndefined();
  await expect(page.getByText('The slope is')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Feedback' })).toHaveCount(0);
  await expect(page).toHaveURL('/');
  expect(errors).toEqual([]);
});

test('streaming settles each block once at full opacity and keeps earlier paragraphs mounted', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const { errors } = await fixture(page);
  await page.addInitScript(() => {
    const fetchPage = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (!String(input).endsWith('/api/v2/chat/stream')) return fetchPage(input, init);
      const encoder = new TextEncoder();
      return Promise.resolve(
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              const send = (frame: Record<string, string>) =>
                controller.enqueue(encoder.encode(`data: ${JSON.stringify(frame)}\n\n`));
              send({ reasoning: 'First thought. ' });
              window.addEventListener(
                'fixture-stream-reasoning',
                () => {
                  send({ reasoning: 'Second thought. ' });
                  send({ reasoning: 'Third thought.' });
                },
                { once: true },
              );
              window.addEventListener(
                'fixture-stream-more-reasoning',
                () => {
                  send({ reasoning: ' A late thought.' });
                },
                { once: true },
              );
              window.addEventListener(
                'fixture-stream-answer',
                () => send({ delta: 'First paragraph.' }),
                { once: true },
              );
              window.addEventListener(
                'fixture-stream-next',
                () => send({ delta: ' Still first.\n\nSecond paragraph.' }),
                { once: true },
              );
              window.addEventListener(
                'fixture-stream-burst',
                () => send({ delta: ' stable'.repeat(120) }),
                { once: true },
              );
              window.addEventListener(
                'fixture-stream-finish',
                () => {
                  send({ delta: ' Tail one.' });
                  send({ delta: ' Tail two.' });
                  controller.enqueue(encoder.encode('data: [DONE]\n\n'));
                  controller.close();
                },
                { once: true },
              );
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
      );
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Temporary chat' }).click();
  const composer = page.getByRole('textbox', { name: 'Ask anything' });
  await composer.fill('Write two paragraphs.');
  await composer.press('Enter');
  const message = page.locator('[data-author="assistant"]').last();
  /* Provider reasoning is only a presence signal. Private chain-of-thought
     text never becomes expandable conversation content. */
  await expect(message.locator('details')).toHaveCount(0);
  await expect(message.getByText(/First thought/)).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-stream-reasoning')));
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-stream-more-reasoning')));
  await expect(message.locator('details')).toHaveCount(0);
  await expect(message.getByText(/late thought/)).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-stream-answer')));
  const reply = message.locator('[data-status]').filter({ hasText: 'First paragraph.' });
  const first = reply.locator('p').first();
  await expect(first).toHaveText('First paragraph.');
  await expect(reply).toHaveAttribute('data-status', 'running');
  /* Each block settles once as it opens. The entrance is a transition on the
     block's first style, not an animation: the block keeps still while it
     fills and nothing replays when the next block opens. */
  await expect(first).toHaveCSS('animation-name', 'none');
  await expect(first).toHaveCSS('transition-duration', '0.22s, 0.22s');
  await expect(first).toHaveCSS('opacity', '1');
  await expect(first).toHaveCSS('translate', 'none');
  await first.evaluate((element) => element.setAttribute('data-test-first-block', ''));
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-stream-next')));
  const second = reply.locator('p').nth(1);
  await expect(first).toHaveText('First paragraph. Still first.');
  await expect(second).toHaveText('Second paragraph.');
  await expect(second).toHaveCSS('animation-name', 'none');
  await expect(second).toHaveCSS('opacity', '1');
  expect(await first.evaluate((element) => element.getAnimations().length)).toBe(0);
  await expect(first).toHaveAttribute('data-test-first-block', '');
  expect(await second.evaluate((element) => {
    const caret = getComputedStyle(element, '::after');
    return [caret.content, caret.animationName];
  })).toEqual(['""', 'none']);
  /* A large published batch may cascade through the adaptive stream painter,
     but it must move only forward and settle into the full text. */
  const burst = ' stable'.repeat(120);
  const beforeBurst = await second.evaluate((element) => element.textContent?.length ?? 0);
  const observed = second.evaluate(
    (element, { previous, expected }) =>
      new Promise<number[]>((resolve, reject) => {
        const lengths = new Set<number>();
        const observer = new MutationObserver(() => {
          const length = element.textContent?.length ?? 0;
          if (length > previous) lengths.add(length);
          if (length >= expected) {
            observer.disconnect();
            window.clearTimeout(timer);
            resolve([...lengths]);
          }
        });
        const timer = window.setTimeout(() => {
          observer.disconnect();
          reject(new Error('burst text never completed'));
        }, 5000);
        observer.observe(document, { childList: true, characterData: true, subtree: true });
        element.setAttribute('data-test-burst-observer', '');
      }),
    { previous: beforeBurst, expected: beforeBurst + burst.length },
  );
  await expect(second).toHaveAttribute('data-test-burst-observer', '');
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-stream-burst')));
  const burstLengths = await observed;
  expect(burstLengths.at(-1)).toBe(beforeBurst + burst.length);
  expect(
    burstLengths.every((length, index) => index === 0 || length > burstLengths[index - 1]),
  ).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-stream-finish')));
  await expect(second).toHaveCSS('animation-name', 'none');
  await expect
    .poll(() => second.evaluate((element) => getComputedStyle(element, '::after').content))
    .toBe('none');
  await expect(second).toHaveText(`Second paragraph.${burst} Tail one. Tail two.`);
  expect(errors).toEqual([]);
});

test('streaming keeps inspected work and completed math stable while prose grows', async ({
  page,
}, testInfo) => {
  const { errors } = await fixture(page);
  const issues: string[] = [];
  await page.route('**/api/v2/stt', (route) => route.fulfill({ json: { available: true } }));
  page.on('console', (entry) => {
    if (entry.type() === 'error' || entry.type() === 'warning') {
      const path = new URL(entry.location().url || '/', page.url()).pathname;
      issues.push(path + ' ' + entry.text());
    }
  });
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.addInitScript(() => {
    localStorage.setItem(
      'socrates-web-preferences',
      JSON.stringify({ state: { language: 'zh' }, version: 0 }),
    );
    const original = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (!String(input).endsWith('/api/v2/chat/stream')) return original(input, init);
      const encoder = new TextEncoder();
      return Promise.resolve(
        new Response(
          new ReadableStream({
            start(controller) {
              const send = (data: unknown, event?: string) =>
                controller.enqueue(
                  encoder.encode(
                    (event ? 'event: ' + event + '\n' : '') +
                      'data: ' +
                      JSON.stringify(data) +
                      '\n\n',
                  ),
                );
              send({ reasoning: '正在核对示例中的单位。' });
              window.addEventListener('work', () => {
                send(
                  { summary: '**计算平均速度**\n\n先统一距离和时间的单位，再核对计算结果。' },
                  'turn_summary',
                );
                send(
                  [{ id: 'calc', name: 'code_interpreter', input: { code: 'print(180 / 12)' } }],
                  'tool_use',
                );
              });
              window.addEventListener('prose', () => {
                send(
                  { id: 'calc', status: 'completed', ok: true, durationMs: 1240, output: '15' },
                  'tool_result',
                );
                send({
                  delta:
                    '平均速度是 **15 米/秒**。\n\n用路程 $s$ 除以时间 $t$，得到\n\n$$\\bar{v}=\\frac{s}{t}=\\frac{180}{12}=15\\,\\mathrm{m/s}$$\n\n**换算成千米',
                });
              });
              window.addEventListener('next', () =>
                send({ delta: '/小时**，需要乘以 $3.6$，所以结果是 \\(15 \\times' }),
              );
              window.addEventListener('display-start', () => {
                send({ delta: ' 3.6 = 54\\) 千米/小时。\n\n$$54 = 15 \\times' });
              });
              window.addEventListener('fenced-math', () => {
                send({ delta: ' 3.6$$\n\n```math\n\\underbrace{' });
              });
              window.addEventListener('close-math', () => {
                send({ delta: 'a+b+c+d+e+f+g+h+i+j+k+l+m+n+o+p+q+r+s+t+u+v+w+x+y+z}_{26\\text{ terms}}\n```' });
              });
              window.addEventListener('finish', () => {
                controller.enqueue(encoder.encode('data: [DONE]\n\n'));
                controller.close();
              });
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
      );
    };
  });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/katexPlugins[^/]*\.js/, async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto('/');
  await expect(page).toHaveTitle(/Socrates/i);
  await page.getByRole('button', { name: '临时对话' }).click();
  const composer = page.getByRole('textbox', { name: '有什么想问的？' });
  await composer.fill('跑完 180 米用了 12 秒，平均速度是多少？请给出两种单位。');
  await composer.press('Enter');
  const answer = page.locator('[data-author="assistant"]').last();
  const emit = (name: string) =>
    page.evaluate((event) => window.dispatchEvent(new Event(event)), name);
  await expect(answer.locator('[data-activity-id]')).toHaveText('正在思考');
  await emit('work');
  await expect(answer.locator('[data-activity-id]')).toHaveText('正在运行代码');
  const thinking = answer.locator('[data-turn-summary] [data-turn-disclosure-button]');
  await expect(thinking).toHaveAttribute('aria-expanded', 'false');
  await thinking.press('Enter');
  await expect(answer.getByText('正在核对示例中的单位。')).toBeVisible();
  await emit('prose');
  await expect(answer.locator('strong').last()).toHaveText('换算成千米');
  await expect(answer.locator('[data-typesetting]').first()).toBeVisible();
  release();
  const math = answer.locator('.katex-display .katex').first();
  await expect(math).toBeVisible();
  await expect(math).toHaveCSS('animation-name', 'none');
  await math.evaluate((node) => node.setAttribute('data-persisted', 'true'));
  await expect(thinking).toHaveAttribute('aria-expanded', 'true');
  const toggle = answer.getByRole('button', { name: /已运行代码/ });
  await toggle.click();
  await expect(answer.locator('[data-execution-panel]')).toContainText('print(180 / 12)');
  await emit('next');
  await expect(answer.getByText(/所以结果是 ⋯/)).toBeVisible();
  await expect(answer.locator('[data-execution-panel]')).toContainText('print(180 / 12)');
  await emit('display-start');
  const pending = answer.locator('[data-typesetting]');
  await expect(pending).toBeVisible();
  await expect(pending).toHaveCSS('display', 'block');
  await expect(pending).toHaveCSS('animation-name', 'none');
  await expect(answer).not.toContainText('54 = 15');
  const reserved = (await pending.boundingBox())!.height;
  await emit('fenced-math');
  await expect(answer.locator('.katex')).toHaveCount(6);
  const rendered = (await answer.locator('.katex-display').nth(1).boundingBox())!.height;
  expect(Math.abs(rendered - reserved)).toBeLessThan(4);
  await expect(answer.locator('[data-typesetting]')).toBeVisible();
  await expect(answer).not.toContainText('underbrace');
  await emit('close-math');
  await expect(answer.locator('.katex')).toHaveCount(7);
  await expect(answer.locator('[data-typesetting]')).toHaveCount(0);
  await emit('finish');
  await expect(answer.locator('[data-status="running"]')).toHaveCount(0);
  await expect(math).toHaveAttribute('data-persisted', 'true');
  await expect(answer.locator('.katex-error, [data-activity-id]')).toHaveCount(0);
  await expect(answer.locator('[data-execution-panel]')).toBeVisible();
  await expect(page.locator('vite-error-overlay')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('work-math.png'), animations: 'disabled' });
  await toggle.press('Space');
  await expect(answer.locator('[data-execution-panel]')).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(toggle).toBeVisible();
  expectTouchTarget(await toggle.boundingBox());
  await toggle.blur();
  const wide = answer.locator('.katex-display').last();
  await wide.scrollIntoViewIfNeeded();
  const dimensions = await wide.evaluate((node) => {
    node.scrollLeft = 0;
    const base = node.querySelector('.katex-html > :first-child')!;
    return {
      overflow: node.scrollWidth - node.clientWidth,
      start: base.getBoundingClientRect().left - node.getBoundingClientRect().left,
    };
  });
  expect(dimensions.overflow).toBeGreaterThan(0);
  expect(dimensions.start).toBeGreaterThanOrEqual(-1);
  await wide.evaluate((node) => { node.scrollLeft = node.scrollWidth; });
  await expect.poll(() => wide.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
  await wide.evaluate((node) => { node.scrollLeft = 0; });
  await page.screenshot({
    path: testInfo.outputPath('work-math-phone.png'),
    animations: 'disabled',
  });
  expect(issues).toEqual([]);
  expect(errors).toEqual([]);
});

test('a hidden-only saved conversation does not strand the composer', async ({ page }) => {
  const { errors } = await fixture(page);
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Legacy summary',
        messages: [
          {
            id: 'legacy-summary',
            role: 'system',
            rawText: '[Context summary — 4 earlier messages compressed]',
            type: 'summary',
          },
        ],
      },
    }),
  );
  await page.goto(`/chat/${richId}`);
  const composer = page.getByRole('textbox', { name: 'Follow up' });
  await expect(composer).toBeVisible();
  await composer.fill('继续');
  await expect(composer).toHaveValue('继续');
  expect(errors).toEqual([]);
});

test('find reveals the exact line in a long answer and keeps nearby matches still', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await fixture(page);
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Reading',
        messages: [
          ...history(0, 2),
          {
            id: 'long-answer',
            role: 'assistant',
            rawText: 'Before.\n\n'.repeat(20) + '定位第一处\n\n定位第二处\n\n' + 'After.\n\n'.repeat(80),
          },
        ],
      },
    }),
  );
  await page.goto(`/chat/${richId}`);
  const editor = page.getByRole('textbox', { name: 'Follow up' });
  await editor.press('ControlOrMeta+f');
  const find = page.getByRole('searchbox');
  await expect(find).toBeFocused();
  const bar = page.locator('[data-find-control]');
  const initial = await bar.boundingBox();
  await find.fill('定位');
  await expect(bar.getByText('1/2')).toBeVisible();
  expect((await bar.boundingBox())!.width).toBe(initial!.width);
  const line = (await page.getByText('定位第一处', { exact: true }).boundingBox())!;
  expect(line.y).toBeGreaterThan(initial!.y + initial!.height);
  expect(line.y + line.height).toBeLessThan((await page.locator('[data-chat-footer]').boundingBox())!.y);
  const position = () => page.locator('[data-chat-viewport]').evaluate((node) => node.scrollTop);
  const before = await position();
  await find.press('Enter');
  await expect(bar.getByText('2/2')).toBeVisible();
  expect(await position()).toBe(before);
  await page.screenshot({ path: testInfo.outputPath('mobile-find.png'), animations: 'disabled' });
  await find.press('Escape');
  await expect(editor).toBeFocused();
});

test('chat motion follows control visibility and keeps the mobile editor stable', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'light' });
  await page.addInitScript(() => localStorage.setItem('mantine-color-scheme-value', 'auto'));
  const { errors } = await fixture(page);
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Motion review',
        messages: history(0, 30),
      },
    }),
  );
  await page.goto(`/chat/${richId}`);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const viewport = page.locator('[data-chat-viewport]');
  await expect(page.locator('[aria-busy]').filter({ has: viewport }).last()).toHaveAttribute(
    'aria-busy',
    'false',
  );
  await expect(page.getByText('History entry 29', { exact: true })).toBeInViewport();
  const latest = page.getByLabel('Scroll to bottom');
  await expect(latest).toHaveCSS('animation-name', 'none');
  await expect(latest).toBeDisabled();
  await expect(latest).toHaveCSS('opacity', '0');
  await expect(latest).toHaveCSS('visibility', 'visible');
  const scrollAway = () =>
    viewport.evaluate((element) => {
      element.scrollTop = 0;
    });
  await scrollAway();
  await expect(latest).toBeEnabled();
  await expect(latest).toHaveCSS('opacity', '1');
  await latest.click();
  await expect(latest).toBeDisabled();
  await expect(latest).toHaveCSS('opacity', '0');
  await expect(latest).toHaveCSS('visibility', 'visible');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await scrollAway();
  await expect(latest).toBeEnabled();
  await expect(latest).toHaveCSS('animation-name', 'none');
  await latest.click();
  await expect(latest).toBeDisabled();
  await expect(latest).toHaveCSS('opacity', '0');
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  const find = page.getByRole('searchbox', { name: 'Find in conversation' });
  await page.getByRole('button', { name: 'Find in conversation' }).click();
  await expect(find).toBeFocused();
  const control = page.locator('[data-find-control]');
  await expect(control).not.toHaveCSS('animation-name', 'none');
  await expect(control).toHaveCSS('animation-duration', '0.18s');
  await find.fill('History entry 12');
  await expect(page.getByText('1/1', { exact: true })).toBeVisible();
  await expect(page.getByText('History entry 12', { exact: true })).toBeInViewport();
  await page.screenshot({
    path: testInfo.outputPath('desktop-light-chat-find.png'),
    animations: 'disabled',
  });
  await find.press('Escape');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const editor = page.getByRole('textbox', { name: 'Follow up' });
  await editor.focus();
  await expect(editor).toBeFocused();
  await expect(editor).toHaveCSS('transition-property', 'height, text-indent');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(() => editor.evaluate((element) =>
    Math.max(...getComputedStyle(element).transitionDuration.split(',').map(value => parseFloat(value))),
  )).toBeLessThanOrEqual(0.001);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const shell = page.locator('[data-phone-chat]');
  await expect(shell).toBeVisible();
  const keyboard = await shell.evaluate((element) => {
    const visual = window.visualViewport!;
    Object.defineProperty(visual, 'height', { configurable: true, value: 520 });
    visual.dispatchEvent(new Event('resize'));
    const keyboardHeight = element.getBoundingClientRect().height;
    const customHeight = element.style.getPropertyValue('--sc-chat-screen');
    Reflect.deleteProperty(visual, 'height');
    visual.dispatchEvent(new Event('resize'));
    return {
      keyboardHeight,
      customHeight,
      restoredHeight: element.style.getPropertyValue('--sc-chat-screen'),
    };
  });
  expect(keyboard.customHeight).toBe('520px');
  expect(keyboard.keyboardHeight).toBeCloseTo(520, 0);
  expect(keyboard.restoredHeight).toBe('');
  await expect(editor).toBeFocused();

  const openNav = page.getByRole('button', { name: 'Open navigation' });
  await openNav.click();
  const drawer = page.getByRole('dialog', { name: 'Navigation' });
  const scrim = page.locator('[data-slot="drawer-backdrop"]');
  await expect(drawer).toHaveCSS('backdrop-filter', 'none');
  await expect(scrim).toHaveCSS('backdrop-filter', 'none');
  expect((await drawer.boundingBox())!.width).toBeLessThan(page.viewportSize()!.width * 0.82);
  await page.screenshot({
    path: testInfo.outputPath('mobile-dark-navigation.png'),
    animations: 'disabled',
  });
  await page.keyboard.press('Escape');
  await expect(openNav).toBeFocused();
  expect(errors).toEqual([]);
});

test('phone conversation keeps controls compact around a multiline draft', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await fixture(page);
  await page.goto(`/chat/${richId}`);
  await expect(page.getByText(/Socrates can make mistakes|Socrates 可能会出错/)).toHaveCount(0);
  const input = page.getByRole('textbox', { name: 'Follow up' });
  const composer = page.locator('[data-composer-root]');
  await expect(input).toBeVisible();
  await expect(composer).toHaveAttribute('data-composer-compact', 'true');
  await expect.poll(async () => (await composer.boundingBox())!.height).toBe(56);
  const resting = (await composer.boundingBox())!;
  for (const button of await page.locator('[data-thread-actions] button:visible, [data-composer-root] button:visible').all()) {
    expectTouchTarget(await button.boundingBox());
  }
  await input.focus();
  await expect(composer).not.toHaveAttribute('data-composer-compact', 'true');
  await expect.poll(async () => (await composer.boundingBox())!.height).toBe(96);
  const picker = composer.getByRole('button', { name: /Reasoning effort:/ });
  await expect(picker).toBeVisible();
  expectTouchTarget(await picker.boundingBox());
  await picker.click();
  await expect(page.locator('[data-slot="model-selector"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await input.fill('First line\nSecond line');
  await expect(input).toHaveValue('First line\nSecond line');
  await input.fill('Short');
  await expect(input).toBeFocused();
  await expect(picker).toBeVisible();
  await input.blur();
  // A nonempty unsent draft keeps its writer open, even after focus leaves.
  await expect.poll(async () => (await composer.boundingBox())!.height).toBe(96);
  await expect(input).toHaveValue('Short');
  await input.clear();
  await expect(input).toBeFocused();
  await input.blur();
  await expect(composer).toHaveAttribute('data-composer-compact', 'true');
  await expect.poll(async () => (await composer.boundingBox())!.height).toBe(resting.height);
});

test('mobile chrome keeps the title clear and the reading surface quiet', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const { errors } = await fixture(page);
  await page.goto(`/chat/${richId}`);
  const options = page.getByRole('button', { name: 'Conversation options' });
  const threadActions = page.locator('[data-thread-actions]');
  const create = threadActions.getByRole('button', { name: 'New chat', exact: true });
  await expect(create).toBeVisible();
  await expect(options).toBeVisible();
  /* The reference phone header keeps share beside the other thread actions. */
  await expect(threadActions.getByRole('button', { name: 'Share this conversation' })).toBeVisible();
  const [createBox, optionsBox] = await Promise.all([create.boundingBox(), options.boundingBox()]);
  expect(createBox!.x + createBox!.width).toBeLessThanOrEqual(optionsBox!.x);
  await options.click();
  await expect(page.getByRole('menuitem', { name: 'Share this conversation' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'New chat', exact: true })).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: 'Find in conversation' })).toBeVisible();
  await page.keyboard.press('Escape');

  const assistant = page.locator('[data-author="assistant"]').last();
  const user = page.locator('[data-author="user"]').first();
  const userBubble = user.locator('[data-slot="message-content"]');
  /* Match the production reading surface and verify the bubble contrast. */
  const darkBubble = await cssVarColor(page, '--default');
  const darkBubbleInk = await cssVarColor(page, '--default-foreground');
  await expect(userBubble).toHaveCSS('background-color', darkBubble);
  await expect(userBubble).toHaveCSS('color', darkBubbleInk);
  expect(await contrastRatio(page, darkBubble, darkBubbleInk)).toBeGreaterThanOrEqual(4.5);
  await expect(userBubble).toHaveCSS('border-radius', '22px');
  await expect(userBubble).toHaveCSS('padding', '10px 16px');
  const mobileBubbleType = await userBubble.evaluate((element) => {
    const style = getComputedStyle(element);
    return parseFloat(style.lineHeight) / parseFloat(style.fontSize);
  });
  expect(mobileBubbleType).toBeGreaterThanOrEqual(1.375);
  expect(mobileBubbleType).toBeLessThanOrEqual(1.7);
  await expect(userBubble).toHaveCSS('max-width', '70%');
  await expect(assistant.locator('p').first()).toHaveCSS('font-size', '17px');
  await expect(assistant.locator('p').first()).toHaveCSS('line-height', '27.625px');
  await expect(assistant.locator('h2').first()).toHaveCSS('font-size', '21px');
  await expect(assistant.locator('h2').first()).toHaveCSS('line-height', '29px');
  const quote = assistant.locator('blockquote').first();
  await expect(quote).toHaveCSS('border-left-width', '0px');
  await expect(quote).toHaveCSS('color', await cssVarColor(page, '--foreground'));
  await expect
    .poll(() =>
      quote.evaluate((element) => {
        const bar = getComputedStyle(element, '::before');
        return `${bar.width} ${bar.backgroundColor} ${bar.borderRadius}`;
      }),
    )
    .toBe(`4px ${await cssVarColor(page, '--border')} 2px`);
  await expect(assistant.locator('pre').first()).toHaveCSS('background-color', await cssVarColor(page, '--surface-secondary'));
  await expect(assistant.locator('pre').first()).toHaveCSS('font-size', '15px');
  await expect(assistant.locator('pre').first()).toHaveCSS('line-height', '22px');
  const codeHeader = assistant.locator('[data-slot="code-block-header"]').first();
  await expect(codeHeader).toHaveCSS('height', '49px');
  await expect(codeHeader).toHaveCSS('background-color', await cssVarColor(page, '--surface-secondary'));
  expectTouchTarget(await codeHeader.getByRole('button', { name: 'Copy code' }).boundingBox());
  expectTouchTarget(await assistant.getByRole('button', { name: 'Copy table' }).boundingBox());
  for (const turn of [user, assistant]) {
    const copyBox = await turn.getByRole('button', { name: 'Copy message' }).boundingBox();
    expect(Math.round(copyBox!.width)).toBe(36);
    expect(Math.round(copyBox!.height)).toBe(36);
  }
  const tableMetrics = await assistant
    .locator('[data-slot="markdown-table"]')
    .evaluate((element) => {
      const style = getComputedStyle(element);
      const header = element.querySelector('th');
      const headerStyle = header ? getComputedStyle(header) : null;
      const table = element.querySelector('table');
      const cell = element.querySelector('td');
      const cellStyle = cell ? getComputedStyle(cell) : null;
      return {
        background: style.backgroundColor,
        borderWidth: style.borderTopWidth,
        headerBackground: headerStyle?.backgroundColor,
        headerPosition: headerStyle?.position,
        headerMinWidth: headerStyle?.minWidth,
        fontSize: table ? getComputedStyle(table).fontSize : null,
        lineHeight: table ? getComputedStyle(table).lineHeight : null,
        cellPadding: cellStyle?.padding,
        cellBorder: cellStyle?.borderBottom,
      };
    });
  expect(tableMetrics).toEqual({
    background: 'rgba(0, 0, 0, 0)',
    borderWidth: '0px',
    headerBackground: 'rgba(0, 0, 0, 0)',
    headerPosition: 'static',
    headerMinWidth: '128px',
    fontSize: '14px',
    lineHeight: '26px',
    cellPadding: '10px 24px 10px 0px',
    cellBorder: `1px solid ${await cssVarColor(page, '--separator')}`,
  });
  await page.screenshot({
    path: testInfo.outputPath('mobile-dark-chat-markdown.png'),
    animations: 'disabled',
  });

  await page.goto('/');
  await expect(page.getByRole('textbox', { name: 'Ask anything' })).toBeVisible();
  await page.getByRole('button', { name: 'Open navigation' }).click();
  const drawer = page.getByRole('dialog', { name: 'Navigation' });
  const home = drawer.getByRole('link', { name: 'Home', exact: true });
  await expect(home).toHaveAttribute('aria-current', 'page');
  await expect(home).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  expect(errors).toEqual([]);
});

test('mobile chat header keeps only its navigation and thread controls', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('mantine-color-scheme-value', 'auto'));
  const { errors } = await fixture(page);
  await page.goto('/');
  const header = page.locator('header[data-chat-header]:visible');
  await expect(header).toBeVisible();
  const openNav = header.getByRole('button', { name: 'Open navigation' });
  const navBox = await openNav.boundingBox();
  expectTouchTarget(navBox);
  await expect(openNav).toHaveCSS('border-radius', '9999px');
  await expect(openNav).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(openNav).toHaveCSS('box-shadow', 'none');
  const hairline = await openNav.evaluate((element) =>
    parseFloat(getComputedStyle(element).borderTopWidth),
  );
  expect(hairline).toBe(0);
  const navIcon = await openNav.locator('svg').boundingBox();
  expect(Math.round(navIcon!.width)).toBe(20);
  expect(Math.round(navIcon!.height)).toBe(20);
  await expect(header.getByRole('radiogroup', { name: 'Conversation mode' })).toHaveCount(0);
  await expect(header.getByRole('link', { name: 'Socrates', exact: true })).toHaveCount(0);
  const incognito = header.getByRole('button', { name: 'Temporary chat' });
  await expect(incognito).toBeVisible();
  const incognitoBox = await incognito.boundingBox();
  expectTouchTarget(incognitoBox);
  await expect(incognito).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const viewport = page.locator('[data-chat-viewport]');
  await expect(viewport).toHaveCSS('scrollbar-width', 'none');
  await expect(page.locator('html')).toHaveCSS('scrollbar-width', 'none');
  await page.screenshot({
    path: testInfo.outputPath('mobile-header-dark.png'),
    animations: 'disabled',
  });
  await expect(page.getByRole('heading', { name: /What's on your mind today\?/ })).toBeVisible();
  await openNav.click();
  const drawer = page.getByRole('dialog', { name: 'Navigation' });
  await expect(drawer.getByRole('radiogroup')).toHaveCount(0);
  await expect(drawer.getByRole('radio')).toHaveCount(0);
  const newChat = drawer.getByRole('link', { name: 'New chat', exact: true });
  await expect(newChat).toHaveAttribute('aria-current', 'page');
  expectTouchTarget(await newChat.boundingBox());
  await page.keyboard.press('Escape');
  /* The conversation header keeps the same compact bare chrome. */
  await page.goto(`/chat/${richId}`);
  const threadHeader = page.locator('header[data-chat-header]:visible');
  await expect(threadHeader).toBeVisible();
  await expect(threadHeader.getByRole('radiogroup', { name: 'Conversation mode' })).toHaveCount(0);
  const threadNav = threadHeader.getByRole('button', { name: 'Open navigation' });
  const threadNavBox = await threadNav.boundingBox();
  expect(threadNavBox!.x).toBeGreaterThanOrEqual(8);
  expect(threadNavBox!.x).toBeLessThanOrEqual(16);
  expectTouchTarget(threadNavBox);
  await expect(threadNav).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(threadNav).toHaveCSS('border-radius', '9999px');
  await expect(threadHeader.getByRole('button', { name: 'Conversation options' })).toBeVisible();
  /* The reference phone header keeps share beside the other thread actions. */
  await expect(threadHeader.getByRole('button', { name: 'Share this conversation' })).toBeVisible();
  /* Light scheme keeps the same bare geometry on the light canvas. */
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(threadNav).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await page.goto('/');
  await expect(page.getByRole('textbox', { name: 'Ask anything' })).toBeVisible();
  const lightHeader = page.locator('header[data-chat-header]:visible');
  await expect(lightHeader.getByRole('radiogroup', { name: 'Conversation mode' })).toHaveCount(0);
  await expect(lightHeader.getByRole('button', { name: 'Open navigation' })).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('mobile-header-light.png'),
    animations: 'disabled',
  });
  /* Desktop keeps the thin 16% scrollbar and the mobile scrollbar rule does
     not leak past the phone breakpoint. */
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  const desktopViewport = page.locator('[data-chat-viewport]');
  await expect(desktopViewport).toHaveCSS('scrollbar-width', 'thin');
  await expect(page.locator('html')).toHaveCSS('scrollbar-width', 'thin');
  expect(
    await page.locator('html').evaluate((element) => getComputedStyle(element).scrollbarColor),
  ).not.toBe('auto');
  expect(errors).toEqual([]);
});

test('conversation prose and message actions use the production reading system', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('mantine-color-scheme-value', 'auto'));
  await page.addInitScript(() => {
    type CapturedClipboard = { plainText: string; htmlText: string; types: string[] } | null;
    const host = window as unknown as { __capturedClipboard: CapturedClipboard };
    host.__capturedClipboard = null;
    const capture = async (items: readonly ClipboardItem[]) => {
      const item = items[0];
      const read = async (type: string) =>
        item?.types.includes(type) ? (await item.getType(type)).text() : '';
      host.__capturedClipboard = {
        plainText: await read('text/plain'),
        htmlText: await read('text/html'),
        types: [...(item?.types ?? [])],
      };
    };
    Object.defineProperty(navigator.clipboard, 'write', { configurable: true, value: capture });
    Object.defineProperty(navigator.clipboard, 'writeText', {
      configurable: true,
      value: async (text: string) => {
        host.__capturedClipboard = { plainText: text, htmlText: '', types: ['text/plain'] };
      },
    });
  });
  const { errors } = await fixture(page);
  const transcriptAnswer = [
    '## Sample Heading',
    '',
    'A paragraph with **bold**, [linked text](https://example.com), and `inline code`.',
    '',
    'A second consecutive paragraph.',
    '',
    '- First item',
    '- Second item',
    '',
    'Task list:',
    '',
    '- [x] Finished task',
    '- [ ] Open task',
    '',
    '```python',
    'print("Hello, world!")',
    '```',
    '',
    '> This is a blockquote.',
    '',
    '$$',
    'x^2 + y^2 = z^2',
    '$$',
    '',
    '---',
    '',
    '| Name | Value |',
    '| --- | ---: |',
    '| Alice | 10.5% |',
  ].join('\n');
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Transcript sample',
        messages: [
          { id: 'sample-user', role: 'user', rawText: 'Show a markdown sample.' },
          { id: 'sample-assistant', role: 'assistant', rawText: transcriptAnswer },
        ],
      },
    }),
  );
  await page.goto(`/chat/${richId}`);
  await expect(page.getByRole('heading', { name: 'Sample Heading' })).toBeVisible();
  const transcript = page.locator('[data-chat-transcript]');
  const user = page.locator('[data-author="user"]').first();
  const assistant = page.locator('[data-author="assistant"]').last();
  const bubble = user.locator('[data-slot="message-content"]');
  const column = await assistant.boundingBox();
  const bubbleBox = await bubble.boundingBox();
  const assistantBox = await assistant.boundingBox();
  expect(Math.round(column!.width)).toBe(768);
  await expect(transcript).toHaveCSS('padding-top', '32px');
  /* DESIGN.md specifies the tinted user bubble in each scheme. Verify
     its actual foreground and background as well as their contrast. */
  const bubbleFill = await cssVarColor(page, '--default');
  const bubbleInk = await cssVarColor(page, '--default-foreground');
  await expect(bubble).toHaveCSS('background-color', bubbleFill);
  await expect(bubble).toHaveCSS('color', bubbleInk);
  expect(await contrastRatio(page, bubbleFill, bubbleInk)).toBeGreaterThanOrEqual(4.5);
  await expect(bubble).toHaveCSS('border-radius', '22px');
  await expect(bubble).toHaveCSS('padding', '10px 16px');
  await expect(bubble).toHaveCSS('font-size', '17px');
  const bubbleType = await bubble.evaluate((element) => {
    const style = getComputedStyle(element);
    return parseFloat(style.lineHeight) / parseFloat(style.fontSize);
  });
  expect(bubbleType).toBeGreaterThanOrEqual(1.4);
  expect(bubbleType).toBeLessThanOrEqual(1.7);
  expect(Math.abs(bubbleBox!.x + bubbleBox!.width - (column!.x + column!.width))).toBeLessThan(1.5);
  expect(bubbleBox!.width).toBeLessThanOrEqual(column!.width * 0.7 + 1);
  /* The hidden user action row reserves its own strip so hover actions do not
     shift the conversation. Perceived turn spacing stays compact, not exact
     third-party geometry. */
  const userActions = user.locator('[data-turn-actions]');
  const actionBox = await userActions.boundingBox();
  const firstReply = await assistant.locator('h2, p').first().boundingBox();
  const perceivedGap = firstReply!.y - (bubbleBox!.y + bubbleBox!.height);
  expect(actionBox!.y).toBeGreaterThanOrEqual(bubbleBox!.y + bubbleBox!.height);
  expect(assistantBox!.y).toBeGreaterThanOrEqual(actionBox!.y + actionBox!.height - 1);
  expect(perceivedGap).toBeGreaterThanOrEqual(40);
  expect(perceivedGap).toBeLessThanOrEqual(80);
  await expect(userActions).toHaveCSS('opacity', '0');
  await expect(userActions.getByRole('button')).toHaveCount(4);
  expect(
    await userActions.getByRole('button').evaluateAll((buttons) =>
      buttons.map((button) => button.getAttribute('aria-label')),
    ),
  ).toEqual(['Copy message', 'Edit message', 'Share prompt', 'More actions']);
  const copyUser = userActions.getByRole('button', { name: 'Copy message' });
  await expect(copyUser).toBeAttached();
  await expect(userActions.getByRole('button', { name: 'Edit message' })).toBeAttached();
  await expect(userActions.getByRole('button', { name: 'Share prompt' })).toBeAttached();
  const userMore = userActions.getByRole('button', { name: 'More actions' });
  await userMore.press('Enter');
  const userMenu = page.getByRole('menu', { name: 'More actions' });
  await expect(userMenu.getByRole('menuitem', { name: 'Delete message' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(userMore).toBeFocused();
  await user.hover();
  await copyUser.click();
  await expect.poll(() => page.evaluate(() => (
    window as unknown as { __capturedClipboard?: { plainText: string } }
  ).__capturedClipboard?.plainText)).toBe('Show a markdown sample.');
  /* Prose and markdown surfaces. */
  const paragraph = assistant.locator('p').first();
  await expect(paragraph).toHaveCSS('font-size', '17px');
  await expect(paragraph).toHaveCSS('line-height', '27.625px');
  await expect(paragraph.locator('strong')).toHaveCSS('font-weight', '600');
  const heading = assistant.getByRole('heading', { name: 'Sample Heading' });
  await expect(heading).toHaveCSS('font-size', '21px');
  await expect(heading).toHaveCSS('line-height', '29px');
  await expect(heading).toHaveCSS('font-weight', '600');
  const inlineLink = paragraph.getByRole('link', { name: 'linked text' });
  await expect(inlineLink).toHaveCSS('color', await cssVarColor(page, '--accent-soft-foreground'));
  await expect(inlineLink).toHaveCSS('font-weight', '500');
  await expect(inlineLink).toHaveCSS('text-decoration-line', 'none');
  await inlineLink.hover();
  await expect(inlineLink).toHaveCSS('text-decoration-line', 'underline');
  await expect(inlineLink).toHaveCSS('text-decoration-style', 'dashed');
  await expect(inlineLink).toHaveCSS('text-decoration-thickness', '0.5px');
  await expect(inlineLink).toHaveCSS('text-underline-offset', '2px');
  await page.mouse.move(0, 0);
  const inlineCode = paragraph.locator('code');
  await expect(inlineCode).toHaveCSS(
    'background-color',
    await cssVarColor(page, '--fill'),
  );
  await expect(inlineCode).toHaveCSS('color', await cssVarColor(page, '--foreground'));
  await expect(inlineCode).toHaveCSS('font-size', '15.64px');
  await expect(inlineCode).toHaveCSS('line-height', '27px');
  await expect(inlineCode).toHaveCSS('font-weight', '400');
  await expect(inlineCode).toHaveCSS('padding', '1px 6px');
  await expect(inlineCode).toHaveCSS('border-radius', '6px');
  await expect(inlineCode).toHaveCSS('border-top-width', '0px');
  const secondParagraph = assistant.getByText('A second consecutive paragraph.');
  await expect(secondParagraph).toHaveCSS('margin-top', '16px');
  await expect(secondParagraph).toHaveCSS('margin-bottom', '16px');
  const list = assistant.locator('ul:not(.contains-task-list)');
  await expect(list).toHaveCSS('padding-left', '26px');
  await expect(list.locator('li').nth(1)).toHaveCSS('margin-top', '0px');
  const tasks = assistant.locator('ul.contains-task-list');
  await expect(tasks).toHaveCSS('padding-left', '0px');
  await expect(tasks.locator('li').first()).toHaveCSS('padding-left', '0px');
  const checkedTask = tasks.locator('[data-state="checked"]').first();
  const uncheckedTask = tasks.locator('[data-state="unchecked"]').first();
  await expect(checkedTask).toHaveCSS('width', '14px');
  await expect(checkedTask).toHaveCSS('height', '14px');
  await expect(checkedTask).toHaveCSS('margin-right', '6px');
  await expect(checkedTask).toHaveCSS('vertical-align', '-2px');
  await expect(checkedTask).toHaveCSS('background-color', await cssVarColor(page, '--default'));
  await expect(uncheckedTask).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(checkedTask).toHaveAttribute('role', 'checkbox');
  await expect(checkedTask).toHaveAttribute('aria-checked', 'true');
  await expect(uncheckedTask).toHaveAttribute('aria-label', 'Task unchecked');
  const quote = assistant.locator('blockquote');
  await expect(quote).toHaveCSS('color', await cssVarColor(page, '--foreground'));
  await expect(quote).toHaveCSS('line-height', '25px');
  await expect(quote.locator('p').first()).toHaveCSS('line-height', '26px');
  await expect(quote).toHaveCSS('padding', '8px 0px 8px 24px');
  expect(Math.round((await quote.boundingBox())!.height)).toBe(42);
  await expect(quote).toHaveCSS('border-left-width', '0px');
  await expect
    .poll(() =>
      quote.evaluate((element) => {
        const bar = getComputedStyle(element, '::before');
        return `${bar.width} ${bar.backgroundColor} ${bar.borderRadius}`;
      }),
    )
    .toBe(`4px ${await cssVarColor(page, '--border')} 2px`);
  /* The code header and source share a surface and keep their actions reachable. */
  const codeHeader = assistant.locator('[data-slot="code-block-header"]');
  await expect(codeHeader).toHaveCSS('height', '49px');
  await expect(codeHeader).toHaveCSS('background-color', await cssVarColor(page, '--surface-secondary'));
  await expect(codeHeader).toHaveCSS('border-top-left-radius', `${await cssVarPixels(page, '--radius-2xl')}px`);
  await expect(codeHeader.locator('[data-slot="code-language"]')).toHaveCSS('font-size', '15px');
  await expect(codeHeader.locator('[data-slot="code-language"]')).toHaveCSS(
    'color',
    await cssVarColor(page, '--foreground'),
  );
  const wrapCode = codeHeader.getByRole('button', { name: 'Enable word wrap' });
  const copyCode = codeHeader.getByRole('button', { name: 'Copy code' });
  const runCode = codeHeader.getByRole('button', { name: 'Run code' });
  await expect(copyCode).toHaveCSS('width', '36px');
  await expect(copyCode).toHaveCSS('height', '36px');
  await expect(copyCode).toHaveCSS('color', await cssVarColor(page, '--foreground'));
  await expect(runCode).toBeDisabled();
  await expect(runCode).toHaveCSS('height', '36px');
  await expect(runCode).toHaveCSS('padding', '0px 12px');
  await expect(runCode).toHaveCSS('opacity', '0.4');
  await expect(runCode).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
  const pre = assistant.locator('pre');
  await expect(pre).toHaveCSS('background-color', await cssVarColor(page, '--surface-secondary'));
  await expect(pre).toHaveCSS('color', await cssVarColor(page, '--foreground'));
  await expect(pre).toHaveCSS('font-size', '15px');
  await expect(pre).toHaveCSS('line-height', '22px');
  await expect(pre).toHaveCSS('padding', '0px 20px 12px');
  await expect(pre).toHaveCSS('border-bottom-left-radius', `${await cssVarPixels(page, '--radius-2xl')}px`);
  const headerBox = await codeHeader.boundingBox();
  const preBox = await pre.boundingBox();
  const wrapBox = await wrapCode.boundingBox();
  const copyBox = await copyCode.boundingBox();
  const runBox = await runCode.boundingBox();
  expect(Math.abs(preBox!.y - (headerBox!.y + headerBox!.height))).toBeLessThan(1);
  expect(Math.abs(copyBox!.x - (wrapBox!.x + wrapBox!.width) - 1)).toBeLessThan(1.5);
  expect(Math.abs(runBox!.x - (copyBox!.x + copyBox!.width) - 1)).toBeLessThan(1.5);
  expect(Math.abs(runBox!.width - 76.86)).toBeLessThan(1.5);
  expect(
    Math.abs(headerBox!.x + headerBox!.width - (runBox!.x + runBox!.width) - 7),
  ).toBeLessThan(1.5);
  /* Display math keeps KaTeX's native scale inside a zero-margin, 16px-padded
     scrolling display row. */
  const mathDisplay = assistant.locator('.katex-display');
  await expect(mathDisplay).toBeVisible();
  await expect(mathDisplay).toHaveCSS('margin', '0px');
  await expect(mathDisplay).toHaveCSS('padding', '16px 0px');
  await expect(mathDisplay).toHaveCSS('overflow-x', 'auto');
  await expect(mathDisplay).toHaveCSS('overflow-y', 'hidden');
  await expect(mathDisplay).toHaveCSS('font-size', '17px');
  await expect(mathDisplay).toHaveCSS('line-height', '27.625px');
  await expect(mathDisplay.locator('.katex').first()).toHaveCSS('font-size', '20.57px');
  /* The horizontal rule is a 1px weak border with 28px of air on both sides. */
  const rule = assistant.locator('hr');
  await expect(rule).toHaveCSS('margin', '28px 0px');
  await expect(rule).toHaveCSS('border-top-width', '1px');
  await expect(rule).toHaveCSS('border-top-color', await cssVarColor(page, '--separator'));
  /* Table: 14/26 cells, reference gutters and quiet row rules on the outer edges. */
  const divider = assistant.locator('hr');
  await expect(divider).toHaveCSS('margin-top', '28px');
  await expect(divider).toHaveCSS('margin-bottom', '28px');
  await expect(divider).toHaveCSS(
    'border-top-color',
    await cssVarColor(page, '--separator'),
  );
  const table = assistant.locator('table');
  await expect(table).toHaveCSS('font-size', '15px');
  await expect(table).toHaveCSS('line-height', '27px');
  const cells = table.locator('th, td');
  await expect(cells.first()).toHaveCSS('padding', '8px 24px 8px 0px');
  await expect(cells.first()).toHaveAttribute('data-col-size', 'sm');
  await expect(cells.first()).toHaveCSS('max-width', '192px');
  await expect(table).toHaveCSS('font-variant-numeric', 'tabular-nums');
  const numericCell = table.locator('td').nth(1);
  await expect(numericCell).toHaveCSS('max-width', 'none');
  await expect(numericCell).toHaveCSS('white-space', 'nowrap');
  await expect(numericCell).toHaveCSS('text-align', 'right');
  await expect(cells.first()).toHaveCSS(
    'border-bottom-color',
    await cssVarColor(page, '--border'),
  );
  await expect(table.locator('th').first()).toHaveCSS('font-weight', '500');
  /* Tables carry the quiet floating copy/expand pill: hidden at rest on a
     precise pointer, revealed from the table hover/focus target, and the
     expander round-trips focus through a larger reading surface. */
  const tableContainer = assistant.locator('[data-markdown-table]');
  const tableActionPill = assistant.locator('[data-table-action-pill]');
  const copyTable = tableActionPill.getByRole('button', { name: 'Copy table' });
  const expandTable = tableActionPill.getByRole('button', { name: 'Expand table' });
  await expect(tableActionPill).toHaveCSS('opacity', '0');
  await expect(tableActionPill).toHaveCSS('border-radius', '999px');
  await expect(copyTable).toHaveCSS('width', '36px');
  await expect(copyTable).toHaveCSS('height', '36px');
  const copyTableSvg = await copyTable.locator('svg').boundingBox();
  expect(Math.round(copyTableSvg!.width)).toBe(20);
  await tableContainer.hover();
  await expect(tableActionPill).toHaveCSS('opacity', '1');
  await copyTable.click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { __capturedClipboard: { types: string[] } | null })
            .__capturedClipboard?.types.length,
      ),
    )
    .toBeGreaterThan(0);
  const copiedTable = await page.evaluate(
    () =>
      (window as unknown as {
        __capturedClipboard: { plainText: string; htmlText: string; types: string[] } | null;
      }).__capturedClipboard,
  );
  expect(copiedTable?.plainText).toBe('| Name | Value |\n| --- | ---: |\n| Alice | 10.5% |');
  expect(copiedTable?.types).toContain('text/html');
  expect(copiedTable?.htmlText).toContain('<table>');
  expect(copiedTable?.htmlText).toContain('align="right"');
  expect(copiedTable?.htmlText).not.toContain('data-col-size');
  expect(copiedTable?.htmlText).not.toContain('data-numeric');
  await expandTable.click();
  const tablePreview = page.getByRole('dialog', { name: 'Table preview' });
  await expect(tablePreview).toBeVisible();
  await expect(tablePreview.locator('table')).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('table-preview-dark.png'),
    animations: 'disabled',
  });
  await tablePreview.getByRole('button', { name: 'Close table preview' }).click();
  await expect(tablePreview).toBeHidden();
  await expect(expandTable).toBeFocused();
  /* A compact row keeps enough room for focus without adding another line. */
  const actions = assistant.locator('[data-turn-actions]');
  const actionsBox = await actions.boundingBox();
  const content = assistant.locator('[data-slot="message-content"]');
  const contentBox = await content.boundingBox();
  expect(Math.round(actionsBox!.height)).toBe(32);
  expect(Math.abs(actionsBox!.x - column!.x + 8)).toBeLessThan(3);
  expect(Math.abs(actionsBox!.y - (contentBox!.y + contentBox!.height) - 8)).toBeLessThan(1.5);
  const copyResponse = actions.getByRole('button', { name: 'Copy message' });
  const shareResponse = actions.getByRole('button', { name: 'Share conversation' });
  const replyMore = actions.getByRole('button', { name: 'More actions' });
  await expect(actions.getByRole('button')).toHaveCount(3);
  await expect(copyResponse).toHaveCSS('width', '32px');
  await expect(copyResponse).toHaveCSS('height', '32px');
  await expect(copyResponse).toHaveCSS('border-radius', '50%');
  await expect(copyResponse).toHaveCSS('color', await cssVarColor(page, '--sc-text-tertiary'));
  const copySvg = await copyResponse.locator('svg').boundingBox();
  expect(Math.round(copySvg!.width)).toBe(16);
  expect(Math.round(copySvg!.height)).toBe(16);
  const actionCopyBox = await copyResponse.boundingBox();
  const shareResponseBox = await shareResponse.boundingBox();
  const replyMoreBox = await replyMore.boundingBox();
  expect(shareResponseBox!.x - actionCopyBox!.x).toBeCloseTo(32, 0);
  expect(replyMoreBox!.x - actionCopyBox!.x).toBeCloseTo(64, 0);
  await page.screenshot({
    path: testInfo.outputPath('transcript-dark.png'),
    animations: 'disabled',
  });
  /* Light scheme uses the corresponding pale blue. */
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const lightBubble = await cssVarColor(page, '--default');
  const lightBubbleInk = await cssVarColor(page, '--default-foreground');
  await expect(bubble).toHaveCSS('background-color', lightBubble);
  await expect(bubble).toHaveCSS('color', lightBubbleInk);
  expect(await contrastRatio(page, lightBubble, lightBubbleInk)).toBeGreaterThanOrEqual(4.5);
  await expect(paragraph).toHaveCSS('color', await cssVarColor(page, '--foreground'));
  await expect(inlineLink).toHaveCSS('color', await cssVarColor(page, '--accent-soft-foreground'));
  await expect(inlineCode).toHaveCSS(
    'background-color',
    await cssVarColor(page, '--fill'),
  );
  await expect(codeHeader).toHaveCSS('background-color', await cssVarColor(page, '--surface-secondary'));
  await expect(codeHeader.locator('[data-slot="code-language"]')).toHaveCSS('color', await cssVarColor(page, '--foreground'));
  await expect(pre).toHaveCSS('background-color', await cssVarColor(page, '--surface-secondary'));
  await expect(cells.first()).toHaveCSS(
    'border-bottom-color',
    await cssVarColor(page, '--border'),
  );
  await expect(copyResponse).toHaveCSS('color', await cssVarColor(page, '--sc-text-tertiary'));
  await page.screenshot({
    path: testInfo.outputPath('transcript-light.png'),
    animations: 'disabled',
  });
  expect(errors).toEqual([]);
});

test('provider-independent summaries preserve the source, formulas and independent tools', async ({
  page,
}, testInfo) => {
  const { errors } = await fixture(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      'socrates-web-preferences',
      JSON.stringify({ state: { language: 'zh' }, version: 0 }),
    );
    localStorage.setItem('mantine-color-scheme-value', 'auto');
  });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 880 });
  const outline = '先把时间换算成秒，再用 $v=s/t$ 计算平均速度。';
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: '比较速度',
        messages: [
          { id: 'ask', role: 'user', rawText: '骑行 3 千米用时 10 分钟，平均速度是多少？' },
          {
            id: 'answer',
            role: 'assistant',
            rawText:
              '平均速度为 **5 米/秒**。\n\n把 3 千米换算成 3000 米，10 分钟换算成 600 秒。\n\n$$v=\\frac{3000}{600}=5\\,\\mathrm{m/s}$$',
            summary: '已完成分析',
            reasoningContent: outline,
            toolCalls: [
              {
                id: 'speed',
                name: 'code_interpreter',
                status: 'completed',
                input: { code: 'print(3000 / 600)' },
                output: '5',
              },
            ],
            turnRuntime: {
              version: 1,
              turnId: 'summary-turn',
              seq: 3,
              lifecycle: 'done',
              generation: 'done',
              uiSurfaces: [],
              activities: [
                {
                  id: 'tool',
                  kind: 'tool',
                  toolCallId: 'speed',
                  phase: 'done',
                  startedAt: 1,
                  endedAt: 2,
                },
                {
                  id: 'summary',
                  kind: 'reasoning_summary',
                  summarySource: 'answer',
                  text: outline,
                  phase: 'done',
                  startedAt: 3,
                  endedAt: 3,
                },
              ],
            },
          },
        ],
      },
    }),
  );
  await page.goto('/chat/' + richId);
  const answer = page.locator('[data-message-id="answer"]');
  const trigger = answer.getByRole('button', { name: '思考' });
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await trigger.press('Enter');
  const detail = answer.locator('[data-turn-summary]');
  await expect(detail.locator('.katex')).toBeVisible();
  await expect(answer).not.toContainText('已完成分析');
  const code = answer.getByRole('button', { name: /已运行代码/ });
  await expect(code).toHaveAttribute('aria-expanded', 'false');
  await trigger.blur();
  await page.mouse.move(0, 0);
  await page.screenshot({
    path: testInfo.outputPath('answer-outline.png'),
    animations: 'disabled',
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expectTouchTarget(await trigger.boundingBox());
  // Theme switching repaints ink over several frames; read both inks in one
  // atomic step and poll past the repaint window rather than comparing
  // measurements taken at different instants.
  await expect
    .poll(async () => {
      return detail.locator('p').first().evaluate((p) => {
        const scope = p.closest('[data-turn-summary]');
        const katex = scope ? [...scope.querySelectorAll('.katex')].pop() : undefined;
        if (!katex) return 'missing';
        const prose = getComputedStyle(p).color;
        return prose === getComputedStyle(katex).color ? 'match' : 'split';
      });
    })
    .toBe('match');
  await page.screenshot({
    path: testInfo.outputPath('answer-outline-phone.png'),
    animations: 'disabled',
  });
  await code.press('Enter');
  await expect(answer.locator('[data-execution-panel]')).toBeVisible();
  await trigger.press('Space');
  await expect(detail.locator('.katex').first()).toBeHidden();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(code).toHaveAttribute('aria-expanded', 'true');
  expect(errors).toEqual([]);
});

test('first reply follows overflow, pauses for reading and resumes at the bottom', async ({ page }) => {
  await fixture(page);
  await page.addInitScript(() => {
    const original = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (!String(input).endsWith('/api/v2/chat/stream')) return original(input, init);
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          let line = 0;
          const append = () => {
            const delta = Array.from({ length: 18 }, () => 'Line ' + ++line + '\n\n').join('');
            controller.enqueue(encoder.encode('data: ' + JSON.stringify({ delta }) + '\n\n'));
          };
          window.addEventListener('append-answer', append);
        },
      });
      return Promise.resolve(new Response(stream, { headers: { 'content-type': 'text/event-stream' } }));
    };
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Temporary chat' }).click();
  await page.getByRole('textbox', { name: 'Ask anything' }).fill('Give me a long answer');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.locator('[data-author="assistant"]')).toBeVisible();
  const viewport = page.locator('[data-chat-viewport]');
  const gap = () => viewport.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop);
  const append = async (last: number) => {
    await page.evaluate(() => window.dispatchEvent(new Event('append-answer')));
    await expect(page.getByText('Line ' + last, { exact: true })).toBeAttached();
  };
  await append(18);
  await append(36);
  await expect.poll(() => viewport.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(100);
  await expect.poll(gap).toBeLessThanOrEqual(2);
  // Even a short scroll back (less than the sticky composer's height)
  // means the reader is inspecting an earlier line.
  await viewport.evaluate((el) => {
    el.scrollTop -= 64;
  });
  const latest = page.getByLabel('Scroll to bottom');
  await expect(latest).toBeEnabled();
  const reading = await viewport.evaluate((el) => el.scrollTop);
  await append(54);
  expect(await viewport.evaluate((el) => el.scrollTop)).toBe(reading);
  await latest.click();
  await expect.poll(gap).toBeLessThanOrEqual(2);
  await append(72);
  await expect.poll(gap).toBeLessThanOrEqual(2);
});

test('long thinking follows new lines until the reader scrolls back', async ({ page }, testInfo) => {
  await fixture(page);
  const reasoning = '先看边界条件，再选择合适的方程。比较不同初始值下的解。'.repeat(24);
  let chunks = 1;
  await page.addInitScript((reasoning) => {
    const original = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (!String(input).endsWith('/api/v2/chat/stream')) return original(input, init);
      const encoder = new TextEncoder();
      return Promise.resolve(new Response(new ReadableStream({
        start(controller) {
          const append = () => {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ reasoning })}\n\n`));
          };
          append();
          window.addEventListener('more-lines', append);
        },
      }), { headers: { 'content-type': 'text/event-stream' } }));
    };
  }, reasoning);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Temporary chat' }).click();
  const composer = page.getByRole('textbox', { name: 'Ask anything' });
  await composer.fill('如何解决偏微分方程？');
  await page.getByRole('button', { name: 'Send message' }).click();
  const box = page.getByRole('region', { name: 'Thinking details' });
  await expect(box).toHaveAttribute('data-fade', 'top');
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(box).toHaveAttribute('data-fade', 'top');
    const bounds = (await box.boundingBox())!;
    const answer = (await page.locator('[data-author="assistant"]').last().boundingBox())!;
    expect(bounds.height).toBeLessThan(160);
    expect(Math.abs(bounds.x + bounds.width - answer.x - answer.width)).toBeLessThanOrEqual(1);
    await box.press('Home');
    await expect(box).toHaveAttribute('data-fade', 'bottom');
    const before = await box.evaluate((node) => node.scrollHeight);
    await page.evaluate(() => window.dispatchEvent(new Event('more-lines')));
    chunks += 1;
    await expect.poll(() => box.evaluate((node) => node.scrollHeight)).toBeGreaterThan(before);
    await expect(box).toHaveAttribute('data-fade', 'bottom');
    await box.press('PageDown');
    await expect(box).toHaveAttribute('data-fade', 'both');
    await page.screenshot({ path: testInfo.outputPath(`thinking-window-${width}.png`) });
    await box.press('End');
    await expect(box).toHaveAttribute('data-fade', 'top');
    await page.evaluate(() => window.dispatchEvent(new Event('more-lines')));
    chunks += 1;
    await expect.poll(() => box.evaluate(node => node.textContent?.length)).toBe(reasoning.length * chunks);
    await expect.poll(() => box.evaluate(node => node.scrollHeight - node.clientHeight - node.scrollTop)).toBeLessThanOrEqual(1);
    await expect(box).toHaveAttribute('data-fade', 'top');
  }
});

test('settled thinking shows timing and discloses only the public summary', async ({
  page,
}, testInfo) => {
  const { errors } = await fixture(page);
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Turn summary sample',
        messages: [
          { id: 'sample-user', role: 'user', rawText: 'Show a markdown sample.' },
          {
            id: 'sample-assistant',
            role: 'assistant',
            rawText: 'A concise answer.',
            reasoningContent: 'Private provider scratch work.',
            turnRuntime: {
              activities: [
                { id: 'think', kind: 'reasoning', phase: 'done', startedAt: 100, endedAt: 4300 },
                { id: 'summary', kind: 'reasoning_summary', phase: 'done', text: 'Applied the power rule.' },
              ],
            },
          },
        ],
      },
    }),
  );

  await page.goto(`/chat/${richId}`);
  const answer = page.getByText('A concise answer.', { exact: true });
  const summary = page.locator('[data-turn-summary]');
  const trigger = summary.getByRole('button', { name: 'Thought for 4.2s' });
  const details = summary.getByText('Private provider scratch work.');
  await expect(answer).toBeVisible();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(details).toBeHidden();
    expect((await trigger.boundingBox())!.y).toBeLessThan((await answer.boundingBox())!.y);
    if (width === 390) expectTouchTarget(await trigger.boundingBox());
    await trigger.press('Enter');
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(details).toBeVisible();
    await expect(page.getByText('Applied the power rule.')).toHaveCount(0);
    await page.screenshot({
      path: testInfo.outputPath(`thinking-summary-${width}.png`),
      animations: 'disabled',
    });
    await trigger.press('Space');
    await expect(details).toBeHidden();
    await expect(trigger).toBeFocused();
  }
  expect(errors).toEqual([]);
});

test('wide markdown tables expose horizontal scrolling and edge fades', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  const { errors } = await fixture(page);
  const cell = 'A long table cell with enough text to keep its column wide';
  const wideTable = [
    '| First | Second | Third | Fourth | Fifth |',
    '| --- | --- | --- | --- | --- |',
    `| ${cell} | ${cell} | ${cell} | ${cell} | ${cell} |`,
  ].join('\n');
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Wide table sample',
        messages: [{ id: 'sample-assistant', role: 'assistant', rawText: wideTable }],
      },
    }),
  );
  await page.goto(`/chat/${richId}`);
  const container = page.locator('[data-markdown-table]');
  const scroller = container.locator('[data-horizontal-scroll]');
  // HistoryReveal lays out a fully marked-up table while the thread is inert.
  // Keyboard input is possible only after that initial measurement finishes.
  await expect(container.getByRole('region', { name: 'Scrollable table' })).toBeVisible();
  await expect(scroller).toHaveAttribute('role', 'region');
  await expect(scroller).toHaveAttribute('aria-label', 'Scrollable table');
  const initial = await scroller.evaluate((element) => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
    leftFade: element.style.getPropertyValue('--table-fade-left'),
    rightFade: element.style.getPropertyValue('--table-fade-right'),
  }));
  expect(initial.scrollWidth).toBeGreaterThan(initial.clientWidth);
  expect(initial.leftFade).toBe('0px');
  expect(initial.rightFade).toBe('16px');
  await scroller.focus();
  await expect(scroller).toBeFocused();
  await scroller.press('ArrowRight');
  await expect
    .poll(async () =>
      scroller.evaluate((element) => ({
        left: element.scrollLeft,
        leftFade: element.style.getPropertyValue('--table-fade-left'),
      })),
    )
    .toEqual({ left: 40, leftFade: '16px' });
  await container.hover();
  await page.getByRole('button', { name: 'Expand table' }).click();
  const preview = page.getByRole('dialog', { name: 'Table preview' });
  await expect(preview).toBeVisible();
  const previewMetrics = await preview
    .locator('[role="region"]')
    .evaluate((element) => ({
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
    }));
  expect(previewMetrics.clientWidth).toBeGreaterThan(initial.clientWidth);
  expect(errors).toEqual([]);
});

test('loose task lists keep checkboxes aligned with their paragraphs', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  const { errors } = await fixture(page);
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Loose task sample',
        messages: [
          {
            id: 'sample-assistant',
            role: 'assistant',
            rawText: '- [x] Finished task\n\n- [ ] Open task',
          },
        ],
      },
    }),
  );
  await page.goto(`/chat/${richId}`);
  const item = page.locator('li.task-list-item').first();
  const checkbox = item.getByRole('checkbox').first();
  const paragraph = item.locator('p').first();
  await expect(item).toHaveCSS('display', 'grid');
  await expect(item).toHaveCSS('grid-template-columns', /20px .+/);
  await expect(checkbox).toHaveCSS('margin-top', '4px');
  await expect(paragraph).toHaveCSS('grid-column', '2');
  const positions = await Promise.all([
    checkbox.boundingBox(),
    paragraph.boundingBox(),
  ]);
  expect(positions[0]).not.toBeNull();
  expect(positions[1]).not.toBeNull();
  expect(positions[1]!.x - positions[0]!.x).toBe(20);
  await item.screenshot({
    path: testInfo.outputPath('loose-task-list-dark.png'),
    animations: 'disabled',
  });
  expect(errors).toEqual([]);
});

test('markdown images use block media rhythm', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  const { errors } = await fixture(page);
  await page.route('https://example.com/sample.svg', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="60"><rect width="160" height="60" fill="#60b5ff"/></svg>',
    }),
  );
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Image sample',
        messages: [
          {
            id: 'sample-assistant',
            role: 'assistant',
            rawText: '![A wide sample image](https://example.com/sample.svg)',
          },
        ],
      },
    }),
  );
  await page.goto(`/chat/${richId}`);
  const image = page
    .locator('[data-author="assistant"]')
    .last()
    .getByRole('img', { name: 'A wide sample image' });
  await expect(image).toBeVisible();
  await expect(image).toHaveCSS('display', 'block');
  await expect(image).toHaveCSS('margin', '12px 0px');
  await expect(image).toHaveCSS('object-fit', 'contain');
  await expect(image).toHaveCSS('border-radius', `${await cssVarPixels(page, '--radius-2xl')}px`);
  expect(errors).toEqual([]);
});

test('find keeps its match and scroll position during streamed updates in forced colors', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    type ScrollRecord = { id: string; behavior: string };
    const original = Element.prototype.scrollBy;
    (window as unknown as { __findScrolls: ScrollRecord[] }).__findScrolls = [];
    Element.prototype.scrollBy = function (arg?: number | ScrollToOptions, y?: number) {
      if (typeof arg === 'number') return original.call(this, arg, y ?? 0);
      const active = CSS.highlights.get('socrates-next-find-active')?.values().next().value;
      const message = active?.startContainer.parentElement?.closest('[data-message-id]');
      if (this.matches('[data-chat-viewport]') && message) {
        (window as unknown as { __findScrolls: ScrollRecord[] }).__findScrolls.push({
          id: message.getAttribute('data-message-id')!,
          behavior: arg?.behavior ?? 'auto',
        });
      }
      return Reflect.apply(original, this, [arg]);
    };
    const fetchPage = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (!String(input).endsWith('/api/v2/chat/stream')) return fetchPage(input, init);
      const encoder = new TextEncoder();
      return Promise.resolve(
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              const send = (frame: Record<string, string>) =>
                controller.enqueue(encoder.encode(`data: ${JSON.stringify(frame)}\n\n`));
              send({ delta: 'Seed.' });
              window.addEventListener('fixture-find-more', () => send({ delta: ' extra words.' }), {
                once: true,
              });
              window.addEventListener(
                'fixture-find-third',
                () => {
                  send({ delta: ' plus needle.' });
                  controller.enqueue(encoder.encode('data: [DONE]\n\n'));
                  controller.close();
                },
                { once: true },
              );
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
      );
    };
  });
  const { errors } = await fixture(page);
  await page.route(`**/api/v2/sessions/${richId}**`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Understanding derivatives',
        messages: [
          { id: 'find-one', role: 'user', rawText: 'A needle in the first message.' },
          { id: 'find-two', role: 'assistant', rawText: 'Reading context.\n\n'.repeat(50) + 'A needle in the second message.' },
        ],
      },
    }),
  );
  await page.goto(`/chat/${richId}`);
  const followUp = page.getByRole('textbox', { name: 'Follow up' });
  await followUp.fill('Send me a seeded reply.');
  await followUp.press('Enter');
  await expect(page.getByText('Seed.')).toBeVisible();
  const findTrigger = page.getByRole('button', { name: 'Find in conversation' });
  await findTrigger.click();
  const find = page.getByRole('searchbox', { name: 'Find in conversation' });
  await expect(page.locator('[data-find-control]')).toHaveCSS('animation-name', 'none');
  await find.fill('needle');
  await expect(page.getByText('1/2', { exact: true })).toBeVisible();
  const scrolls = () =>
    page.evaluate(
      () =>
        (window as unknown as { __findScrolls: { id: string; behavior: string }[] }).__findScrolls,
    );
  await expect.poll(() => scrolls().then((calls) => calls.length)).toBe(1);
  expect(await scrolls()).toEqual([{ id: 'find-one', behavior: 'instant' }]);
  await page.getByRole('button', { name: 'Next match' }).click();
  await expect(page.getByText('2/2', { exact: true })).toBeVisible();
  await expect.poll(() => scrolls().then((calls) => calls.length)).toBe(2);
  const secondReveal = (await scrolls())[1]!;
  expect(secondReveal.behavior).toBe('instant');
  expect(secondReveal.id).not.toBe('find-one');
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-find-more')));
  await expect(page.getByText('Seed. extra words.')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-find-third')));
  await expect(page.getByText(/plus needle/)).toBeVisible();
  await expect(page.getByText('2/3', { exact: true })).toBeVisible();
  /* Streamed rescans keep the active match and never move the viewport. */
  expect(await scrolls()).toHaveLength(2);
  await find.press('Escape');
  await expect(findTrigger).toBeFocused();
  /* Forced colors suppress the drawer transition entirely on the phone. */
  await page.setViewportSize({ width: 390, height: 844 });
  const openNav = page.getByRole('button', { name: 'Open navigation' });
  await openNav.click();
  const drawerContent = page.getByRole('dialog', { name: 'Navigation' });
  await expect(drawerContent).toBeVisible();
  await expect(drawerContent).toHaveCSS('transition-duration', '0s');
  await expect(page.locator('[data-slot="drawer-backdrop"]')).toHaveCSS('backdrop-filter', 'none');
  await page.keyboard.press('Escape');
  await expect(openNav).toBeFocused();
  expect(errors).toEqual([]);
});

test('chat loaders stay centered and sidebar controls keep compact rounded states', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const defer = () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    return { gate, release };
  };
  const authGate = defer();
  const sessionsGate = defer();
  const detailGate = defer();
  const mobileDetailGate = defer();
  const holds: { sessions?: Promise<void>; detail?: Promise<void> } = {
    sessions: sessionsGate.gate,
    detail: detailGate.gate,
  };
  const { errors } = await fixture(page);
  await page.route('**/api/v2/auth/me', async (route) => {
    await authGate.gate;
    return route.fallback();
  });
  await page.route('**/api/v2/sessions**', async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    if (request.method() === 'GET' && pathname === '/api/v2/sessions') await holds.sessions;
    else if (request.method() === 'GET' && pathname === `/api/v2/sessions/${richId}`)
      await holds.detail;
    return route.fallback();
  });
  /* The centered check compares the mark against the main pane's content box,
     which on the phone excludes the top-bar padding. */
  const expectCentered = async (name: string) => {
    const loader = page.getByRole('status', { name });
    await expect(loader).toBeVisible();
    const box = await loader.evaluate((element) => {
      const main = document.getElementById('workspace-main')!;
      const mainStyle = getComputedStyle(main);
      const mainRect = main.getBoundingClientRect();
      const mark = element.getBoundingClientRect();
      const padLeft = parseFloat(mainStyle.paddingLeft);
      const padRight = parseFloat(mainStyle.paddingRight);
      const padTop = parseFloat(mainStyle.paddingTop);
      const padBottom = parseFloat(mainStyle.paddingBottom);
      return {
        x: mark.left + mark.width / 2,
        y: mark.top + mark.height / 2,
        cx: mainRect.left + padLeft + (main.clientWidth - padLeft - padRight) / 2,
        cy: mainRect.top + padTop + (main.clientHeight - padTop - padBottom) / 2,
      };
    });
    expect(Math.abs(box.x - box.cx)).toBeLessThan(2);
    expect(Math.abs(box.y - box.cy)).toBeLessThan(2);
  };
  /* The boot overlay is fixed to the viewport so it lands exactly where the
     prerendered HydrateFallback marked it — not the pane's content box. */
  const expectViewportCentered = async (name: string) => {
    const loader = page.getByRole('status', { name });
    await expect(loader).toBeVisible();
    const mark = (await loader.boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(Math.abs(mark.x + mark.width / 2 - viewport.width / 2)).toBeLessThan(2);
    expect(Math.abs(mark.y + mark.height / 2 - viewport.height / 2)).toBeLessThan(2);
  };
  try {
    await page.goto('/');
    const workspaceLoader = page.getByRole('status', { name: 'Loading workspace' });
    await expect(workspaceLoader).toBeVisible();
    expect(
      await workspaceLoader.evaluate((element) => getComputedStyle(element).animationDelay),
    ).toBe('0s');
    const recentLoader = page.getByRole('status', { name: 'Loading conversations' });
    await expect(recentLoader).toBeVisible();
    await expect(recentLoader.locator('span')).toHaveCount(4);
    await expectViewportCentered('Loading workspace');
    const shimmer = workspaceLoader.locator('span[aria-hidden="true"]');
    await expect(shimmer).toHaveCSS('animation-timing-function', 'cubic-bezier(0.4, 0, 0.2, 1)');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(shimmer).toHaveCSS('animation-name', 'none');
    await expectViewportCentered('Loading workspace');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await recentLoader.evaluate((element) => element.setAttribute('data-test-continuous', ''));

    authGate.release();
    const composer = page.getByRole('textbox', { name: 'Ask anything' });
    await expect(composer).toBeVisible();
    await expect(page.locator('[data-empty]').first()).toHaveCSS('background-image', 'none');
    await expect(page.locator('body')).toHaveCSS(
      'background-color',
      await cssVarColor(page, '--background'),
    );

    /* The sessions list is still held: the recents block draws three quiet
       pill bars after the loading delay. */
    await expect(recentLoader).toBeVisible();
    await expect(recentLoader).toHaveAttribute('data-test-continuous', '');
    const skeletonStyle = await recentLoader.evaluate((element) => {
      const style = getComputedStyle(element);
      const bars = [...element.querySelectorAll('span')].map((bar) => {
        const sheen = getComputedStyle(bar, '::after');
        return {
          delay: sheen.animationDelay,
          duration: sheen.animationDuration,
          name: sheen.animationName,
          timing: sheen.animationTimingFunction,
        };
      });
      return { bars, delay: style.animationDelay, names: style.animationName };
    });
    expect(skeletonStyle.names).toContain('recent-loading-in');
    expect(skeletonStyle.names).not.toContain('recent-loading-pulse');
    expect(skeletonStyle.delay).toBe('0.16s');
    for (const bar of skeletonStyle.bars) {
      expect(bar.name).toContain('recent-loading-shimmer');
      expect(bar.duration).toBe('3s');
      expect(bar.timing).toBe('linear');
      expect(bar.delay).toBe('0s');
    }
    expect(
      await recentLoader
        .locator('span')
        .first()
        .evaluate((element) => getComputedStyle(element).borderRadius),
    ).toBe('999px');
    await page.screenshot({
      path: testInfo.outputPath('loaders-desktop-dark.png'),
      animations: 'disabled',
    });

    sessionsGate.release();
    const richLink = page.getByRole('link', { name: 'Understanding derivatives' });
    await expect(richLink).toBeVisible();
    await richLink.click();
    const detailLoader = page.getByRole('status', { name: 'Loading conversation' });
    await expect(detailLoader).toBeVisible();
    expect(await detailLoader.evaluate((element) => getComputedStyle(element).animationDelay)).toBe(
      '0.16s',
    );
    await expectCentered('Loading conversation');
    await detailLoader.evaluate((element) => element.setAttribute('data-test-history', ''));

    detailGate.release();
    await expect(page.getByText('derivative measures', { exact: false }).first()).toBeVisible();
    // The network and typesetting waits share a single delayed reveal.
    await expect(page.locator('[data-test-history]')).toBeAttached();
    await expect(detailLoader).toHaveCount(0);
    /* The highlight and the rounded row live on the link itself, not its wrapper. */
    await expect(richLink).toHaveAttribute('aria-current', 'page');
    const linkStyle = await richLink.evaluate((element) => {
      const style = getComputedStyle(element);
      const row = getComputedStyle(element.parentElement!);
      return {
        radius: style.borderRadius,
        background: style.backgroundColor,
        rowBackground: row.backgroundColor,
      };
    });
    /* Navigation uses the shared control radius. */
    expect(linkStyle.radius).toBe(`${await cssVarPixels(page, '--field-radius')}px`);
    expect(linkStyle.background).not.toBe('rgba(0, 0, 0, 0)');
    expect(linkStyle.rowBackground).toBe('rgba(0, 0, 0, 0)');

    /* Phone: reduced motion keeps the skeleton static, still centered in the
       pane below the top bar; primary drawer navigation remains reachable. */
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    holds.detail = mobileDetailGate.gate;
    await page.reload();
    const mobileLoader = page.getByRole('status', { name: 'Loading conversation' });
    await expect(mobileLoader).toBeVisible();
    expect(await mobileLoader.evaluate((element) => getComputedStyle(element).animationName)).toBe(
      'none',
    );
    expect(
      await mobileLoader
        .locator('span')
        .first()
        .evaluate((element) => getComputedStyle(element, '::after').animationName),
    ).toBe('none');
    await expectCentered('Loading conversation');
    await page.screenshot({
      path: testInfo.outputPath('loaders-mobile-dark.png'),
      animations: 'disabled',
    });
    mobileDetailGate.release();
    await expect(page.getByText('derivative measures', { exact: false }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Open navigation' }).click();
    const drawerContent = page.getByRole('dialog', { name: 'Navigation' });
    await expect(
      drawerContent.getByRole('link', { name: 'New chat', exact: true }).first(),
    ).toBeVisible();
    await expect(drawerContent.getByRole('link', { name: 'Library', exact: true })).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('loaders-mobile-drawer.png'),
      animations: 'disabled',
    });
  } finally {
    authGate.release();
    sessionsGate.release();
    detailGate.release();
    mobileDetailGate.release();
  }
  expect(errors).toEqual([]);
});

test('settling a reply keeps its action row and does not pull the reader from history', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 680 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('mantine-color-scheme-value', 'light'));
  let finishResponse = () => {};
  const holdResponse = new Promise<void>((resolve) => {
    finishResponse = resolve;
  });
  const { errors, wasSent } = await fixture(page, holdResponse, chatId);
  await seedMediumEffort(page);
  await page.goto(`/chat/${chatId}`);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const composer = page.getByRole('textbox', { name: 'Follow up' });
  const reply = page.locator('[data-author="assistant"]').last();
  const actions = reply.locator('[data-turn-actions]');
  const earlier = page.getByText('History entry 125', { exact: true });
  const latest = page.getByRole('button', { name: 'Scroll to bottom' });
  let actionHeight: number;
  try {
    await composer.fill('Show me the derivative of x².');
    await composer.press('Enter');
    await expect.poll(wasSent).toBe(true);
    const waiting = reply.getByRole('status', { name: 'Waiting for a response' });
    await expect(waiting).toBeVisible();
    /* The waiting indicator stays still, including under reduced motion. */
    expect(await waiting.evaluate((element) => getComputedStyle(element).animationName)).toBe(
      'none',
    );
    expect(
      await waiting.evaluate((element) => getComputedStyle(element, '::after').animationName),
    ).toBe('none');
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
  await expect(reply.getByText('The slope is', { exact: false }).first()).toHaveCSS(
    'animation-name',
    'none',
  );
  await expect(actions).not.toHaveAttribute('inert');
  expect((await actions.boundingBox())!.height).toBe(actionHeight);
  await expect(earlier).toBeInViewport({ ratio: 1 });
  await latest.click();
  await expect(reply.getByText('The slope is')).toBeInViewport();
  await expect(reply.getByRole('button', { name: 'Copy message' })).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath('settled-reply.png'), animations: 'disabled' });
  expect(errors).toEqual([]);
});

test('tools open directly and preserve editable drafts', async ({ page }) => {
  await fixture(page);
  await page.setViewportSize({ width: 794, height: 781 });
  await page.goto('/');
  const tools = page.getByRole('button', { name: 'Tools and attachments' });
  const input = page.getByRole('textbox', { name: 'Ask anything' });
  await tools.click();
  const menu = page.getByRole('menu', { name: 'Tools and attachments' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('searchbox')).toHaveCount(0);
  await expect(menu).toHaveCSS('scrollbar-width', 'thin');
  const more = menu.getByRole('menuitem', { name: 'More tools', exact: true });
  await expect.poll(async () => await menu.getByRole('menuitem').count() + await menu.getByRole('menuitemradio').count()).toBe(8);
  await expect(more).toBeVisible();
  await expect(menu.getByRole('menuitemradio', { name: 'Create site', exact: true })).toHaveCount(0);
  await more.click();
  await expect(menu.getByRole('menuitemradio', { name: 'Create site', exact: true })).toBeVisible();
  await expect.poll(async () => await menu.getByRole('menuitem').count() + await menu.getByRole('menuitemradio').count()).toBe(5);
  await expect(menu.getByRole('menuitem', { name: 'Prompt templates', exact: true })).toBeVisible();
  await expect(menu.getByRole('menuitemradio', { name: 'Analyze', exact: true })).toHaveCount(0);
  await expect(menu.getByRole('menuitem', { name: 'Work in a project', exact: true })).toHaveCount(0);
  await menu.getByRole('menuitem', { name: 'Back', exact: true }).click();
  await expect(menu.getByRole('menuitemradio', { name: 'Create site', exact: true })).toHaveCount(0);
  await expect(menu.getByRole('menuitem', { name: 'Prompt templates' })).toHaveCount(0);
  await menu.getByRole('menuitemradio', { name: 'Write' }).click();
  await expect(page.getByRole('button', { name: /Draft a short invitation/ })).toHaveCount(0);
  await expect(input).toHaveValue('');
  await expect(input).toBeFocused();
  await input.fill('Keep this draft');
  await tools.click();
  await expect(menu.getByRole('menuitemradio', { name: /^Write/ })).toBeChecked();
  /* Modes share one directive slot, so deep research is a radio like the rest. */
  await menu.getByRole('menuitemradio', { name: /^Deep research/ }).click();
  await expect(input).toHaveValue('Keep this draft');
  await expect(page).toHaveURL(/\/$/);
});

test('open tools stay aligned with the composer when the workspace gets narrower', async ({
  page,
}) => {
  await fixture(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const composer = page.locator('[data-composer-root]');
  const tools = page.getByRole('button', { name: 'Tools and attachments' });
  const menu = page.getByRole('menu');
  await tools.click();
  await expect(menu).toBeVisible();

  await page.setViewportSize({ width: 900, height: 640 });
  await expect
    .poll(async () => {
      const [field, panel] = await Promise.all([composer.boundingBox(), menu.boundingBox()]);
      return (
        field &&
        panel &&
        Math.abs(field.x - panel.x) < 2 &&
        Math.abs(Math.min(field.width, 440) - panel.width) < 2 &&
        (Math.abs(panel.y - field.y - field.height - 6) < 3 || Math.abs(panel.y + panel.height - field.y + 6) < 3)
      );
    })
    .toBe(true);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(tools).toBeFocused();
});

test('keyboard reaches composer tools without moving the reader from history', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await fixture(page);
  await page.goto(`/chat/${chatId}`);

  // Let the initial history restore reach its last message before scrolling away.
  const viewport = page.locator('[data-chat-viewport]');
  await expect(page.locator('[aria-busy]').filter({ has: viewport }).last()).toHaveAttribute(
    'aria-busy',
    'false',
  );
  await expect(page.getByText('History entry 159', { exact: true })).toBeInViewport();
  await page.evaluate(() => document.fonts.ready);
  const earlier = page.getByText('History entry 125', { exact: true });
  await earlier.scrollIntoViewIfNeeded();
  await expect(earlier).toBeInViewport();
  const latest = page.getByRole('button', { name: 'Scroll to bottom' });
  const tools = page.getByRole('button', { name: 'Tools and attachments' });
  const menu = page.getByRole('menu', { name: 'Tools and attachments' });
  const input = page.getByRole('textbox', { name: 'Follow up' });
  await expect(latest).toBeVisible();
  await latest.evaluate((button) => button.focus({ preventScroll: true }));
  const readTop = () => viewport.evaluate((el) => el.scrollTop);
  const readingTop = await readTop();

  await page.keyboard.press('Tab');
  await expect(tools).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(input).toBeFocused();
  expect(Math.abs((await readTop()) - readingTop)).toBeLessThanOrEqual(1);

  await page.keyboard.press('Shift+Tab');
  await expect(tools).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(menu).toBeVisible();
  await expect
    .poll(() => menu.evaluate((item) => item.contains(item.ownerDocument.activeElement)))
    .toBe(true);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(tools).toBeFocused();
  expect(Math.abs((await readTop()) - readingTop)).toBeLessThanOrEqual(1);

  await page.keyboard.press('Shift+Tab');
  await expect(latest).toBeFocused();
  await page.keyboard.press('Enter');
  await expect
    .poll(() => viewport.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop))
    .toBeLessThanOrEqual(2);
});

test('keyboard Stop returns to the draft without moving the reader', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { errors } = await fixture(page);
  await page.addInitScript(() => {
    const fetchPage = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (!String(input).endsWith('/api/v2/chat/stream')) return fetchPage(input, init);
      return Promise.resolve(
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('data: {"delta":"Partial answer"}\n\n'));
              init?.signal?.addEventListener(
                'abort',
                () => {
                  controller.error(new DOMException('The operation was aborted.', 'AbortError'));
                },
                { once: true },
              );
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
      );
    };
  });
  await page.goto(`/chat/${chatId}`);
  const input = page.getByRole('textbox', { name: 'Follow up' });
  await input.fill('Start a response');
  await input.press('Enter');
  await expect(page.getByText('Partial answer', { exact: true })).toBeVisible();
  await input.fill('Keep this draft');
  const earlier = page.getByText('History entry 125', { exact: true });
  await earlier.scrollIntoViewIfNeeded();
  await expect(earlier).toBeInViewport();
  const viewport = page.locator('[data-chat-viewport]');
  const position = () => viewport.evaluate((element) => element.scrollTop);
  const stop = page.getByRole('button', { name: 'Stop generating' });
  await stop.evaluate((button) => button.focus({ preventScroll: true }));
  await expect(stop).toBeFocused();
  const before = await position();

  await page.keyboard.press('Enter');
  await expect(stop).toHaveCount(0);
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('Keep this draft');
  expect(Math.abs((await position()) - before)).toBeLessThanOrEqual(1);
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await expect(input).toHaveValue('Keep this draft!');
  expect(errors).toEqual([]);
});

test('empty home stays free of prompt suggestions and touch controls keep the editor in place', async ({
  page,
}, testInfo) => {
  const { errors } = await fixture(page);
  await page.route('**/api/v2/stt', (route) => route.fulfill({ status: 204 }));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.addInitScript(() => {
    localStorage.setItem('mantine-color-scheme-value', 'auto');
    localStorage.setItem(
      'socrates-web-chat-options',
      JSON.stringify({
        state: {
          modelId: null,
          mode: 'tutor',
          reasoning: 'auto',
          speed: 'standard',
          directive: null,
        },
        version: 0,
      }),
    );
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const input = page.getByRole('textbox', { name: 'Ask anything' });
  const field = page.locator('[data-composer-root]');
  const suggestions = page.getByRole('list', { name: 'Suggested prompts' });
  await expect(input).toBeVisible();
  await expect(page).toHaveTitle(/Socrates/);
  await expect(suggestions).toHaveCount(0);
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
      await expect(suggestions).toHaveCount(0);
      await expect(
        page.getByRole('heading', { name: /What would you like to learn\?/ }),
      ).toBeVisible();
      if (width < 768) await expect(input).toHaveCSS('text-align', 'start');
      await page.screenshot({
        path: testInfo.outputPath(`empty-home-${width}-${colorScheme}.png`),
      });
    }
    if (width >= 768) continue;
    for (const control of [
      page.getByRole('button', { name: 'Open navigation' }),
      page.getByRole('button', { name: 'Temporary chat', exact: true }),
      ...(await field.getByRole('button').all()),
    ])
      expectTouchTarget(await control.boundingBox());
  }
  await page.setViewportSize({ width: 320, height: 410 });
  await expect(field).toBeInViewport({ ratio: 1 });
  await expect(suggestions).toHaveCount(0);
  await expect(field).toHaveAttribute('data-composer-compact', 'true');
  await expect.poll(async () => (await field.boundingBox())!.height).toBe(56);
  const before = await field.boundingBox();
  await field.click({ position: { x: 100, y: 28 } });
  await expect(input).toBeFocused();
  await input.fill('A draft');
  expectTouchTarget(await page.getByRole('button', { name: 'Send message' }).boundingBox());
  await input.clear();
  // Clearing does not collapse the focused editor or dismiss the phone keyboard.
  await expect(input).toBeFocused();
  await expect.poll(async () => (await field.boundingBox())!.height).toBe(96);
  await input.blur();
  await expect.poll(() => field.boundingBox()).toEqual(before);
  await page.getByRole('button', { name: 'Tools and attachments' }).click();
  const tools = page.getByRole('menu', { name: 'Tools and attachments' });
  await expect(tools).toBeInViewport();
  const firstTool = tools.getByRole('menuitem').first();
  await firstTool.scrollIntoViewIfNeeded();
  expectTouchTarget(await firstTool.boundingBox());
  await page.keyboard.press('Escape');
  await expect(tools).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  const effortTrigger = page.getByRole('button', { name: /Reasoning effort:/ });
  await expect(effortTrigger).toBeVisible();
  await input.fill('A draft');
  await expect(effortTrigger).toBeVisible();
  await effortTrigger.click();
  /* The phone picker opens on model choices; the effort slider card is one
     row deeper. */
  const modelPanel = page.locator('[data-composer-popup][data-view="model"]');
  await expect(modelPanel).toBeInViewport({ ratio: 1 });
  await modelPanel.getByRole('button', { name: /Reasoning effort/ }).click();
  const panel = page.locator('[data-composer-popup][data-view="effort"]');
  await expect(panel).toBeInViewport({ ratio: 1 });
  /* The entry animation scales the panel up from 90%; wait it out. */
  await expect
    .poll(async () => (await panel.getByRole('radio', { name: 'Auto' }).boundingBox())!.height)
    .toBeGreaterThanOrEqual(44);
  expectTouchTarget(await panel.getByRole('radio', { name: 'Auto' }).boundingBox());
  /* On phones the picker is a bottom drawer: it sheets over the composer by
       design, so the geometry contract is viewport anchoring, not clearing the
       field the way the desktop popover does. */
  const box = await panel.boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(844);
  expect(box!.x).toBeGreaterThanOrEqual(0);
  await expect(page.getByRole('dialog').last()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('home-effort.png') });
  expect(errors).toEqual([]);
});

test('empty mobile composer morphs from one row to an expanded writer', async ({
  page,
}) => {
  await fixture(page);
  await page.setViewportSize({ width: 539, height: 728 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const input = page.getByRole('textbox', { name: 'Ask anything' });
  const composer = page.locator('[data-composer-root]');
  await expect(input).toBeVisible();
  const height = async () => (await composer.boundingBox())!.height;
  const tools = page.getByRole('button', { name: 'Tools and attachments' });
  await expect(composer).toHaveAttribute('data-composer-compact', 'true');
  await expect.poll(height).toBe(56);
  const inputBox = await input.boundingBox();
  const toolsBox = await tools.boundingBox();
  expect(Math.abs((inputBox!.y + inputBox!.height / 2) - (toolsBox!.y + toolsBox!.height / 2))).toBeLessThanOrEqual(3);
  const empty = await height();
  expect(empty).toBeLessThanOrEqual(60);
  await input.click();
  await expect(composer).not.toHaveAttribute('data-composer-compact', 'true');
  // Wait for the complete expanded row (36px input + 44px controls + 16px
  // gap/insets), not the first frame before text/controls finish measuring.
  await expect.poll(height).toBe(96);
  const focused = await height();
  await input.fill('第一行');
  await expect.poll(height).toBe(focused);
  await input.fill('第一行\n第二行\n第三行');
  await expect.poll(height).toBeGreaterThan(focused);
  /* Focus morph exposes the same controls in a second row without remounting the editor. */
  const geometry = await composer.evaluate((root) => {
    const editor = root.querySelector('textarea')!.getBoundingClientRect();
    const box = root.getBoundingClientRect();
    const buttons = Array.from(root.querySelectorAll('button'))
      .filter((button) => !button.hasAttribute('data-composer-expand'))
      .map((button) => button.getBoundingClientRect())
      .filter((rect) => rect.width && rect.height);
    return {
      editorX: editor.x - box.x,
      editorWidth: editor.width,
      boxWidth: box.width,
      buttonsBelow: buttons.every((rect) => rect.y >= editor.y + editor.height - 1),
      controlGap: Math.min(...buttons.map((rect) => rect.y - (editor.y + editor.height))),
    };
  });
  expect(geometry.editorX).toBeLessThan(24);
  expect(geometry.editorWidth).toBeGreaterThan(geometry.boxWidth * 0.7);
  expect(geometry.buttonsBelow).toBe(true);
  expect(geometry.controlGap).toBeGreaterThanOrEqual(0);
  expect(geometry.controlGap).toBeLessThanOrEqual(28);
  await input.fill('');
  await expect.poll(height).toBe(focused);
  await input.blur();
  await expect.poll(height).toBe(empty);
});

test('desktop composer rests as a single-row field and grows when the draft wraps', async ({
  page,
}) => {
  await fixture(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const input = page.getByRole('textbox', { name: 'Ask anything' });
  const composer = page.locator('[data-composer-root]');
  await expect(input).toBeVisible();
  const height = async () => (await composer.boundingBox())!.height;
  const empty = await height();
  expect(empty).toBe(52);
  const inputBox = await input.boundingBox();
  const tools = page.getByRole('button', { name: 'Tools and attachments' });
  const toolsBox = await tools.boundingBox();
  expect(
    Math.abs(inputBox!.y + inputBox!.height / 2 - (toolsBox!.y + toolsBox!.height / 2)),
  ).toBeLessThanOrEqual(2);
  /* A paragraph can wrap at the narrow resting width but not after the morph
     widens the editor. The measurement must remain hysteresis-stable instead
     of toggling the layout state every frame. */
  await input.fill('Please write a detailed explanation of how transformers process');
  await expect.poll(height).toBeGreaterThan(empty);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const wrappedHeight = await height();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await height()).toBe(wrappedHeight);
  await input.fill('short');
  await expect.poll(height).toBe(empty);
  /* A longer unbroken draft keeps the reference two-row writing surface:
     the editor owns the full width on its own row while controls dock below. */
  await input.fill('1'.repeat(330));
  await expect.poll(height).toBeGreaterThan(empty);
  const geometry = await composer.evaluate((root) => {
    const editor = root.querySelector('textarea')!.getBoundingClientRect();
    const box = root.getBoundingClientRect();
    const buttons = Array.from(root.querySelectorAll('button'))
      .filter((button) => !button.hasAttribute('data-composer-expand'))
      .map((button) => button.getBoundingClientRect())
      .filter((rect) => rect.width && rect.height);
    return {
      editorX: editor.x - box.x,
      editorWidth: editor.width,
      boxWidth: box.width,
      buttonsBelow: buttons.every((rect) => rect.y >= editor.y + editor.height - 1),
      controlGap: Math.min(...buttons.map((rect) => rect.y - (editor.y + editor.height))),
    };
  });
  expect(geometry.editorX).toBeLessThan(32);
  expect(geometry.editorWidth).toBeGreaterThan(geometry.boxWidth * 0.7);
  const expand = await composer.locator('[data-composer-expand]').boundingBox();
  const multilineEditor = await input.boundingBox();
  expect(multilineEditor!.x + multilineEditor!.width).toBeLessThanOrEqual(expand!.x + 1);
  expect(geometry.buttonsBelow).toBe(true);
  expect(geometry.controlGap).toBeGreaterThanOrEqual(0);
  expect(geometry.controlGap).toBeLessThanOrEqual(28);
  await input.fill('short');
  await expect.poll(height).toBe(empty);
});

test('long multiline drafts scroll the composer writing surface', async ({ page }) => {
  await fixture(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const input = page.getByRole('textbox', { name: 'Ask anything' });
  const composer = page.locator('[data-composer-root]');
  await input.fill(Array.from({ length: 12 }, (_, index) => `line${index + 1}`).join('\n'));
  await expect(composer).toHaveAttribute('data-can-expand', 'true');
  await expect
    .poll(() =>
      input.evaluate((textarea) => ({
        textHeight: textarea.getBoundingClientRect().height,
        textScroll: textarea.scrollTop,
        hostHeight: textarea.parentElement?.clientHeight ?? 0,
        hostScroll: textarea.parentElement?.scrollTop ?? 0,
      })),
    )
    .toMatchObject({ textHeight: 288, textScroll: 0, hostHeight: 208 });
  await input.press('End');
  await input.pressSequentially('x');
  await expect.poll(() => input.evaluate((textarea) => textarea.parentElement?.scrollTop ?? 0)).toBeGreaterThan(0);
  const box = await composer.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(264);
  expect(box!.height).toBeLessThanOrEqual(274);
});

test('multiline composer expands into the tall focus card and collapses back', async ({ page }) => {
  await fixture(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const viewport of [
    { width: 1440, height: 900, expandedHeight: 720 },
    { width: 390, height: 844, expandedHeight: 728 },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto('/');
    const input = page.getByRole('textbox', { name: 'Ask anything' });
    const composer = page.locator('[data-composer-root]');
    await expect(input).toBeVisible();
    await input.fill('one\ntwo\nthree\nfour\nfive\nsix\nseven');
    const expand = page.getByRole('button', { name: 'Expand', exact: true });
    await expect(expand).toBeVisible();
    await expect.poll(async () => (await input.boundingBox())!.height).toBeGreaterThan(64);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const stacked = await composer.boundingBox();
    await expand.click();
    await expect(composer).toHaveAttribute('data-expanded', 'true');
    await expect(page.locator('html')).not.toHaveAttribute('data-chat-motion');
    /* The mirrored footer/viewport expansion attributes are committed before
       paint, but Chromium applies their media-scoped padding on the next
       frame; measure the settled reduced-motion geometry. */
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    const expanded = await composer.boundingBox();
    expect(expanded!.height).toBe(viewport.expandedHeight);
    expect(expanded!.width).toBe(stacked!.width);
    const collapse = page.getByRole('button', { name: 'Collapse', exact: true });
    const collapseBox = await collapse.boundingBox();
    expect(collapseBox!.x + collapseBox!.width).toBeCloseTo(expanded!.x + expanded!.width - 10, 1);
    expect(collapseBox!.y).toBeCloseTo(expanded!.y + 10, 1);
    const editorBox = await input.boundingBox();
    expect(editorBox!.x).toBeGreaterThan(expanded!.x);
    expect(editorBox!.width).toBeGreaterThan(expanded!.width * 0.74);
    const sendBox = await page.getByRole('button', { name: 'Send message' }).boundingBox();
    expect(expanded!.y + expanded!.height - (sendBox!.y + sendBox!.height)).toBeLessThanOrEqual(10);
    await collapse.click();
    await expect(composer).not.toHaveAttribute('data-expanded');
    await expect.poll(async () => (await composer.boundingBox())!.height).toBe(stacked!.height);
    await input.fill('short');
    await expect(page.getByRole('button', { name: 'Expand', exact: true })).toHaveCount(0);
  }
});

test('composer expansion preserves field continuity through view transitions', async ({ page }) => {
  const { errors } = await fixture(page);
  await page.addInitScript(() => {
    type ChatTransitionObservation = {
      motion?: string;
      field?: string;
      greeting?: string;
      duration?: string;
      pseudos: (string | null)[];
    };
    const target = window as typeof window & {
      __chatTransitionObservations?: ChatTransitionObservation[];
    };
    target.__chatTransitionObservations = [];
    const start = document.startViewTransition?.bind(document);
    if (!start) return;
    document.startViewTransition = (callback) => {
      const transition = start(callback);
      void transition.ready
        .then(() => {
          const composer = document.querySelector('[data-composer-root]');
          const greeting = document.querySelector('h1')?.parentElement;
          const fieldAnimation = document
            .getAnimations()
            .find(
              (animation) =>
                animation.effect instanceof KeyframeEffect &&
                animation.effect.pseudoElement === '::view-transition-group(chat-field)',
            );
          target.__chatTransitionObservations?.push({
            motion: document.documentElement.dataset.chatMotion,
            field: composer ? getComputedStyle(composer).viewTransitionName : undefined,
            greeting: greeting ? getComputedStyle(greeting).viewTransitionName : undefined,
            duration: fieldAnimation
              ? String(fieldAnimation.effect?.getComputedTiming().duration)
              : undefined,
            pseudos: document
              .getAnimations()
              .map((animation) => (animation.effect as KeyframeEffect)?.pseudoElement ?? null),
          });
        })
        .catch(() => undefined);
      return transition;
    };
  });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const input = page.getByRole('textbox', { name: 'Ask anything' });
  const composer = page.locator('[data-composer-root]');
  await input.fill('one\ntwo\nthree\nfour\nfive\nsix\nseven');

  await page.getByRole('button', { name: 'Expand', exact: true }).click();
  await expect(composer).toHaveAttribute('data-expanded', 'true');
  await expect(input).toBeFocused();
  const checkLayout = async (motion: string, duration: string) => {
    const observation = () =>
      page.evaluate((name) =>
        (
          window as typeof window & {
            __chatTransitionObservations?: {
              motion?: string;
              field?: string;
              duration?: string;
              pseudos: (string | null)[];
            }[];
          }
        ).__chatTransitionObservations?.find((entry) => entry.motion === name),
        motion,
      );
    await expect.poll(observation).toMatchObject({ field: 'chat-field', duration });
    const entry = (await observation())!;
    expect(entry.pseudos).toContain('::view-transition-group(chat-field)');
    // Geometry can move, but the browser must not crossfade text snapshots.
    expect(entry.pseudos.filter((pseudo) => pseudo?.match(/::view-transition-(old|new)\(chat-/))).toEqual([]);
  };
  await checkLayout('layout-expand', '300');
  await page.getByRole('button', { name: 'Collapse', exact: true }).click();
  await expect(composer).not.toHaveAttribute('data-expanded');
  await expect(input).toBeFocused();
  await checkLayout('layout-collapse', '240');
  await expect(page.locator('html')).not.toHaveAttribute('data-chat-motion');
  await expect(input).toHaveValue('one\ntwo\nthree\nfour\nfive\nsix\nseven');
  expect(errors).toEqual([]);
});

test('clearing a draft collapses the composer back to its resting card', async ({ page }) => {
  await fixture(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const input = page.getByRole('textbox', { name: 'Ask anything' });
    const composer = page.locator('[data-composer-root]');
    await expect(input).toBeVisible();
    if (width < 768) {
      await expect(composer).toHaveAttribute('data-composer-compact', 'true');
      await expect.poll(async () => (await composer.boundingBox())!.height).toBe(56);
    }
    const emptyHeight = (await composer.boundingBox())!.height;
    await input.focus();
    if (width < 768) await expect.poll(async () => (await composer.boundingBox())!.height).toBe(96);
    const focusedHeight = (await composer.boundingBox())!.height;
    await input.fill('First line\nSecond line\nThird line\nFourth line');
    await expect.poll(async () => (await composer.boundingBox())!.height).toBeGreaterThan(focusedHeight);
    await input.fill('');
    await expect.poll(async () => (await composer.boundingBox())!.height).toBe(focusedHeight);
    await expect(input).toBeFocused();
    await input.blur();
    await expect.poll(async () => (await composer.boundingBox())!.height).toBe(emptyHeight);
  }
});

test('project scope sits inline in the composer input and indents the draft', async ({ page }) => {
  await fixture(page);
  await page.route('**/api/v2/projects*', (route) =>
    route.fulfill({
      json: {
        projects: [
          {
            id: 'local-project-design',
            name: 'Product Design',
            color: '#e575a8',
            memoryMode: 'default',
            createdAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      },
    }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?project=local-project-design');
  const composer = page.locator('[data-composer-root]');
  const input = page.getByRole('textbox', { name: 'Ask anything' });
  await expect(page.getByText('Product Design', { exact: true })).toBeVisible();
  await expect(input).toHaveAttribute('placeholder', '');
  await expect
    .poll(async () => input.evaluate((element) => getComputedStyle(element).textIndent))
    .not.toBe('0px');
  const iconColor = await page.getByText('Product Design', { exact: true }).evaluate((element) => {
    const icon = element.parentElement?.querySelector('svg');
    return icon ? getComputedStyle(icon).color : null;
  });
  expect(iconColor).toBe('rgb(229, 117, 168)');
  await input.fill('做产品设计案例并梳理用户研究流程');
  await expect(input).toHaveValue('做产品设计案例并梳理用户研究流程');
  await expect.poll(async () => (await composer.boundingBox())?.height ?? 0).toBeGreaterThan(0);
  /* The inline scope prefix leaves less than the full composer width for the
     first line, so a draft that still fits beside it wraps once it grows past
     that remaining width and the fixed two-row card gains a line. */
  const scopedHeight = (await composer.boundingBox())!.height;
  /* The composer redesign (#493) accepts an 84-96 px band for the phone
     composer — the exact height rides on font metrics, so freezing the old
     96 px ceiling failed a correct 90 px render. */
  expect(scopedHeight).toBeGreaterThanOrEqual(84);
  await input.fill(Array.from({ length: 12 }, (_, index) => `第 ${index + 1} 行`).join('\n'));
  const stripOffset = () => input.evaluate((element) =>
    (element.previousElementSibling as HTMLElement).getBoundingClientRect().y -
    element.parentElement!.getBoundingClientRect().y,
  );
  const initialOffset = await stripOffset();
  await input.evaluate((element) => {
    element.parentElement!.scrollTop = 52;
  });
  await expect.poll(async () => input.evaluate((element) => element.parentElement!.scrollTop)).toBe(
    52,
  );
  /* The scope prefix lives inside the scrolling surface and rides along with
     the first line — no compensation transform needed. */
  await expect.poll(stripOffset).toBeCloseTo(initialOffset - 52, 1);
});

test('mobile attachment does not stretch the user bubble or collapse the composer', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const { errors } = await fixture(page);
  const image = `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#456"/></svg>',
  )}`;
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Attachment layout',
        messages: [
          {
            id: 'with-image',
            role: 'user',
            rawText: '看看这个',
            attachments: [
              {
                id: 'local-image',
                name: 'reference.svg',
                kind: 'image',
                mime: 'image/svg+xml',
                size: 128,
                dataUrl: image,
              },
            ],
          },
          { id: 'reply', role: 'assistant', rawText: '看到了。' },
        ],
      },
    }),
  );
  await page.goto(`/chat/${richId}`);
  const userTurn = page.locator('[data-author="user"]').first();
  const bubble = userTurn.locator('[data-slot="message-content"]');
  const attachment = userTurn.locator('[data-attachment-image]').first();
  await expect(bubble).toHaveText('看看这个');
  await expect(attachment).toBeVisible();
  const bubbleBox = await bubble.boundingBox();
  const attachmentBox = await attachment.boundingBox();
  const turnBox = await userTurn.boundingBox();
  expect(bubbleBox!.width).toBeLessThan(attachmentBox!.width * 0.65);
  expect(Math.abs(bubbleBox!.x + bubbleBox!.width - (turnBox!.x + turnBox!.width))).toBeLessThan(1);

  const input = page.getByRole('textbox', { name: 'Follow up' });
  const tools = page.getByRole('button', { name: 'Tools and attachments' });
  await expect(page.getByRole('button', { name: /Reasoning effort:/ })).toBeVisible();
  // A sent image is transcript content, not draft context. The phone composer
  // returns to a compact idle row, but focusing it expands the same textarea.
  const editor = page.locator('[data-composer-root]');
  await expect(editor).toHaveAttribute('data-composer-compact', 'true');
  await expect.poll(async () => (await editor.boundingBox())!.height).toBe(56);
  await expect(input).toBeInViewport();
  await expect(tools).toBeInViewport();
  const inputBox = (await input.boundingBox())!;
  const toolsBox = (await tools.boundingBox())!;
  expect(Math.abs(inputBox.y + inputBox.height / 2 - toolsBox.y - toolsBox.height / 2)).toBeLessThanOrEqual(3);
  await input.focus();
  await expect.poll(async () => (await editor.boundingBox())!.height).toBe(96);
  expect((await input.boundingBox())!.y + (await input.boundingBox())!.height).toBeLessThanOrEqual((await tools.boundingBox())!.y);
  await input.blur();
  await expect.poll(async () => (await editor.boundingBox())!.height).toBe(56);
  await page.screenshot({
    path: testInfo.outputPath('mobile-attachment-bubble-composer.png'),
    animations: 'disabled',
  });
  expect(errors).toEqual([]);
});

test('image search renders saved proxy images with sources inline', async ({ page }) => {
  await fixture(page);
  await page.route('**/api/v2/intelligent-ui/image?*', (route) =>
    route.fulfill({ path: 'public/logo.png', contentType: 'image/png' }),
  );
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Images',
        messages: [
          { id: 'question', role: 'user', rawText: 'Find a logo.' },
          {
            id: 'reply',
            role: 'assistant',
            rawText: 'Here is the logo.',
            toolCalls: [
              {
                id: 'spec',
                name: 'get_connector_spec',
                status: 'completed',
                input: { tool: 'image_search' },
              },
              {
                id: 'images',
                name: 'image_search',
                status: 'completed',
                input: { query: 'Logo' },
                output: 'Model-facing text',
                results: [
                  {
                    url: '/api/v2/intelligent-ui/image?url=logo',
                    title: 'Logo preview',
                    sourceUrl: 'https://example.org/source',
                  },
                  { url: 'https://example.org/unproxied', title: 'Unproxied' },
                ],
              },
            ],
          },
        ],
      },
    }),
  );
  await page.goto(`/chat/${richId}`);
  await expect(page.getByText('Image search', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Image source' })).toHaveAttribute(
    'href',
    'https://example.org/source',
  );
  await expect(page.getByRole('img', { name: 'Unproxied' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Logo preview' }).click();
  await expect(page.getByRole('dialog').getByRole('img', { name: 'Logo preview' })).toBeVisible();
});

test('tool discovery and rejection leave only the explanation', async ({ page }, testInfo) => {
  const { errors } = await fixture(page);
  await page.addInitScript(() => localStorage.setItem('mantine-color-scheme-value', 'auto'));
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Analysis',
        messages: [
          { id: 'question', role: 'user', rawText: 'Plot the monthly totals.' },
          {
            id: 'response',
            role: 'assistant',
            rawText: 'I could not generate the chart.',
            toolCalls: [
              {
                id: 'lookup',
                name: 'search_connectors',
                status: 'completed',
                durationMs: 1250,
                input: { query: '计算与数据可视化' },
                output:
                  'Matching connector tools (2):\n1. code_interpreter (computation) - Python\n2. render_intelligent_ui (visualization) - Chart',
              },
              {
                id: 'spec',
                name: 'get_connector_spec',
                status: 'completed',
                input: { tool: 'code_interpreter' },
                output: 'Internal schema instructions',
              },
              {
                id: 'missing',
                name: 'plot_monthly_totals',
                status: 'failed',
                errorCode: 'unknown_tool',
                output: '',
              },
            ],
          },
        ],
      },
    }),
  );
  await page.goto(`/chat/${richId}`);
  const turn = page.locator('[data-author="assistant"]').last();
  await expect(turn.getByText('I could not generate the chart.')).toBeVisible();
  await expect(turn.locator('[data-activity-id]')).toHaveCount(0);
  await expect(turn).not.toContainText('Internal schema instructions');
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({
        colorScheme,
        reducedMotion: width === 390 ? 'reduce' : 'no-preference',
      });
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
      await expect(turn.locator('[data-activity-id]')).toHaveCount(0);
      await turn.screenshot({
        path: testInfo.outputPath(`tools-${width}-${colorScheme}.png`),
        animations: 'disabled',
      });
    }
  }
  expect(errors).toEqual([]);
});

test('a failed lookup keeps the public limitation and retry visible', async ({ page }, testInfo) => {
  const { errors } = await fixture(page);
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Lookup recovery',
        messages: [
          { id: 'question', role: 'user', rawText: 'Look up the release notes' },
          {
            id: 'answer',
            role: 'assistant',
            rawText: 'I could not verify the current notes, so this answer is limited.',
            summary: 'Search failed; answered with limitations.',
            toolCalls: [
              {
                id: 'lookup',
                name: 'web_search',
                input: { query: 'release notes' },
                status: 'failed',
                ok: false,
                error: 'private timeout diagnostic',
              },
            ],
          },
        ],
      },
    }),
  );
  await page.goto('/chat/' + richId);
  const answer = page.locator('[data-author="assistant"]').last();
  await expect(answer.getByText('I could not verify the current notes')).toBeVisible();
  const summary = answer.getByText('Lookup incomplete. Sources could not be verified.');
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(summary).toBeVisible();
    await expect(answer.getByRole('button', { name: 'Retry reply' })).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath(`failed-lookup-summary-${width}.png`),
      animations: 'disabled',
    });
  }
  await expect(answer.getByRole('button', { name: /\d+ sources/ })).toHaveCount(0);
  await expect(answer.getByText('private timeout diagnostic')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('retrying an interrupted lookup keeps the partial reply as a version', async ({ page }, testInfo) => {
  await fixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) => route.fulfill({
    json: {
      id: richId,
      title: 'Interrupted lookup',
      messages: [
        { id: 'retry-question', role: 'user', rawText: 'Verify the release notes' },
        {
          id: 'partial-answer', role: 'assistant', state: 'failed',
          rawText: 'The first page confirms the release date.',
          toolCalls: [
            { id: 'lookup', name: 'web_search', status: 'completed', results: [
              { url: 'https://example.org/release', title: 'Release date' },
            ] },
            { id: 'fetch', name: 'web_fetch', status: 'failed', retryable: true },
          ],
        },
      ],
    },
  }));
  let requests = 0;
  await page.route('**/api/v2/chat/stream', (route) => {
    requests++;
    const body = route.request().postDataJSON();
    expect(body.sessionId).toBe(richId);
    expect(body.messages.at(-1).content).toBe('Verify the release notes');
    return route.fulfill({
      contentType: 'text/event-stream',
      body: 'data: {"delta":"Both pages now confirm the release date."}\n\ndata: [DONE]\n\n',
    });
  });
  await page.goto(`/chat/${richId}`);
  const partial = page.locator('[data-message-id="partial-answer"]');
  const retry = partial.getByRole('button', { name: 'Try again' });
  await expect(retry).toHaveCount(1);
  await expect(partial.getByRole('button', { name: 'Retry reply' })).toHaveCount(0);
  await expect(partial.getByRole('button', { name: '1 source' })).toBeVisible();
  expectTouchTarget(await retry.boundingBox());
  await page.screenshot({ path: testInfo.outputPath('retry-interrupted-phone.png'), animations: 'disabled' });
  await retry.press('Enter');
  await expect(page.getByText('Both pages now confirm the release date.')).toBeVisible();
  await page.getByRole('button', { name: 'Previous version' }).click();
  await expect(partial.getByText('The first page confirms the release date.')).toBeVisible();
  await expect(partial.getByRole('button', { name: '1 source' })).toBeVisible();
  expect(requests).toBe(1);
});

test('tool recovery distinguishes empty searches, hard failures and uncertain writes', async ({ page }, testInfo) => {
  await fixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  let toolCalls: object[] = [];
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) => route.fulfill({
    json: {
      id: richId,
      title: 'Recovery options',
      messages: [
        { id: 'recovery-question', role: 'user', rawText: 'Check these records' },
        { id: 'recovery-answer', role: 'assistant', rawText: 'The available results are limited.', toolCalls },
      ],
    },
  }));
  const answer = page.locator('[data-message-id="recovery-answer"]');
  toolCalls = [{ id: 'empty', name: 'web_search', status: 'completed', output: 'No results.', results: [] }];
  await page.goto(`/chat/${richId}`);
  await expect(answer.getByText('No matches. Try different keywords.')).toBeVisible();
  await expect(answer.getByRole('button', { name: 'Retry reply' })).toHaveCount(0);

  toolCalls = [{ id: 'hard', name: 'web_search', status: 'failed', retryable: false }];
  await page.reload();
  await expect(answer.getByText('Lookup incomplete. Sources could not be verified.')).toBeVisible();
  await expect(answer.getByText('Try a different source or check the tool settings.')).toBeVisible();
  await expect(answer.getByRole('button', { name: 'Retry reply' })).toHaveCount(0);

  const originalLookup = { id: 'transient', name: 'web_search', input: { query: 'release' }, status: 'failed', retryable: true };
  const recoveredLookup = {
    id: 'recovered', name: 'web_search', input: { query: 'release' }, status: 'completed',
    results: [{ url: 'https://example.org/release', title: 'Release notes' }],
  };
  toolCalls = [originalLookup, { ...recoveredLookup, input: { query: 'something else' } }];
  await page.reload();
  await expect(answer.getByRole('button', { name: 'Retry reply' })).toBeVisible();
  toolCalls = [originalLookup, recoveredLookup];
  await page.reload();
  await expect(answer.getByRole('button', { name: '1 source' })).toBeVisible();
  await expect(answer.getByRole('button', { name: 'Retry reply' })).toHaveCount(0);
  await expect(answer.getByText('Some steps did not finish. Available results are shown.')).toHaveCount(0);
  await answer.locator('[data-turn-disclosure-button]').press('Enter');
  await expect(answer.getByText('Lookup failed')).toBeVisible();

  toolCalls = [{ id: 'write', name: 'save_memory', status: 'failed', retryable: true }];
  await page.reload();
  await expect(answer.getByText('An action may have completed. Verify the result before trying again.')).toBeVisible();
  await expect(answer.getByRole('button', { name: 'Retry reply' })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('recovery-verify-first.png'), animations: 'disabled' });
  await answer.getByRole('button', { name: 'More actions' }).click();
  await expect(page.getByRole('menu', { name: 'More actions' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /^Regenerate/ })).toHaveCount(0);
});

test('tool phases stay readable and Stop keeps completed work and queued drafts', async ({ page }, testInfo) => {
  const { errors } = await fixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  let acknowledge!: () => void;
  const confirmation = new Promise<void>((resolve) => { acknowledge = resolve; });
  let interrupts = 0;
  await page.route('**/api/v2/chat-turns/progress-turn/interrupt', async (route) => {
    interrupts++;
    await confirmation;
    return route.fulfill({ json: { turn: { id: 'progress-turn', status: 'interrupted' } } });
  });
  await page.addInitScript(() => {
    const fetchPage = window.fetch.bind(window);
    let attempts = 0;
    window.fetch = (input, init) => {
      if (!String(input).endsWith('/api/v2/chat/stream')) return fetchPage(input, init);
      const headers = { 'content-type': 'text/event-stream' };
      if (++attempts > 1) {
        return Promise.resolve(new Response('data: {"delta":"The queued reply followed."}\n\ndata: [DONE]\n\n', { headers }));
      }
      const encoder = new TextEncoder();
      return Promise.resolve(new Response(new ReadableStream({
        start(stream) {
          const emit = (name: string, value: unknown) =>
            stream.enqueue(encoder.encode(`event: ${name}\ndata: ${JSON.stringify(value)}\n\n`));
          emit('turn_bound', { turnId: 'progress-turn' });
          stream.enqueue(encoder.encode('data: {"delta":"One observation is verified."}\n\n'));
          emit('tool_use', [{ id: 'calc', name: 'code_interpreter', summary: 'Compare the measurements', input: { code: 'print(42)' } }]);
          emit('tool_progress', { id: 'calc', phase: 'queued' });
          window.addEventListener('fixture-progress-ready', () => {
            emit('tool_progress', { id: 'calc', phase: 'ready' });
            emit('tool_progress', { id: 'calc', stream: 'stdout', chunk: 'Do not show this chunk' });
          }, { once: true });
          window.addEventListener('fixture-progress-batch', () => {
            emit('tool_use', [{ id: 'lookup', name: 'web_search', input: { query: 'measurements' } }]);
            emit('tool_result', { id: 'calc', ok: true, status: 'completed', output: '42' });
            emit('tool_progress', { id: 'calc', phase: 'timeout_warning' });
          }, { once: true });
          init?.signal?.addEventListener('abort', () => stream.error(new DOMException('Aborted', 'AbortError')), { once: true });
        },
      }), { headers }));
    };
  });
  await page.goto('/');
  const composer = page.getByRole('textbox', { name: /^(Ask anything|Follow up)$/ });
  await composer.fill('Check the measurements');
  await page.getByRole('button', { name: 'Send message' }).click();
  const reply = page.locator('[data-author="assistant"]').last();
  await expect(reply.getByText('Preparing to run code')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-progress-ready')));
  await expect(reply.getByText('Running code', { exact: true })).toBeVisible();
  await expect(reply).not.toContainText('Do not show this chunk');
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-progress-batch')));
  await expect(reply.getByText('1 of 2 finished')).toBeVisible();
  await expect(reply).not.toContainText('Taking longer than usual');
  await page.screenshot({ path: testInfo.outputPath('tool-progress-phone.png'), animations: 'disabled' });
  await page.setViewportSize({ width: 1280, height: 860 });
  await expect(reply.getByText('1 of 2 finished')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('tool-progress-desktop.png'), animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 844 });

  await composer.fill('A queued follow-up');
  await composer.press('Control+Enter');
  await expect(page.getByText('1 queued')).toBeVisible();
  const stop = page.getByRole('button', { name: 'Stop generating' });
  await stop.press('Enter');
  await expect(page.getByRole('button', { name: 'Stopping reply' })).toBeDisabled();
  await expect(composer).toBeFocused();
  await expect(page.getByText('Queue paused (1)')).toBeVisible();
  await expect.poll(() => interrupts).toBe(1);
  await page.screenshot({ path: testInfo.outputPath('stopping-phone.png'), animations: 'disabled' });
  acknowledge();
  await expect(reply.getByText('Stopped generating')).toBeVisible();
  await expect(reply.getByText('One observation is verified.')).toBeVisible();
  await expect(page.getByText('The queued reply followed.')).toHaveCount(0);
  await reply.locator('[data-turn-disclosure-button]').press('Enter');
  await expect(reply.locator('[data-state="stopped"]')).toContainText('Execution stopped');
  await reply.getByRole('button', { name: 'Compare the measurements' }).press('Enter');
  await expect(reply.locator('[data-execution-panel]')).toContainText('42');
  const resume = page.getByRole('button', { name: 'Resume queue' });
  expect((await resume.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await resume.click();
  await expect(page.getByText('The queued reply followed.')).toBeVisible();
  expect(interrupts).toBe(1);
  expect(errors).toEqual([]);
});

test('short tool bursts replace the current action and preserve sources', async ({
  page,
}, testInfo) => {
  const { errors } = await fixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    localStorage.setItem('mantine-color-scheme-value', 'auto');
    const original = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (!String(input).endsWith('/api/v2/chat/stream')) return original(input, init);
      const encoder = new TextEncoder();
      let seq = 0;
      return Promise.resolve(
        new Response(
          new ReadableStream({
            start(controller) {
              const emit = (name: string, value: unknown) =>
                controller.enqueue(
                  encoder.encode('event: ' + name + '\ndata: ' + JSON.stringify(value) + '\n\n'),
                );
              const note = (id: string, kind: string, duration: number, text?: string) =>
                emit('turn_event', {
                  version: 1,
                  turnId: 'calm-turn',
                  at: 5,
                  seq: ++seq,
                  type: 'activity.upsert',
                  activity: {
                    id,
                    kind,
                    phase: 'done',
                    startedAt: 10,
                    endedAt: 10 + duration,
                    text,
                  },
                });
              const search = (id: string, host: string) => {
                emit('tool_use', [{ id, name: 'web_search', input: { query: host } }]);
                emit('tool_result', {
                  id,
                  ok: true,
                  status: 'completed',
                  results: [{ url: 'https://' + host, title: host }],
                });
              };
              controller.enqueue(
                encoder.encode(
                  'data: ' +
                    JSON.stringify({ delta: '我会先查阅资料，核实不同来源的说法。' }) +
                    '\n\n',
                ),
              );
              emit('tool_use', [
                { id: 'initial-lookup', name: 'web_search', input: { query: 'first try' } },
              ]);
              window.addEventListener('fixture-next', () =>
                emit('tool_use', [
                  {
                    id: 'reading',
                    name: 'web_fetch',
                    input: { urls: ['https://a.test/', 'https://b.test/'] },
                  },
                ]),
              );
              window.addEventListener('fixture-next-done', () =>
                emit('tool_result', { id: 'reading', ok: false, status: 'failed' }),
              );
              window.addEventListener(
                'fixture-first-failure',
                () =>
                  emit('tool_result', {
                    id: 'initial-lookup',
                    ok: false,
                    status: 'failed',
                    error: 'private first failure',
                  }),
                { once: true },
              );
              window.addEventListener(
                'fixture-first-result',
                () => {
                  note('thinking-again', 'reasoning', 200);
                  search('search-one', 'first.test');
                },
                { once: true },
              );
              window.addEventListener('fixture-thinking', () =>
                emit('turn_event', {
                  version: 1, turnId: 'calm-turn', at: 5, seq: ++seq,
                  type: 'activity.upsert',
                  activity: { id: 'thinking-again', kind: 'reasoning', phase: 'running', startedAt: 10 },
                }),
                { once: true },
              );
              window.addEventListener(
                'fixture-tool-burst',
                () => {
                  for (let index = 0; index < 6; index += 1) {
                    note('synthesis-' + index, 'synthesis', 80);
                    note('reasoning-' + index, 'reasoning', 400);
                    search('search-' + index, 'site' + index + '.test');
                  }
                  note(
                    'public-summary',
                    'reasoning_summary',
                    0,
                    'Compared evidence from several sites.',
                  );
                },
                { once: true },
              );
              window.addEventListener(
                'fixture-tool-failure',
                () => {
                  emit('tool_use', [
                    {
                      id: 'read-failure',
                      name: 'web_fetch',
                      input: { url: 'https://unavailable.test' },
                    },
                  ]);
                  emit('tool_result', {
                    id: 'read-failure',
                    ok: false,
                    status: 'failed',
                    error: 'private timeout diagnostic',
                  });
                },
                { once: true },
              );
              window.addEventListener(
                'fixture-tool-recovered',
                () => {
                  emit('tool_use', [
                    {
                      id: 'read-recovered',
                      name: 'web_fetch',
                      input: { url: 'https://alternative.test' },
                    },
                  ]);
                  emit('tool_result', {
                    id: 'read-recovered',
                    ok: true,
                    status: 'completed',
                    url: 'https://alternative.test',
                    title: 'Alternative source',
                    output: 'Verified evidence',
                  });
                  controller.enqueue(
                    encoder.encode(
                      'data: ' +
                        JSON.stringify({
                          choices: [
                            { delta: { content: 'The alternative supports this finding.' } },
                          ],
                        }) +
                        '\n\n',
                    ),
                  );
                  controller.enqueue(encoder.encode('data: [DONE]\n\n'));
                  controller.close();
                },
                { once: true },
              );
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
      );
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Temporary chat' }).click();
  const composer = page.getByRole('textbox', { name: 'Ask anything' });
  await composer.fill('Compare these sources');
  await page.getByRole('button', { name: 'Send message' }).click();
  const assistant = page.locator('[data-author="assistant"]').last();
  const activity = assistant.locator('[data-activity-id]');
  await expect(activity).toHaveText('Searching the web');
  const slot = await activity.elementHandle();
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-next')));
  await expect(activity).toHaveText('Reading 2 pages');
  await page.screenshot({
    path: testInfo.outputPath('current-action.png'),
    animations: 'disabled',
  });
  expect(await slot!.evaluate((node) => node.isConnected)).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-next-done')));
  await expect(activity).toHaveText('Searching the web');
  await expect(assistant.locator('[data-tool-run-trace]:visible')).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-first-failure')));
  await expect(activity).toHaveCount(0);
  await expect(assistant.getByText('private first failure')).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-thinking')));
  await expect(activity.locator('..')).toHaveAttribute('role', 'status');
  await expect(activity).toHaveText('Thinking');
  await page.screenshot({
    path: testInfo.outputPath('thinking-live.png'),
    animations: 'disabled',
  });
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-first-result')));
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-tool-burst')));
  await expect(assistant.getByText('Compared evidence from several sites.')).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-tool-failure')));
  await expect(assistant.getByText('private timeout diagnostic')).toHaveCount(0);
  await expect(assistant.getByText('Failed', { exact: true })).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-tool-recovered')));
  await expect(assistant.getByText('The alternative supports this finding.')).toBeVisible();
  await expect(assistant.locator('p').first()).toHaveText('我会先查阅资料，核实不同来源的说法。');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(assistant.getByRole('button', { name: /\d+ sources/ })).toBeVisible();
  await expect(assistant.getByRole('button', { name: 'View activity' })).toHaveCount(0);
  await expect(activity).toHaveCount(0);
  await assistant.getByRole('button', { name: '8 sources' }).click();
  await expect(
    page.getByRole('link', { name: 'Alternative source — alternative.test' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: /unavailable\.test/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('web activity shows only useful pages after a mixed read', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { errors } = await fixture(page);
  await page.addInitScript(() => localStorage.setItem('mantine-color-scheme-value', 'auto'));
  const intro =
    '我会先查阅公开的设计指南，再检查当前聊天界面的交互状态和动效实现。\n\n重点看三个地方：发送消息时的布局变化、工具调用的展示方式，以及回复结束时的滚动位置。';
  const calls = [
    {
      id: 'search-one',
      name: 'web_search',
      status: 'completed',
      input: { query: 'Sources' },
      results: [
        { url: 'https://developer.mozilla.org/', title: 'MDN' },
        { url: 'https://developer.mozilla.org/#reference', title: 'Duplicate anchor' },
        { url: 'not-a-url', title: 'Invalid source' },
        { url: 'https://web.dev/', title: 'Web performance' },
        { url: 'https://www.w3.org/', title: 'W3C' },
      ],
    },
    {
      id: 'read-one',
      name: 'web_fetch',
      status: 'completed',
      input: { url: 'https://news.test/one' },
      url: 'https://news.test/one',
      title: 'Research notes',
      output: 'Saved page text',
    },
    {
      id: 'read-batch',
      name: 'web_fetch',
      status: 'completed',
      input: { urls: ['https://news.test/two', 'https://broken.test/'] },
      results: [{ url: 'https://news.test/two', title: 'Methodology' }],
      output: 'Batch output',
    },
    {
      id: 'read-retry',
      name: 'web_fetch',
      status: 'completed',
      input: { url: 'https://news.test/two#next' },
      url: 'https://news.test/two#next',
      title: 'Methodology',
      output: 'More page text',
    },
    {
      id: 'search-failed',
      name: 'web_search',
      status: 'failed',
      ok: false,
      input: { query: 'private failed attempt' },
      error: 'private raw search error',
    },
  ];
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Evidence review',
        messages: [
          {
            id: 'evidence-question',
            role: 'user',
            rawText:
              '请对照设计规范，看看 Socrates 的聊天界面还能怎样改进。\n\n尤其是工具调用和生成回复时的体验。',
          },
          {
            id: 'evidence-answer',
            role: 'assistant',
            rawText: intro + '\n\n建议先稳定正文的位置，再把搜索结果收进可展开的来源列表。',
            toolCalls: calls.map((call) => ({ ...call, textOffset: intro.length })),
          },
        ],
      },
    }),
  );
  await page.goto(`/chat/${richId}`);
  const answer = page.locator('[data-author="assistant"]').last();
  await expect(
    answer.getByText('建议先稳定正文的位置，再把搜索结果收进可展开的来源列表。'),
  ).toBeVisible();
  const sources = answer.getByRole('button', { name: /\d+ sources/ });
  const activity = answer.getByRole('button', { name: 'View activity', exact: true });
  await expect(sources).toHaveAttribute('aria-expanded', 'false');
  await expect(activity).toHaveCount(0);
  await expect(answer.getByText('Execution steps')).toHaveCount(0);
  await expect(answer.locator('details')).toHaveCount(0);
  await expect(
    answer.getByText('Some steps did not finish. Available results are shown.'),
  ).toBeVisible();
  await expect(answer).not.toContainText(
    /private failed attempt|private raw search error|Batch output/,
  );
  await page.screenshot({ path: testInfo.outputPath('expanded.png') });
  await sources.click();
  const mdn = page.getByRole('link', { name: 'MDN — developer.mozilla.org' });
  await expect(mdn.getByText('MDN', { exact: true })).toBeVisible();
  await expect(mdn.getByText('developer.mozilla.org', { exact: true })).toBeVisible();
  await expect(mdn).toHaveAttribute('href', 'https://developer.mozilla.org/');
  expect((await mdn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(page.getByRole('link', { name: /Duplicate anchor|Invalid source/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Close sources' }).click();
  await expect(mdn).toBeHidden();

  /* Reload at the desktop width: switching the same message from the phone
     drawer to the anchored popover otherwise leaves the closing drawer mounted
     while the new surface animates in. */
  await page.setViewportSize({ width: 1280, height: 844 });
  await page.reload();
  await expect(sources).toBeVisible();
  await sources.click();
  // Measure both labels in the same frame while the popover scales into view.
  await expect(mdn).toBeVisible();
  const [sourceTitleBox, sourceHostBox] = await mdn
    .getByText(/^(MDN|developer\.mozilla\.org)$/)
    .evaluateAll((labels) =>
      labels.map((label) => {
        const { x, y } = label.getBoundingClientRect();
        return { x, y };
      }),
    );
  expect(Math.abs(sourceTitleBox.x - sourceHostBox.x)).toBeLessThanOrEqual(1);
  expect(sourceHostBox.y).toBeGreaterThan(sourceTitleBox.y + 8);
  await sources.click();
  await page.setViewportSize({ width: 390, height: 844 });

  await expect(answer.locator('[data-activity-id]')).toHaveCount(0);
  await sources.click();
  await expect(page.getByRole('link', { name: 'Research notes — news.test' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Methodology — news.test' })).toHaveCount(1);
  await expect(page.getByRole('link', { name: /broken\.test/ })).toHaveCount(0);
  await expect(answer).not.toContainText(
    /private failed attempt|private raw search error|Batch output|raw failure/,
  );
  await page.getByRole('button', { name: 'Close sources' }).click();
  await expect(mdn).toBeHidden();
  await expect(sources).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dictate', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Voice input' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Conversation options' }).click();
  await expect(page.getByRole('menuitem', { name: 'Share this conversation' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu', { name: 'Conversation options' })).toBeHidden();
  const settings = page.getByRole('button', { name: /Reasoning effort: Auto/ });
  await settings.click();
  await page
    .getByRole('dialog', { name: 'Select model' })
    .getByRole('button', { name: 'Reasoning effort Auto' })
    .click();
  await expect(effortLevel(page, 'Auto')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(settings).toBeFocused();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(2, 400);
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
      await expect(answer.locator('[data-activity-id]')).toHaveCount(0);
      await expect(page.locator('[data-composer-root]')).toBeInViewport();
      await page.locator('[data-chat-viewport]').evaluate((element) => {
        element.scrollTop = 0;
      });
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: testInfo.outputPath(`activity-${width}-${colorScheme}.png`),
        animations: 'disabled',
      });
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('navigation', { name: 'Chat shortcuts' })).toHaveCount(0);
  await page.getByRole('button', { name: 'New chat', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Ask anything' })).toBeVisible();
  await page.addInitScript(() => {
    localStorage.setItem(
      'socrates-web-preferences',
      JSON.stringify({ state: { language: 'zh' }, version: 0 }),
    );
  });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(`/chat/${richId}`);
  const zhSources = answer.getByRole('button', { name: /\d+ 个来源/ });
  await zhSources.click();
  await expect(mdn).toBeVisible();
  await expect(answer.getByRole('button', { name: '查看活动记录' })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('drawer-zh.png'), animations: 'disabled' });
  await page.getByRole('button', { name: '关闭来源' }).click();
  await expect(mdn).toBeHidden();
  await expect(answer.locator('[data-activity-id]')).toHaveCount(0);
  await page.mouse.move(2, 400);
  await page.locator('[data-chat-viewport]').evaluate((element) => {
    element.scrollTop = 0;
  });
  await page.screenshot({ path: testInfo.outputPath('activity-zh.png'), animations: 'disabled' });
  await page.setViewportSize({ width: 320, height: 568 });
  const options = page.getByRole('button', { name: '对话选项' });
  await expect(options).toBeInViewport({ ratio: 1 });
  const controls = await page.locator('[data-thread-actions] button:visible').evaluateAll((buttons) =>
    buttons.map((button) => {
      const { left, right } = button.getBoundingClientRect();
      return { left, right };
    }),
  );
  expect(controls.length).toBeGreaterThanOrEqual(2);
  for (const [i, control] of controls.entries()) {
    if (i > 0) expect(control.left).toBeGreaterThanOrEqual(controls[i - 1].right);
    expect(control.right).toBeLessThanOrEqual(320);
  }
  await options.click();
  await expect(page.getByRole('menuitem', { name: '分享此对话' })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expect(options).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath('chat-320.png'), animations: 'disabled' });
  expect(errors).toEqual([]);
});

test('running commands keep inspected results open when a later command fails', async ({
  page,
}, testInfo) => {
  const { errors } = await fixture(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      'socrates-web-preferences',
      JSON.stringify({ state: { language: 'zh' }, version: 0 }),
    );
    const original = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (!String(input).endsWith('/api/v2/chat/stream')) return original(input, init);
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          const send = (value: unknown, event?: string) =>
            controller.enqueue(
              encoder.encode(
                (event ? 'event: ' + event + '\n' : '') + 'data: ' + JSON.stringify(value) + '\n\n',
              ),
            );
          send({ delta: '我会先检查数据，再依次运行转换、校验和绘图命令。' });
          const commands = [
            'python convert.py --input data.csv',
            'python verify.py',
            'python plot.py',
          ];
          send(
            commands.map((command, index) => ({
              id: 'run-' + index,
              name: 'Bash',
              input: { command },
            })),
            'tool_use',
          );
          send(
            {
              id: 'run-0',
              ok: true,
              status: 'completed',
              durationMs: 1200,
              output: 'Converted 12 rows',
            },
            'tool_result',
          );
          window.addEventListener(
            'finish-batch',
            () => {
              send(
                {
                  id: 'run-1',
                  ok: false,
                  status: 'failed',
                  userMessage: '缺少日期列。',
                  error: 'private diagnostic',
                },
                'tool_result',
              );
              send(
                {
                  id: 'run-2',
                  ok: true,
                  status: 'completed',
                  durationMs: 2100,
                  output: 'Chart saved',
                },
                'tool_result',
              );
              send({ delta: '\n\n已转换 12 行数据。校验时发现缺少日期列。' });
              send(
                {
                  version: 1,
                  turnId: 'batch',
                  seq: 1,
                  at: 10,
                  type: 'activity.upsert',
                  activity: {
                    id: 'outline',
                    kind: 'reasoning_summary',
                    phase: 'done',
                    startedAt: 10,
                    text: '转换数据后核对日期列。',
                    summarySource: 'answer',
                  },
                },
                'turn_event',
              );
              controller.enqueue(encoder.encode('data: [DONE]\n\n'));
              controller.close();
            },
            { once: true },
          );
        },
      });
      return Promise.resolve(
        new Response(stream, { headers: { 'content-type': 'text/event-stream' } }),
      );
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: '临时对话' }).click();
  const composer = page.getByRole('textbox', { name: '有什么想问的？' });
  await composer.fill('帮我检查数据并画图。');
  await composer.press('Enter');
  const answer = page.locator('[data-author="assistant"]').last();
  const toggle = answer.locator('[data-turn-disclosure-button]');
  await expect(toggle).toHaveAccessibleName('3 条命令 已结束 1/3 项');
  await toggle.click();
  const first = answer.getByRole('button', { name: /已运行命令 1\.2s/ });
  await expect(answer.getByRole('listitem')).toHaveCount(3);
  await expect(answer.locator('li[data-state="running"]')).toHaveCount(2);
  await expect(answer).not.toContainText('python verify.py');
  await expect(answer).not.toContainText('python plot.py');
  await answer.screenshot({
    path: testInfo.outputPath('running-batch.png'),
    animations: 'disabled',
  });
  await first.click();
  const result = answer.getByText('Converted 12 rows');
  await expect(result).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('finish-batch')));
  await expect(answer.getByText('已转换 12 行数据。校验时发现缺少日期列。', { exact: true })).toBeVisible();
  await expect(answer.getByRole('button', { name: /思路摘要/ })).toHaveCount(0);
  await expect(toggle).toContainText('3 项工具操作');
  await expect(toggle).toContainText('1 项失败');
  await expect(first).toHaveAttribute('aria-expanded', 'true');
  await expect(result).toBeVisible();
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await answer.getByRole('button', { name: /代码运行失败/ }).press('Enter');
  await expect(answer.getByText('缺少日期列。', { exact: true })).toBeVisible();
  await expect(answer).not.toContainText('private diagnostic');
  await expect(answer.locator('[data-activity-id]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('grouped work keeps searches, image previews and command details inline', async ({
  page,
}, testInfo) => {
  const { errors } = await fixture(page);
  await page.setViewportSize({ width: 1280, height: 1040 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem(
      'socrates-web-preferences',
      JSON.stringify({ state: { language: 'zh' }, version: 0 }),
    );
    localStorage.setItem('mantine-color-scheme-value', 'auto');
  });
  const intro = '我先查一下如何从位移图判断速度，再核对三张图里的读数。';
  const middle = '位移图上，直线的斜率表示速度。三张图的时间刻度不同，需要先换算成秒。';
  const setup = intro + '\n\n' + middle;
  const before = setup + '\n\n我把换算步骤写进脚本，接下来逐张对照坐标轴，检查结果。';
  const charts = [260, 150, 190].map((width, index) => ({
    fileId: 'chart-' + index,
    width,
    color: ['#3778cb', '#008974', '#c57928'][index],
  }));
  for (const { fileId, width, color } of charts) {
    await page.route(`**/api/v2/files/${fileId}/raw*`, (route) =>
      route.fulfill({
        contentType: 'image/svg+xml',
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="170">
        <rect width="100%" height="100%" fill="#f4f6fa"/>
        <path d="M24 40H${width - 18}M24 75H${width - 18}M24 110H${width - 18}" stroke="#dce2eb"/>
        <path d="M24 18V142H${width - 16}" fill="none" stroke="#5c6370" stroke-width="2"/>
        <path d="M24 142L${width - 28} 32" stroke="${color}" stroke-width="4"/>
        <circle cx="${width - 28}" cy="32" fill="${color}" r="5"/>
        <g fill="#5c6370" font-size="14"><text x="6" y="20">s</text><text x="${width - 22}" y="158">t</text></g>
      </svg>`,
      }),
    );
  }
  const commands = [
    'python convert.py --time-unit seconds --distance-unit meters --input measurements.csv --output normalized-measurements.csv',
    'python slope.py --input normalized-measurements.csv',
    'python verify.py --expected 3',
  ];
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: '比较三张位移图',
        messages: [
          {
            id: 'charts',
            role: 'user',
            rawText: '这三张图的速度一样吗？',
            attachments: charts.map(({ fileId }) => ({
              id: fileId,
              fileId,
              kind: 'image',
              name: fileId + '.png',
              mime: 'image/png',
              size: 800,
            })),
          },
          {
            id: 'chart-answer',
            role: 'assistant',
            rawText:
              before +
              '\n\n三张图的速度**相同**。把位移变化量除以对应的时间间隔，都得到 $3\\,\\mathrm{m/s}$。',
            toolCalls: [
              ...['位移时间图', '斜率的物理意义', '速度单位换算'].map((query, index) => ({
                id: 'search-' + index,
                name: 'web_search',
                status: 'completed',
                textOffset: intro.length,
                input: { query },
                results: [{ url: 'https://physics.test/notes/' + index, title: query + '讲义' }],
              })),
              ...['convert.py', 'slope.py', 'convert.py'].map((path, index) => ({
                id: 'edit-' + index,
                name: 'Edit',
                status: 'completed',
                textOffset: setup.length,
                input: { path },
                output: 'Saved',
              })),
              {
                id: 'setup',
                name: 'Bash',
                status: 'completed',
                textOffset: setup.length,
                input: { command: 'python -m py_compile convert.py slope.py' },
                output: 'Done',
              },
              ...charts.map(({ fileId }) => ({
                id: 'read-' + fileId,
                name: 'read_attachment',
                status: 'completed',
                textOffset: before.length,
                input: { fileId },
                output: 'image',
              })),
              ...commands.map((command, index) => ({
                id: 'command-' + index,
                name: 'Bash',
                status: 'completed',
                textOffset: before.length,
                input: { command },
                durationMs: 1100 + index * 700,
                output: 'Done',
              })),
            ],
          },
        ],
      },
    }),
  );
  await page.goto('/chat/' + richId);
  const answer = page.locator('[data-message-id="chart-answer"]');
  const triggers = answer.locator('[data-turn-disclosure-button]');
  await expect(triggers).toHaveText([
    '已搜索网页 3 次',
    '已编辑 2 个文件，已运行 1 条命令',
    '已查看 3 张图像',
    '已运行 3 条命令',
  ]);
  await expect(answer.locator('.katex')).toBeVisible();
  const images = answer.getByRole('button', { name: /^预览 chart/ });
  await expect(images).toHaveCount(3);
  await images.nth(1).click();
  const viewer = page.getByRole('dialog');
  await expect(viewer.getByRole('img', { name: 'chart-1.png' })).toBeVisible();
  await viewer.getByRole('button', { name: '下一张图像' }).click();
  await expect(viewer.getByRole('img', { name: 'chart-2.png' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(images.nth(1)).toBeFocused();
  await triggers.last().press('Enter');
  const command = answer.getByRole('button', { name: /已运行命令 1\.1s/ });
  await expect(command).toBeVisible();
  await expect(answer).not.toContainText('python convert.py');
  await triggers.last().blur();
  await page.mouse.move(0, 0);
  await answer.scrollIntoViewIfNeeded();
  const rect = (await answer.boundingBox())!;
  await page.screenshot({
    clip: { x: rect.x - 16, y: rect.y, width: rect.width + 32, height: rect.height },
    path: testInfo.outputPath('grouped-work.png'),
    animations: 'disabled',
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expectTouchTarget(await command.boundingBox());
  await expect(answer.getByRole('listitem')).toHaveCount(3);
  await expect(answer.locator('[data-execution-panel]')).toHaveCount(0);
  expect(await answer.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(
    1,
  );
  expect((await images.first().boundingBox())!.y).toBe((await images.last().boundingBox())!.y);
  await page.screenshot({
    path: testInfo.outputPath('grouped-phone.png'),
    animations: 'disabled',
  });
  await command.press('Enter');
  await expect(answer.locator('[data-slot="code-block-content"]')).toHaveText(commands[0]!);
  await expect(answer.locator('[data-execution-panel]')).toContainText('Done');
  await triggers.first().click();
  await expect(answer.getByText('斜率的物理意义', { exact: true })).toBeVisible();
  await expect(command).toHaveAttribute('aria-expanded', 'true');
  expect(errors).toEqual([]);
});

test('tool summaries follow their paragraphs and preview only the referenced upload', async ({
  page,
}, testInfo) => {
  await fixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem(
      'socrates-web-preferences',
      JSON.stringify({ state: { language: 'zh' }, version: 0 }),
    );
    localStorage.setItem('mantine-color-scheme-value', 'auto');
  });
  const intro = '我会先检查图中的数据，再根据坐标计算变化率。';
  const middle = '图中横轴是时间，纵轴是距离。可以用两点之间的斜率求平均速度。';
  await page.route('**/api/v2/files/orbit-image/raw*', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#fafafa"/><path d="M32 18V172H302" fill="none" stroke="#444" stroke-width="3"/><path d="M32 172L280 32" fill="none" stroke="#2874b8" stroke-width="5"/><g font-size="18"><text x="8" y="38">6</text><text x="276" y="192">2</text></g></svg>',
    }),
  );
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: '图像分析',
        messages: [
          {
            id: 'image-question',
            role: 'user',
            rawText: '帮我分析这张图。',
            attachments: [
              {
                id: 'upload',
                fileId: 'orbit-image',
                kind: 'image',
                name: 'chart.png',
                mime: 'image/png',
                size: 800,
              },
            ],
          },
          {
            id: 'image-answer',
            role: 'assistant',
            rawText: intro + '\n\n' + middle + '\n\n平均速度为每秒 3 米。',
            toolCalls: [
              {
                id: 'read-chart',
                name: 'read_attachment',
                status: 'completed',
                textOffset: intro.length,
                input: { fileId: 'orbit-image' },
                output: 'image description',
              },
              {
                id: 'speed',
                name: 'code_interpreter',
                status: 'completed',
                textOffset: intro.length + 2 + middle.length,
                input: { code: 'print(6/2)' },
                output: '3',
                summary: '计算两点间的平均速度',
              },
            ],
          },
        ],
      },
    }),
  );
  await page.goto('/chat/' + richId);
  const answer = page.locator('[data-message-id="image-answer"]');
  const traces = answer.locator('[data-tool-run-trace]');
  await expect(traces).toHaveCount(2);
  await expect(answer.locator('p, [data-slot="trace-title"]')).toHaveText([
    intro,
    '已查看 1 张图像',
    middle,
    '计算两点间的平均速度',
    '平均速度为每秒 3 米。',
  ]);
  const thumbnail = traces.first().getByRole('button', { name: '预览 chart.png' });
  await expect(thumbnail.locator('img')).toBeVisible();
  const calculation = traces.last().getByRole('button', { name: '计算两点间的平均速度' });
  await expect(calculation).toHaveAttribute('aria-expanded', 'false');
  await expect(traces.last()).not.toContainText('print(');
  await page.screenshot({
    path: testInfo.outputPath('inline-tools-phone.png'),
    animations: 'disabled',
  });
  await calculation.press('Enter');
  await expect(traces.last().locator('[data-slot="code-block-content"]')).toHaveText('print(6/2)');
  const result = traces.last().getByText('3', { exact: true });
  await expect(result).toBeVisible();
  await calculation.press('Enter');
  await expect(result).toBeHidden();
  await expect(calculation).toBeFocused();
  await thumbnail.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(thumbnail).toBeFocused();
  const toggle = traces.first().getByRole('button', { name: '已查看 1 张图像' });
  await toggle.click();
  await expect(thumbnail).toBeHidden();
  await toggle.press('Enter');
  await expect(thumbnail).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 840 });
  await page.emulateMedia({ colorScheme: 'light' });
  await traces.last().scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath('inline-tools-desktop.png'),
    animations: 'disabled',
  });
});

test('saved execution captions describe code and search without exposing code', async ({
  page,
}, testInfo) => {
  await fixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: '月球轨道',
        messages: [
          { id: 'orbit-question', role: 'user', rawText: '月球的轨道有多扁？' },
          {
            id: 'orbit-answer',
            role: 'assistant',
            rawText: '月球轨道接近圆形，离心率约为 0.055。',
            toolCalls: [
              {
                id: 'orbit-code',
                name: 'code_interpreter',
                status: 'completed',
                input: { code: 'print((405500-363300)/(405500+363300))' },
                output: '0.05489',
                summary: '根据远近地点距离计算轨道离心率',
              },
              {
                id: 'orbit-search',
                name: 'web_search',
                status: 'completed',
                input: { query: 'moon orbit' },
                summary: '核对月球轨道参数',
                results: [{ url: 'https://example.org/orbit', title: 'Moon orbit' }],
              },
            ],
          },
        ],
      },
    }),
  );
  await page.goto('/chat/' + richId);
  const trace = page.locator('[data-tool-run-trace]');
  const group = trace.locator('[data-turn-disclosure-button]');
  await expect(group).toContainText('Used 2 tools');
  await expect(group).not.toContainText('根据远近地点距离计算轨道离心率');
  await group.press('Enter');
  await expect(trace.getByRole('listitem').last()).toContainText('核对月球轨道参数');
  await expect(trace.getByRole('listitem').first()).toContainText('根据远近地点距离计算轨道离心率');
  await page.screenshot({
    path: testInfo.outputPath('execution-caption.png'),
    animations: 'disabled',
  });
  await expect(trace).not.toContainText('print(');
  const code = trace.getByRole('listitem').first();
  await code.getByRole('button').click();
  await expect(code.locator('[data-slot="code-block-content"]')).toHaveText(
    'print((405500-363300)/(405500+363300))',
  );
  await expect(code.getByText('0.05489')).toBeVisible();
  await expect(code.getByRole('button', { name: '运行代码' })).toHaveCount(0);
});

test('a code-only reply keeps output separate from diagnostics, with its own Copy action', async ({ page }, testInfo) => {
  await fixture(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      configurable: true,
      value: async (text: string) => { document.documentElement.dataset.testClipboard = text; },
    });
  });
  await page.setViewportSize({ width: 320, height: 720 });
  const code = 'print(6 / 2)  # ' + 'long comment '.repeat(12);
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Calculation',
        messages: [
          { id: 'question', role: 'user', rawText: 'Calculate 6 / 2.' },
          {
            id: 'result',
            role: 'assistant',
            rawText: '',
            toolCalls: [
              { id: 'calc', name: 'code_interpreter', status: 'completed', input: { code }, output: '3', stderr: 'Warning from the environment' },
            ],
          },
        ],
      },
    }),
  );
  await page.goto('/chat/' + richId);
  const panel = page.locator('[data-execution-panel]');
  await expect(panel.getByText('3', { exact: true })).toBeVisible();
  const wrap = panel.getByRole('button', { name: 'Enable word wrap' });
  await wrap.click();
  await expect(wrap).toHaveAttribute('aria-pressed', 'true');
  const source = panel.locator('[data-slot="code-block-content"]');
  await expect(source).toHaveText(code);
  expect(await source.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  await expect(panel.getByRole('button', { name: 'Copy code' })).toBeVisible();
  await expect(panel.getByText('Diagnostics', { exact: true })).toBeVisible();
  await expect(panel.getByText('Warning from the environment')).toBeVisible();
  const copyOutput = panel.getByRole('button', { name: 'Copy output' });
  const copyBox = (await copyOutput.boundingBox())!;
  expect(copyBox.width).toBeCloseTo(44, 0);
  expect(copyBox.height).toBeCloseTo(44, 0);
  expect(copyBox.y).toBeLessThan((await source.boundingBox())!.y);
  await copyOutput.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-test-clipboard', '3');
  await expect(panel.getByText('Copied', { exact: true })).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath('execution-output-phone.png'), animations: 'disabled' });
});

test('completed tool work settles into one quiet inline trace', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const { errors } = await fixture(page);
  await page.addInitScript(() => localStorage.setItem('mantine-color-scheme-value', 'auto'));
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Release review',
        messages: [
          { id: 'tool-card-user', role: 'user', rawText: 'Check the release notes.' },
          {
            id: 'tool-card-answer',
            role: 'assistant',
            rawText: 'The release adds a clearer source audit and faster search summaries.',
            toolCalls: [
              {
                id: 'tool-card-search',
                name: 'web_search',
                status: 'completed',
                durationMs: 1200,
                input: { query: 'release notes' },
                results: [
                  { url: 'https://a.test/notes', title: 'A notes' },
                  { url: 'https://b.test/notes', title: 'B notes' },
                  { url: 'https://c.test/notes', title: 'C notes' },
                ],
              },
              {
                id: 'tool-card-fetch',
                name: 'web_fetch',
                status: 'completed',
                durationMs: 800,
                input: { url: 'https://docs.example.com/notes' },
                output: 'Saved page text',
              },
              {
                id: 'tool-card-code',
                name: 'code_interpreter',
                status: 'completed',
                durationMs: 500,
                input: { command: 'print(1)' },
                output: '1',
              },
            ],
          },
        ],
      },
    }),
  );
  await page.goto(`/chat/${richId}`);
  const answer = page.locator('[data-author="assistant"]').last();
  const trace = answer.locator('[data-tool-run-trace]');
  await expect(trace).toBeVisible();
  await expect(trace).toHaveCSS('border-top-width', '0px');
  await expect(trace).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const trigger = trace.getByRole('button', { name: /Used 3 tools/ });
  await expect(trigger).toHaveCSS('border-top-width', '0px');
  await expect(trigger).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  expect((await trace.boundingBox())!.height).toBeLessThan(40);
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trace.getByText('Used 3 tools', { exact: true })).toBeVisible();
  await expect(trace.getByText('4 sites · 2.5s', { exact: true })).toBeVisible();
  await expect(trace.getByText('Searched the web', { exact: true })).toBeHidden();

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
    await page.screenshot({
      path: testInfo.outputPath(`tool-trace-${colorScheme}.png`),
      animations: 'disabled',
    });
  }

  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(trace.getByText('Searched the web', { exact: true })).toBeVisible();
  await expect(trace.getByText('release notes', { exact: true })).toBeVisible();
  await expect(trace.getByText('Read a web page', { exact: true })).toBeVisible();
  await expect(trace.getByText('docs.example.com', { exact: true })).toBeVisible();
  await expect(trace.getByText('Ran code', { exact: true })).toBeVisible();
  await expect(trace.getByRole('listitem')).toHaveCount(3);
  await page.screenshot({
    path: testInfo.outputPath('tool-trace-expanded.png'),
    animations: 'disabled',
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expectTouchTarget(await trigger.boundingBox());
  await page.screenshot({
    path: testInfo.outputPath('tool-trace-phone.png'),
    animations: 'disabled',
  });
  const codeStep = trace.getByRole('button', { name: /Ran code/ });
  expectTouchTarget(await codeStep.boundingBox());
  await codeStep.click();
  await expect(trace.getByText('Output', { exact: true })).toBeVisible();
  await expect(trace.getByText('1', { exact: true })).toBeVisible();
  await page.evaluate(() =>
    localStorage.setItem(
      'socrates-web-preferences',
      JSON.stringify({ state: { language: 'zh' }, version: 0 }),
    ),
  );
  await page.reload();
  await expect(page.getByText('使用了 3 个工具', { exact: true })).toBeVisible();
  await expect(page.getByText('4 个网站 · 2.5s', { exact: true })).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('tool-trace-phone-zh.png'),
    animations: 'disabled',
  });
  expect(errors).toEqual([]);
});

async function openCitationAnswer(page: Page, grouped = false, longList = false) {
  await fixture(page);
  await page.route('**/api/v2/favicons?*', (route) => route.fulfill({ status: 404 }));
  const quote = 'The Moon is an average of **384,400 kilometers** from Earth.';
  const first = {
    id: 'source-1',
    url: 'https://science.nasa.gov/moon/facts/',
    title: 'NASA Moon Facts',
    snippet: 'The average Earth–Moon distance is 384,400 kilometers.',
  };
  const extra = { id: 'source-2', url: 'https://example.org/background', title: 'Other result' };
  const more = grouped
    ? [
        { id: 'source-3', url: 'https://example.com/moon', title: '月球与地球的距离', snippet: '月球绕地球运行的轨道并非正圆。' },
        { id: 'source-4', url: 'https://example.net/orbit', title: 'Lunar orbit' },
      ]
    : [];
  const additional = longList ? Array.from({ length: 10 }, (_, index) => ({
    url: `https://example.org/other/${index + 1}`,
    title: `Background reading ${index + 1}`,
  })) : [];
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Verified inline citation',
        messages: [
          { id: 'citation-user', role: 'user', rawText: 'How far is the Moon?' },
          {
            id: 'citation-answer',
            role: 'assistant',
            rawText:
              quote +
              ' [Referenced pages:,,] Other distances vary. [9] [Referenced pages: [2], [3]]',
            toolCalls: [
              {
                id: 'moon-lookup',
                name: 'web_search',
                input: { query: 'moon distance' },
                results: [extra, ...more, ...additional, first],
              },
            ],
            turnRuntime: {
              sources: [first, extra, ...more],
              citations: [
                { id: 'citation-1', sourceId: first.id },
                { id: 'citation-2', sourceId: extra.id },
                ...more.map(({ id }) => ({ id: 'cite-' + id, sourceId: id })),
              ],
              claims: [
                {
                  id: 'claim-1',
                  start: 0,
                  end: quote.length,
                  quote,
                  citationIds: ['citation-1', ...more.map(({ id }) => 'cite-' + id)],
                },
                {
                  id: 'claim-2',
                  start: quote.length + 1,
                  end: quote.length + 4,
                  quote: 'Bad',
                  citationIds: ['citation-2'],
                },
              ],
            },
          },
        ],
      },
    }),
  );
  await page.goto('/chat/' + richId);
  return { first, extra };
}

test.describe('touch citations', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 }, colorScheme: 'dark' });

  test('verified source group keeps prose line height and opens all links', async ({
    page,
  }, testInfo) => {
    await openCitationAnswer(page, true);
    const paragraph = page
      .locator('[data-message-id="citation-answer"] p')
      .filter({ hasText: 'Other distances' });
    const trigger = paragraph.locator('[data-slot="citation-trigger"]');
    await expect(trigger).toHaveCount(1);
    await expect(trigger.locator('[data-citation-count]')).toHaveText('+2');
    const metrics = await trigger.evaluate((node) => {
      const prose = node.closest('p')!;
      const height = prose.getBoundingClientRect().height;
      const pill = node.querySelector('[data-citation-pill]')!.getBoundingClientRect().height;
      const spacer = document.createElement('span');
      spacer.style.display = 'inline-block';
      spacer.style.width = getComputedStyle(node).width;
      spacer.style.marginInline = getComputedStyle(node).marginInline;
      node.replaceWith(spacer);
      const baseline = prose.getBoundingClientRect().height;
      spacer.replaceWith(node);
      return { height, baseline, pill };
    });
    expect(metrics.pill).toBeLessThanOrEqual(20);
    expect(metrics.height).toBeCloseTo(metrics.baseline, 0);
    await page.screenshot({ path: testInfo.outputPath('citation-compact.png') });
    await trigger.tap();
    const links = page.getByRole('dialog', { name: 'Source preview' }).getByRole('link');
    await expect(links).toHaveCount(3);
    await expect(links.nth(1)).toHaveAttribute('href', 'https://example.com/moon');
    await expect(links.nth(2)).toHaveAttribute('href', 'https://example.net/orbit');
    await expect(links.first()).toContainText('The average Earth–Moon distance is 384,400 kilometers.');
    await expect(links.nth(1)).toContainText('月球绕地球运行的轨道并非正圆。');
    await page.screenshot({ path: testInfo.outputPath('citation-group.png'), animations: 'disabled' });
  });

  test('verified source opens a preview on tap', async ({ page }, testInfo) => {
    const { first } = await openCitationAnswer(page);
    const trigger = page.getByRole('button', { name: 'NASA Moon Facts · science.nasa.gov' });
    await expect(trigger).toBeVisible();
    expect((await trigger.boundingBox())!.height).toBeCloseTo(44, 0);
    await trigger.tap();
    const preview = page.getByRole('dialog', { name: 'Source preview' });
    await expect(preview.getByRole('link', { name: 'Open source' })).toHaveAttribute(
      'href',
      first.url,
    );
    await expect(preview.getByText(first.snippet)).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('citation-touch.png'), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await expect(preview).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test('long sources drawer scrolls independently and returns focus', async ({ page }, testInfo) => {
    await openCitationAnswer(page, false, true);
    const trigger = page.getByRole('button', { name: '12 sources' });
    await trigger.tap();
    const drawer = page.getByRole('dialog', { name: '12 sources' });
    const scroller = drawer.locator('[data-source-scroll]');
    await expect(drawer.getByRole('region', { name: 'Cited sources' })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('sources-drawer.png'), animations: 'disabled' });
    const lastLink = drawer.getByRole('link', { name: /Background reading 10/ });
    await lastLink.scrollIntoViewIfNeeded();
    await expect.poll(() => scroller.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
    await expect(lastLink).toBeInViewport();
    await drawer.getByRole('button', { name: 'Close sources' }).click();
    await expect(drawer).toBeHidden();
    await expect(trigger).toBeFocused();
  });
});

test('verified source appears beside its claim, while unmatched links stay in Sources', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const { first, extra } = await openCitationAnswer(page);
  const answer = page.locator('[data-message-id="citation-answer"]');
  const paragraph = answer.locator('p').filter({ hasText: 'Other distances vary.' });
  const cite = paragraph.getByRole('button', { name: 'NASA Moon Facts · science.nasa.gov' });
  await expect(cite.locator('[data-citation-mark] svg')).toBeVisible();
  expect((await cite.boundingBox())!.height).toBeLessThanOrEqual(20);
  const sourceMenu = answer.getByRole('button', { name: '2 sources' });
  await expect(sourceMenu.locator('svg').first()).toBeVisible();
  await expect(paragraph).not.toContainText('Referenced pages');
  await expect(cite.locator('[data-citation-label]')).toHaveText('science.nasa.gov');
  await cite.focus();
  await expect(page.getByRole('dialog', { name: 'Source preview' })).toHaveCount(0);
  await cite.press('Enter');
  const preview = page.getByRole('dialog', { name: 'Source preview' });
  const original = preview.getByRole('link', { name: 'Open source' });
  await expect(original).toHaveAttribute('href', first.url);
  await expect(original).toHaveAttribute('target', '_blank');
  await expect(preview.getByText(first.snippet)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(preview).toBeHidden();
  await expect(cite).toBeFocused();
  const neighbors = await cite.evaluate((link) => ({
    before: link.previousSibling?.textContent,
    after: link.nextSibling?.textContent,
  }));
  expect(neighbors.before).toMatch(/from Earth\.$/);
  expect(neighbors.after?.trim()).toBe('Other distances vary.');
  await expect(paragraph.locator('br')).toHaveCount(0);
  await expect(paragraph.getByRole('button')).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath('inline-citation-desktop.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(cite).toBeVisible();
  await expect(sourceMenu.getByText('2', { exact: true })).toBeVisible();
  await expect(sourceMenu.getByText('2 sources', { exact: true })).toBeHidden();
  expect((await sourceMenu.boundingBox())!.height).toBeCloseTo(44, 0);
  await sourceMenu.click();
  const cited = page.getByRole('region', { name: 'Cited sources' });
  const additional = page.getByRole('region', { name: 'Other sources' });
  await expect(cited.getByRole('link', { name: /NASA Moon Facts/ })).toHaveAccessibleDescription(first.snippet);
  await expect(cited.getByRole('link', { name: /Other result/ })).toHaveCount(0);
  const otherSource = additional.getByRole('link', { name: /Other result/ });
  await expect(otherSource).toHaveAttribute('href', extra.url);
  await expect(otherSource.locator('span > svg')).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('inline-citation-phone.png'),
    animations: 'disabled',
  });
});

test('a completed quick lookup has one sources entry, while stopped sources stay available', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 820 });
  await fixture(page);
  const lookup = {
    id: 'lookup',
    name: 'web_search',
    input: { query: 'lunar geology' },
    results: [{ url: 'https://example.org/moon', title: 'Lunar geology reference' }],
  };
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Search activity',
        messages: [
          { id: 'lookup-user', role: 'user', rawText: 'What does this source say?' },
          {
            id: 'lookup-done',
            role: 'assistant',
            rawText: 'A finished answer.',
            toolCalls: [lookup],
          },
          { id: 'lookup-stop-question', role: 'user', rawText: 'Try a different source.' },
          {
            id: 'lookup-stopped',
            role: 'assistant',
            rawText: 'A partial answer.',
            state: 'cancelled',
            toolCalls: [lookup],
          },
          { id: 'lookup-fail-question', role: 'user', rawText: 'Try another source.' },
          {
            id: 'lookup-failed',
            role: 'assistant',
            rawText: 'A failed lookup.',
            toolCalls: [
              {
                ...lookup,
                status: 'failed',
                isError: true,
                results: [],
                result: 'Source service unavailable',
              },
            ],
          },
        ],
      },
    }),
  );
  await page.goto('/chat/' + richId);
  const done = page.locator('[data-message-id="lookup-done"]');
  const sources = done.getByRole('button', { name: '1 source' });
  await expect(sources).toHaveCount(1);
  await expect(done.getByRole('button', { name: 'Searched 1 website', exact: true })).toHaveCount(
    0,
  );
  await expect(done.getByRole('button', { name: /Found 1 source|View activity/ })).toHaveCount(0);
  await sources.click();
  await expect(page.getByRole('link', { name: /Lunar geology reference/ })).toHaveAttribute(
    'href',
    'https://example.org/moon',
  );
  const stopped = page.locator('[data-message-id="lookup-stopped"]');
  await expect(
    stopped.getByRole('button', { name: 'Searched 1 website', exact: true }),
  ).toHaveCount(0);
  await expect(stopped.getByRole('button', { name: /Found 1 source|View activity/ })).toHaveCount(
    0,
  );
  const stoppedSources = stopped.getByRole('button', { name: '1 source' });
  await stoppedSources.click();
  await expect(sources).toHaveAttribute('aria-expanded', 'false');
  await expect(stoppedSources).toHaveAttribute('aria-expanded', 'true');
  // The previous popover exits through a transition. Only the stopped result should remain.
  const reference = page.getByRole('link', { name: /Lunar geology reference/ });
  await expect(reference).toHaveCount(1);
  await expect(reference).toBeVisible();
  await expect(reference).toHaveAttribute('href', 'https://example.org/moon');
  await expect(
    page
      .locator('[data-message-id="lookup-failed"]')
      .getByRole('button', { name: /Search failed|\d+ sources?/ }),
  ).toHaveCount(0);
});

test('mixed tool activity distinguishes failed, stopped and missing results', async ({ page }, testInfo) => {
  await fixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Partial lookup',
        messages: [
          { id: 'partial-lookup-question', role: 'user', rawText: 'Compare the observations.' },
          {
            id: 'partial-lookup',
            role: 'assistant',
            rawText: 'One observation was available. The others could not be verified.',
            toolCalls: [
              { id: 'done', name: 'web_search', status: 'completed', summary: 'Find the observations' },
              { id: 'failed', name: 'web_search', status: 'failed', userMessage: 'The source service is unavailable.' },
              { id: 'stopped', name: 'web_search', status: 'cancelled' },
              { id: 'unreturned', name: 'web_search' },
            ],
          },
        ],
      },
    }),
  );
  await page.goto(`/chat/${richId}`);
  const trace = page.locator('[data-message-id="partial-lookup"] [data-tool-run-trace]');
  const trigger = trace.getByRole('button', { name: /4 tool steps/ });
  await expect(trigger).toContainText('1 failed · 1 stopped · 1 without a result');
  await expect(trigger).not.toContainText('Searched the web');
  await expect(trigger.locator(':scope > svg')).toHaveCSS('opacity', '0.8');
  expectTouchTarget(await trigger.boundingBox());
  await trigger.press('Enter');
  await expect(trace.locator('[data-state="done"]')).toContainText('Find the observations');
  await expect(trace.locator('[data-state="error"]')).toContainText('Lookup failed');
  await expect(trace.locator('[data-state="error"]')).toContainText('The source service is unavailable.');
  await expect(trace.locator('[data-state="stopped"]')).toContainText('Execution stopped');
  await expect(trace.locator('[data-state="unreturned"]')).toContainText('No result returned');
  await page.screenshot({ path: testInfo.outputPath('tool-outcomes-phone.png'), animations: 'disabled' });
  await trigger.press('Enter');
  await expect(trigger).toBeFocused();
  await expect(trace.locator('[data-state="error"]')).toBeHidden();
});

test('sources open on the first click after search progress disappears', async ({ page }) => {
  const { errors } = await fixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const fetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (!String(input).endsWith('/api/v2/chat/stream')) return fetch(input, init);
      const encoder = new TextEncoder();
      return Promise.resolve(
        new Response(
          new ReadableStream({
            start(controller) {
              const emit = (event: string, payload: unknown) =>
                controller.enqueue(
                  encoder.encode('event: ' + event + '\ndata: ' + JSON.stringify(payload) + '\n\n'),
                );
              emit('tool_use', [
                {
                  id: 'focused-search',
                  name: 'web_search',
                  input: { query: 'lunar geology' },
                  summary: 'Find studies of lunar rock formations',
                },
              ]);
              window.addEventListener(
                'fixture-finish-focused-search',
                () => {
                  emit('tool_result', {
                    id: 'focused-search',
                    ok: true,
                    status: 'completed',
                    results: [
                      { url: 'https://example.org/moon', title: 'Lunar geology reference' },
                    ],
                  });
                  emit('tool_summary', {
                    id: 'focused-search',
                    name: 'web_search',
                    summary: 'Found a study of lunar basalts',
                  });
                  controller.enqueue(
                    encoder.encode(
                      'data: {"delta":"The reference supports this result."}\n\ndata: [DONE]\n\n',
                    ),
                  );
                  controller.close();
                },
                { once: true },
              );
            },
          }),
          { headers: { 'Content-Type': 'text/event-stream' } },
        ),
      );
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Temporary chat' }).click();
  await page
    .getByRole('textbox', { name: 'Ask anything' })
    .fill('Find a source for lunar geology.');
  await page.getByRole('button', { name: 'Send message' }).click();

  const reply = page.locator('[data-author="assistant"]').last();
  const activity = reply.locator('[data-activity-id]');
  await expect(activity).toHaveText('Find studies of lunar rock formations');
  await expect(reply.getByText('In progress', { exact: true })).toBeVisible();
  /* A running step stays visibly alive: its title carries the sheen until it
     settles. CSS modules scope the keyframe name, so assert the running
     animation by its cadence. */
  await expect(activity.locator('bdi')).not.toHaveCSS('animation-name', 'none');
  await expect(activity.locator('bdi')).toHaveCSS('animation-duration', '1.8s');
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-finish-focused-search')));
  await expect(reply.locator('[data-activity-id]')).toHaveCount(0);
  await expect(reply.locator('[data-tool-run-trace]')).toContainText(
    'Found a study of lunar basalts',
  );
  const sources = reply.getByRole('button', { name: '1 source' });
  await sources.click();
  await expect(sources).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('link', { name: /Lunar geology reference/ })).toBeVisible();
  await sources.press('Tab');
  await expect(page.getByRole('link', { name: /Lunar geology reference/ })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(sources).toBeFocused();
  await sources.press('Enter');
  await expect(sources).toHaveAttribute('aria-expanded', 'false');
  await expect(sources).toBeFocused();
  expect(errors).toEqual([]);
});

test('chat header and settled actions stay aligned through quick changes', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    if (!localStorage.getItem('mantine-color-scheme-value'))
      localStorage.setItem('mantine-color-scheme-value', 'dark');
  });
  const { errors, shareVisibility } = await fixture(page);
  const richText = [
    '导数衡量函数在某一点附近变化的快慢。对于 $f(x)=x^2$，导数是 $f′(x)=2x$。',
    '',
    '```bash',
    'printf "2x\\n"',
    '```',
    '',
    '这个例子说明，先观察平均变化率，再让区间趋近于零，就得到瞬时变化率。借助图形可以把切线斜率和代数极限联系起来；继续比较不同的点，就能看到斜率如何随 x 改变。'.repeat(
      6,
    ),
  ].join('\n');
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: '理解导数',
        messages: [
          {
            id: 'glass-user',
            role: 'user',
            rawText: '什么是导数？',
            createdAt: '2026-12-12T08:00:00.000Z',
          },
          {
            id: 'glass-assistant',
            role: 'assistant',
            rawText: richText,
            summary: '先用变化率解释，再给一个简单例子。',
            createdAt: '2026-12-12T08:00:02.000Z',
            toolCalls: [
              {
                id: 'lookup',
                name: 'web_search',
                input: { query: '导数' },
                results: [
                  { url: 'https://example.org/a', title: '定义' },
                  { url: 'https://example.org/b', title: '例题' },
                  { url: 'https://math.test/', title: '计算' },
                ],
              },
              {
                id: 'follow-up-lookup',
                name: 'web_search',
                input: { query: 'derivative slope' },
                status: 'completed',
                results: [],
              },
            ],
          },
        ],
      },
    }),
  );
  const feedbackRatings: unknown[] = [];
  await page.route('**/api/v2/messages/glass-assistant/feedback*', (route) => {
    feedbackRatings.push((route.request().postDataJSON() as { rating?: unknown } | null)?.rating);
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto(`/chat/${richId}`);

  const assistant = page.locator('[data-author="assistant"]').last();
  const viewport = page.locator('[data-chat-viewport]');
  const sources = assistant.getByRole('button', { name: '3 sources' });
  await expect(sources).toHaveAttribute('aria-expanded', 'false');
  await expect(assistant.getByText('先用变化率解释，再给一个简单例子。')).toHaveCount(0);
  await sources.click();
  await expect(sources).toHaveAttribute('aria-expanded', 'true');
  const sourceBrowser = page.getByRole('dialog', { name: '3 sources' });
  const firstSource = sourceBrowser.getByRole('link', { name: /定义 — example\.org/ });
  await expect(firstSource).toBeVisible();
  await expect(firstSource).toHaveCSS('min-height', '44px');
  await expect(sourceBrowser.getByRole('link', { name: /例题 — example\.org/ })).toBeVisible();
  await expect(sourceBrowser.getByRole('link', { name: /计算 — math\.test/ })).toBeVisible();
  await expect(sourceBrowser.getByRole('searchbox')).toHaveCount(0);
  await sources.click();
  await expect(sources).toHaveAttribute('aria-expanded', 'false');

  await expect(assistant.locator('[data-activity-id]')).toHaveCount(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(1);

  const bottom = assistant.locator('[data-turn-actions]');
  await expect(bottom.getByRole('button', { name: 'Copy message' })).toBeVisible();
  const moreAction = bottom.getByRole('button', { name: 'More actions' });
  /* Touch rows surface the rating and retry controls directly. */
  await expect(bottom.getByRole('button')).toHaveCount(7);
  await expect(bottom.getByRole('button', { name: 'Feedback' })).toHaveCount(0);
  const shareAction = bottom.getByRole('button', { name: 'Share conversation' });
  await expect(shareAction).toBeVisible();
  await expect(bottom.getByRole('button', { name: 'Read aloud' })).toHaveCount(0);
  await expect(bottom.getByRole('button', { name: 'Helpful', exact: true })).toBeVisible();
  await expect(bottom.getByRole('button', { name: 'Not helpful', exact: true })).toBeVisible();
  await expect(bottom.getByRole('button', { name: 'Regenerate', exact: true })).toBeVisible();
  for (const button of await bottom.getByRole('button').all()) {
    const bounds = (await button.boundingBox())!;
    expect(bounds.width).toBeCloseTo(36, 0);
    expect(bounds.height).toBeCloseTo(36, 0);
  }
  await expect(moreAction).toBeVisible();
  await bottom.scrollIntoViewIfNeeded();
  await expect(bottom).toBeVisible();
  const before = await bottom.boundingBox();
  const moreX = (await moreAction.boundingBox())!.x;
  await bottom.getByRole('button', { name: 'Helpful', exact: true }).click();
  await expect.poll(() => feedbackRatings.at(-1)).toBe('up');
  await expect(
    bottom.getByRole('button', { name: 'Remove positive feedback', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await bottom.getByRole('button', { name: 'Not helpful', exact: true }).click();
  await expect.poll(() => feedbackRatings.at(-1)).toBe('down');
  const removeNegative = bottom.getByRole('button', { name: 'Remove negative feedback', exact: true });
  await expect(removeNegative).toHaveAttribute('aria-pressed', 'true');
  await removeNegative.click();
  await expect.poll(() => feedbackRatings.at(-1)).toBe('none');
  expect((await bottom.boundingBox())!.y).toBe(before!.y);
  expect((await bottom.boundingBox())!.height).toBe(before!.height);
  expect((await moreAction.boundingBox())!.x).toBe(moreX);

  const replyMenu = page.getByRole('menu', { name: 'More actions' });
  await moreAction.press('Enter');
  await expect(replyMenu.getByRole('menuitem', { name: 'Regenerate' })).toHaveCount(0);
  await expect(replyMenu.getByRole('menuitemradio', { name: 'Helpful', exact: true })).toHaveCount(0);
  const readItem = replyMenu.getByRole('menuitem', { name: 'Read aloud' });
  await expect(readItem).toBeVisible();
  await expect(replyMenu.getByRole('menuitem', { name: 'Share conversation' })).toHaveCount(0);
  await readItem.click();
  const stopReading = bottom.getByRole('button', { name: 'Stop reading' });
  await expect(stopReading).toBeVisible();
  await stopReading.click();
  await expect(stopReading).toHaveCount(0);
  await shareAction.click();
  const shareDialog = page.getByRole('dialog', { name: 'Share conversation' });
  await expect(shareDialog).toBeVisible();
  expect(shareVisibility()).toBeNull();
  await page.keyboard.press('Escape');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

  const chrome = page.locator('[data-thread]');
  await expect(chrome).toBeVisible();
  await expect(chrome).toHaveCSS('background-color', await cssVarColor(page, '--background'));
  await expect(viewport).toBeVisible();
  await expect
    .poll(() => viewport.evaluate((element) => getComputedStyle(element).marginBlockStart))
    .not.toBe('0px');
  const options = page.getByRole('button', { name: 'Conversation options' });
  await options.click();
  const conversationMenu = page.getByRole('menu', { name: 'Conversation options' });
  await expect(
    conversationMenu.getByRole('menuitem', { name: 'Share this conversation' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(conversationMenu).toBeHidden();
  const topBox = await options.boundingBox();
  const chromeBox = await chrome.boundingBox();
  expect(topBox!.y).toBeGreaterThanOrEqual(chromeBox!.y - 1);
  expect(topBox!.y + topBox!.height).toBeLessThanOrEqual(chromeBox!.y + chromeBox!.height + 1);

  await page.mouse.move(20, 400);
  await viewport.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(bottom).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('chat-glass-phone-dark-actions.png'),
    animations: 'disabled',
  });
  await viewport.evaluate((element) => element.scrollTo({ top: 0 }));
  await page.screenshot({
    path: testInfo.outputPath('chat-glass-phone-dark.png'),
    animations: 'disabled',
  });
  await viewport.evaluate((element) => element.scrollTo({ top: 520 }));
  expect(await viewport.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await page.screenshot({
    path: testInfo.outputPath('chat-glass-phone-dark-scroll.png'),
    animations: 'disabled',
  });

  await page.setViewportSize({ width: 320, height: 700 });
  await expect(moreAction).toBeVisible();
  expect(
    await bottom.evaluate((element) => element.scrollWidth - element.clientWidth),
  ).toBeLessThanOrEqual(1);
  await moreAction.press('Enter');
  await expect(replyMenu.getByRole('menuitem', { name: 'Delete message' })).toBeVisible();
  const menuBounds = (await replyMenu.boundingBox())!;
  expect(menuBounds.x).toBeGreaterThanOrEqual(11);
  expect(menuBounds.x + menuBounds.width).toBeLessThanOrEqual(309);
  await page.screenshot({
    path: testInfo.outputPath('reply-menu-320.png'),
    animations: 'disabled',
  });
  await page.keyboard.press('Escape');
  await expect(moreAction).toBeFocused();

  const capture = async (
    device: string,
    width: number,
    height: number,
    scheme: 'light' | 'dark',
  ) => {
    await page.setViewportSize({ width, height });
    await page.evaluate(
      (value) => localStorage.setItem('mantine-color-scheme-value', value),
      scheme,
    );
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
    await expect(assistant.getByText('先用变化率解释，再给一个简单例子。')).toHaveCount(0);
    await expect(sources).toBeVisible();
    await expect(page.getByText(/^bash$/i)).toBeVisible();
    await viewport.evaluate((element) => element.scrollTo({ top: 0 }));
    await page.screenshot({
      path: testInfo.outputPath(`chat-glass-${device}-${scheme}.png`),
      animations: 'disabled',
    });
  };
  for (const [device, width, height, scheme] of [
    ['phone', 390, 844, 'light'],
    ['desktop', 1280, 850, 'light'],
    ['desktop', 1280, 850, 'dark'],
  ] as const)
    await capture(device, width, height, scheme);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(sources).toBeVisible();
  await expect(page.getByText(/^bash$/i)).toBeVisible();
  await viewport.evaluate((element) => element.scrollTo({ top: 520 }));
  expect(await viewport.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await page.screenshot({
    path: testInfo.outputPath('chat-glass-phone-reduced-motion.png'),
    animations: 'disabled',
  });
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
  await expect(templates.getByRole('option', { name: 'Manage templates' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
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
  const sidebar = page.getByRole('navigation', { name: 'Navigation' });
  const search = sidebar.getByRole('button', { name: 'Search chats' });
  await expect(search).toBeVisible();
  await search.click();
  const dialog = page.getByRole('dialog', { name: 'Search' });
  await expect(dialog).toBeVisible();
  const input = dialog.getByRole('combobox', { name: 'Search' });
  await expect(input).toBeFocused();
  await input.press('Enter');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(search).toBeFocused();
  await expect(composer).toHaveValue('draft in progress');
  await sidebar.getByRole('button', { name: 'Collapse sidebar' }).click();
  await expect(search.getByText('Search chats')).toBeHidden();
  await search.click();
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

test('mode transitions preserve drafts and restore composer geometry', async ({ page }) => {
  const { errors } = await fixture(page);
  await page.addInitScript(() => {
    type ModeTransitionObservation = {
      motion?: string;
      field?: string;
      pseudos: (string | null)[];
    };
    const target = window as typeof window & {
      __modeTransitionObservations?: ModeTransitionObservation[];
    };
    target.__modeTransitionObservations = [];
    const start = document.startViewTransition?.bind(document);
    if (!start) return;
    document.startViewTransition = (callback) => {
      const transition = start(callback);
      void transition.ready
        .then(() => {
          const composer = document.querySelector('[data-composer-root]');
          target.__modeTransitionObservations?.push({
            motion: document.documentElement.dataset.chatMotion,
            field: composer ? getComputedStyle(composer).viewTransitionName : undefined,
            pseudos: document
              .getAnimations()
              .map((animation) => (animation.effect as KeyframeEffect)?.pseudoElement ?? null),
          });
        })
        .catch(() => undefined);
      return transition;
    };
  });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    const input = page.getByRole('textbox', { name: 'Ask anything' });
    await input.fill('Draft');
    const form = page.locator('[data-composer-root]');
    await expect
      .poll(() => form.evaluate((element) => element.getAnimations({ subtree: true }).length))
      .toBe(0);
    const initial = await form.boundingBox();
    for (const name of ['Tutor', 'Chat']) {
      if (width <= 768) {
        /* Phones carry no mode switcher — the Learning flow is the tutor
           entry: it persists the mode and lands on this same home. Apply the
           persisted write the way it does and reload the home for it. */
        await page.evaluate((next) => {
          const stored = JSON.parse(
            localStorage.getItem('socrates-web-chat-options') ?? 'null',
          ) as { state?: Record<string, unknown>; version?: number } | null;
          localStorage.setItem(
            'socrates-web-chat-options',
            JSON.stringify({
              state: { ...stored?.state, mode: next.toLowerCase() },
              version: stored?.version ?? 0,
            }),
          );
        }, name);
        await page.goto('/');
      } else {
        await page.getByRole('button', { name: 'More', exact: true }).click();
        const option = page.getByRole('menuitemradio', { name, exact: true });
        await option.click();
      }
      if (name === 'Tutor') {
        await expect(
          page.getByRole('heading', { name: /What would you like to learn\?/ }),
        ).toBeVisible();
        if (width > 768) {
          /* Mode changes swap the page body in one frame; the hook records any
             view transition that still runs for the swap. */
          expect(
            await page.evaluate(
              () =>
                (
                  window as typeof window & {
                    __modeTransitionObservations?: unknown[];
                  }
                ).__modeTransitionObservations?.length ?? 0,
            ),
          ).toBe(0);
        }
      } else {
        await expect(
          page.getByRole('heading', { name: /What's on your mind today\?/ }),
        ).toBeVisible();
      }
      if (width > 768) {
        await expect(page.locator('html')).not.toHaveAttribute('data-chat-motion');
        // Inspect the live nodes after the transition layer has gone away.
        // Waiting for visibility alone would miss a second fade from opacity 0.
        const replay = await page.locator('h1, [data-composer-root]').evaluateAll((nodes) =>
          nodes.flatMap((node) =>
            node
              .getAnimations({ subtree: true })
              .filter(
                (animation) =>
                  animation instanceof CSSAnimation && animation.playState === 'running',
              )
              .map((animation) => (animation as CSSAnimation).animationName),
          ),
        );
        expect(
          replay.filter((animation) =>
            /sc-enter|sc-fade-in|greeting-in|chip-slot-in/.test(animation),
          ),
        ).toEqual([]);
        await expect(input).toHaveValue('Draft');
        await expect(page.getByRole('link', { name: 'Learning', exact: true })).toBeVisible();
      }
      /* Composer geometry is identical in either mode. */
      await expect.poll(async () => (await form.boundingBox())?.height).toBe(initial!.height);
    }
  }
  expect(errors).toEqual([]);
});

test('menu mode changes preserve drafts and route snapshots avoid a second entrance', async ({
  page,
}) => {
  await fixture(page);
  await page.goto('/');
  const draft = page.getByRole('textbox', { name: 'Ask anything' });
  await draft.fill('Keep this draft');
  await page.evaluate(() => {
    const stage = document.querySelector('[data-route-stage]')!;
    const animate = stage.animate.bind(stage);
    stage.animate = (...args) => {
      const animation = animate(...args);
      const frames = (animation.effect as KeyframeEffect).getKeyframes();
      if (frames[0]?.opacity != null) {
        const root = document.documentElement;
        root.dataset.entrances = String(Number(root.dataset.entrances ?? 0) + 1);
        root.dataset.startOpacity = String(frames[0].opacity);
      }
      return animation;
    };
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (update) => {
      const root = document.documentElement;
      root.dataset.snapshot = 'pending';
      const transition = start(update);
      void transition.ready.then(() => {
        root.dataset.snapshot = getComputedStyle(stage).opacity;
      });
      return transition;
    };
  });
  const root = page.locator('html');
  const more = page.getByRole('button', { name: 'More', exact: true });
  for (const name of ['Tutor', 'Chat']) {
    await more.press('Enter');
    const mode = page.getByRole('menuitemradio', { name, exact: true });
    await mode.press('Enter');
    await expect(more).toBeFocused();
    /* Mode swaps apply in one frame: no route snapshot, no stage entrance. */
    await expect(root).not.toHaveAttribute('data-snapshot', /[\s\S]*/);
    await expect(root).not.toHaveAttribute('data-chat-motion');
    await expect(root).not.toHaveAttribute('data-entrances');
    await expect(draft).toHaveValue('Keep this draft');
    await more.press('Enter');
    await expect(mode).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await root.evaluate((element) => element.removeAttribute('data-snapshot'));
  }
  for (const [i, name] of ['Library', 'Learning', 'Plugins', 'New chat'].entries()) {
    await page.getByRole('link', { name, exact: true }).click();
    await expect(root).toHaveAttribute('data-entrances', String(i + 1));
    await expect(root).not.toHaveAttribute('data-snapshot');
    expect(Number(await root.getAttribute('data-start-opacity'))).toBeGreaterThan(0);
  }
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  await expect(root).toHaveAttribute('data-snapshot', '1');
  await expect(root).toHaveAttribute('data-entrances', '4');
});

test('pressing navigation and composer controls keeps their hit boxes stationary', async ({
  page,
}) => {
  await fixture(page);
  await page.goto('/');
  const rail = page.locator('[data-workspace-rail]:visible');
  const library = rail.getByRole('link', { name: 'Library', exact: true });
  const tools = page.getByRole('button', { name: 'Tools and attachments' });
  await expect(tools).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const control of [tools, library]) {
    await control.hover();
    const before = await control.boundingBox();
    await page.mouse.down();
    await control.evaluate(async (element) => {
      await Promise.all(element.getAnimations().map((animation) => animation.finished));
    });
    expect(await control.boundingBox()).toEqual(before);
    await page.mouse.move(1, 1);
    await page.mouse.up();
    /* Menu triggers open on press start: the cancelled release leaves the
       tools menu up, and its modal layer would block the next control. */
    const menu = page.getByRole('menu', { name: 'Tools and attachments' });
    if (await menu.count()) {
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
    }
  }
  await library.click();
  await expect(library).toHaveAttribute('aria-current', 'page');
  await expect(rail.getByRole('link', { name: 'New chat', exact: true })).not.toHaveAttribute(
    'aria-current',
  );
});

test('desktop sidebar keeps titles steady and menus return keyboard focus', async ({
  page,
}, testInfo) => {
  const { errors } = await fixture(page);
  await page.setViewportSize({ width: 1200, height: 780 });
  await page.addInitScript(() => localStorage.setItem('mantine-color-scheme-value', 'auto'));
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.route('**/api/v2/projects*', (route) =>
    route.fulfill({ json: { projects: [{ id: 'research', name: 'Calculus notes' }] } }),
  );
  await page.goto('/');
  const rail = page.locator('[data-workspace-rail]:visible');
  const more = rail.getByRole('button', { name: 'More', exact: true });
  await more.press('Enter');
  const mode = page.getByRole('menuitemradio', { name: 'Chat', exact: true });
  await expect(mode).toBeChecked();
  await page.screenshot({
    path: testInfo.outputPath('desktop-light-menu.png'),
    animations: 'disabled',
  });
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();

  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const recent = rail.getByRole('link', { name: 'Understanding derivatives' });
  await recent.click();
  await expect(recent).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('heading', { name: 'Example', exact: true })).toBeVisible();
  const title = recent.locator('span').first();
  const rowActions = rail
    .getByRole('button', { name: 'Conversation actions', exact: true })
    .and(page.locator('[aria-description="Understanding derivatives"]'));
  await page.mouse.move(680, 100);
  const restingTitle = await title.boundingBox();
  await recent.hover();
  expect(await title.boundingBox()).toEqual(restingTitle);
  await rowActions.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Delete', exact: true })).toBeVisible();
  expect(await title.boundingBox()).toEqual(restingTitle);
  await expect(page.getByRole('menuitem', { name: 'Delete', exact: true })).toHaveCSS(
    'color',
    await cssVarColor(page, '--danger'),
  );
  await page.screenshot({
    path: testInfo.outputPath('desktop-dark-menu.png'),
    animations: 'disabled',
  });
  await page.keyboard.press('Escape');
  await expect(rowActions).toBeFocused();
  await page.setViewportSize({ width: 860, height: 640 });
  await rowActions.press('Enter');
  await expect(page.getByRole('menu')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('collapsed rail exposes the brand, hover expansion glyph, and empty-rail expansion', async ({
  page,
}) => {
  await fixture(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const rail = page.locator('[data-workspace-rail]:visible');
  await rail.getByRole('button', { name: 'Collapse sidebar' }).click();
  const expand = rail.getByRole('button', { name: 'Expand sidebar' });
  const brand = expand.locator('[data-brand-mark]');
  const action = expand.locator('svg');
  await expect(expand).toBeVisible();
  await expect(brand).toHaveCSS('opacity', '1');
  await expect(action).toHaveCSS('opacity', '0');
  await page.mouse.move(26, 500);
  await expect(brand).toHaveCSS('opacity', '0');
  await expect(action).toHaveCSS('opacity', '1');
  expect(await rail.evaluate((element) => getComputedStyle(element).cursor)).toBe('e-resize');
  await page.mouse.click(26, 500);
  await expect
    .poll(() => rail.evaluate((element) => element.hasAttribute('data-collapsed')))
    .toBe(false);
});

test('home defaults to the HeroUI dark canvas', async ({ page }) => {
  await fixture(page);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await expect(page.getByRole('textbox', { name: 'Ask anything' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('chat canvas and Chinese greeting adapt to phone and desktop', async ({ page }, testInfo) => {
  await fixture(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      'socrates-web-preferences',
      JSON.stringify({ state: { language: 'zh' }, version: 0 }),
    );
    localStorage.setItem('mantine-color-scheme-value', 'auto');
  });
  for (const width of [400, 1440]) {
    await page.setViewportSize({ width, height: 788 });
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
      await expect(page.getByRole('heading', { name: '今天想聊点什么？' })).toBeVisible();
      const thread = page.locator('[data-chat-viewport]').locator('..');
      await expect(thread).toHaveCSS('background-color', await cssVarColor(page, '--background'));
      await page.screenshot({
        path: testInfo.outputPath(`home-${width}-${colorScheme}.png`),
        animations: 'disabled',
      });
    }
  }
});

test('desktop tools align to the field and settings previews change the theme', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  const { errors } = await fixture(page);
  await page.goto('/');
  const field = page.locator('[data-composer-root]');
  const plus = page.getByRole('button', { name: 'Tools and attachments' });
  await plus.click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  const fieldBox = await field.boundingBox();
  /* Floating-ui positions the menu a frame after it becomes visible; poll
     the anchored edge rather than measuring that first unsettled frame. */
  await expect
    .poll(async () => Math.abs((await menu.boundingBox())!.x - fieldBox!.x))
    .toBeLessThanOrEqual(2);
  const menuBox = await menu.boundingBox();
  /* Desktop uses a narrow single-column panel anchored to the field's left edge. */
  expect(Math.abs(menuBox!.width - Math.min(fieldBox!.width, 276))).toBeLessThanOrEqual(2);
  expect(Math.abs(menuBox!.y - fieldBox!.y - fieldBox!.height - 6)).toBeLessThanOrEqual(2);
  /* The primary desktop panel contains eight short progressive rows. */
  expect(menuBox!.height).toBeGreaterThanOrEqual(8 * 40);
  expect(menuBox!.height).toBeLessThanOrEqual(370);
  await expect.poll(async () => await menu.getByRole('menuitem').count() + await menu.getByRole('menuitemradio').count()).toBe(8);
  const overlay = page.locator('[data-composer-popup][data-slot="dropdown-popover"]');
  await expect(overlay).toHaveCSS('background-image', /linear-gradient/);
  await expect(overlay).toHaveCSS('backdrop-filter', /blur/);
  await expect(overlay).not.toHaveCSS('box-shadow', 'none');
  expect(Math.round((await page.locator('nav').first().boundingBox())!.width)).toBe(
    await cssVarPixels(page, '--sc-rail-width'),
  );
  const upload = page.getByRole('menuitem', { name: /Add photos and files/ });
  const library = page.getByRole('menuitem', { name: /Add library files/ });
  await expect(upload).toBeVisible();
  await expect(library).toBeVisible();
  const uploadBox = await upload.boundingBox();
  const libraryBox = await library.boundingBox();
  expect(libraryBox!.y).toBeGreaterThan(uploadBox!.y + uploadBox!.height - 2);
  expect(Math.abs(uploadBox!.x - libraryBox!.x)).toBeLessThanOrEqual(1);
  expect(uploadBox!.height).toBeGreaterThanOrEqual(38);
  expect(uploadBox!.height).toBeLessThanOrEqual(44);
  expect(Math.abs(uploadBox!.height - libraryBox!.height)).toBeLessThanOrEqual(1);
  await expect(upload.getByText('Add photos and files')).toHaveCSS('font-size', '14px');
  const uploadPadding = await upload.evaluate((element) =>
    parseFloat(getComputedStyle(element).paddingLeft),
  );
  expect(uploadPadding).toBeGreaterThanOrEqual(6);
  expect(uploadPadding).toBeLessThanOrEqual(12);
  /* More tools preserves lower-frequency commands; the research hint remains
     on the actual label without widening the compact primary list. */
  const research = page.getByRole('menuitemradio', { name: /Deep research/ });
  await expect(research.locator('[title]')).toHaveAttribute('title', 'Get a detailed report');
  await research.focus();
  await expect(research).toBeFocused();
  await menu.getByRole('menuitem', { name: 'More tools' }).click();
  await expect(menu.getByRole('menuitem', { name: 'Prompt templates' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Connected apps' })).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Back' }).click();
  await expect(research).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('desktop-tools-home.png'),
    animations: 'disabled',
  });
  await page.keyboard.press('Escape');

  await page.goto(`/chat/${richId}`);
  const dockedField = page.locator('[data-composer-root]');
  await plus.click();
  const dockedMenu = page.getByRole('menu');
  await expect(dockedMenu).toBeVisible();
  const dockedFieldBox = await dockedField.boundingBox();
  await expect
    .poll(async () =>
      Math.abs((await dockedMenu.boundingBox())!.x - (await dockedField.boundingBox())!.x),
    )
    .toBeLessThanOrEqual(2);
  const dockedMenuBox = await dockedMenu.boundingBox();
  expect(
    Math.abs(dockedMenuBox!.width - Math.min(dockedFieldBox!.width, 276)),
  ).toBeLessThanOrEqual(2);
  expect(dockedMenuBox!.y + dockedMenuBox!.height).toBeLessThanOrEqual(dockedFieldBox!.y + 1);
  await page.screenshot({
    path: testInfo.outputPath('desktop-tools-conversation.png'),
    animations: 'disabled',
  });
  await page.keyboard.press('Escape');

  const modelTrigger = page.getByRole('button', { name: /^Model selection:/ });
  await modelTrigger.click();
  await expect(effortGroup(page)).toBeVisible();
  await expect(effortLevel(page, 'Auto')).toBeFocused();
  const sliderPanel = page.locator('[data-composer-popup][data-view="effort"]');
  const sliderBox = await sliderPanel.boundingBox();
  expect(sliderBox!.y + sliderBox!.height).toBeLessThanOrEqual(
    (await dockedField.boundingBox())!.y + 1,
  );
  await page.keyboard.press('ArrowRight');
  await expect(effortLevel(page, 'Fast')).toBeChecked();
  await page.getByRole('button', { name: 'Model selection: Beagle', exact: true }).click();
  const modelGroup = page.getByRole('group', { name: 'Model selection' });
  await expect(modelGroup).toBeVisible();
  const modelBox = await modelGroup.boundingBox();
  expect(modelBox!.y + modelBox!.height).toBeLessThanOrEqual(
    (await dockedField.boundingBox())!.y + 1,
  );
  await page.screenshot({
    path: testInfo.outputPath('desktop-docked-model.png'),
    animations: 'disabled',
  });
  await page.keyboard.press('Escape');
  await expect(modelTrigger).toBeFocused();

  await page.goto('/settings/general');
  const themeGroup = page.getByRole('radiogroup', { name: 'Color mode' });
  await expect(themeGroup).toBeVisible();
  const dark = themeGroup.getByRole('radio', { name: 'Dark', exact: true });
  const light = themeGroup.getByRole('radio', { name: 'Light', exact: true });
  await expect(dark).toBeVisible();
  await expect(light).toBeVisible();
  await dark.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(dark).toHaveAttribute('data-selected', 'true');
  await expect(dark.locator('[data-preview="dark"]')).toHaveCSS('outline-width', '2px');
  await light.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(light).toHaveAttribute('data-selected', 'true');
  await expect(light.locator('[data-preview="light"]')).toHaveCSS('outline-width', '2px');
  await page.screenshot({
    path: testInfo.outputPath('settings-general-preview.png'),
    animations: 'disabled',
  });
  await dark.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.goto('/settings/account');
  await expect(page.getByText('student@example.test', { exact: true })).toBeVisible();
  const deleteAccount = page.getByRole('button', { name: 'Delete account' });
  await expect(deleteAccount).toHaveCSS('height', '36px');
  await expect(deleteAccount).toHaveCSS('padding-inline-start', '14px');
  await expect(deleteAccount).toHaveCSS('border-radius', '999px');
  await expect(deleteAccount).toHaveCSS('color', await cssVarColor(page, '--danger-soft-foreground'));
  await page.screenshot({
    path: testInfo.outputPath('settings-account.png'),
    animations: 'disabled',
  });
  await deleteAccount.click();
  await expect(page.getByRole('dialog', { name: 'Delete account permanently?' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(deleteAccount).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => window.innerWidth),
  );
  expect(errors).toEqual([]);
});

test.describe('mobile sidebar account', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 568 }, colorScheme: 'dark' });

  test('long names keep the header reachable and settings opens on tap', async ({
    page,
  }, testInfo) => {
    await fixture(page);
    await page.route('**/api/v2/auth/me', (route) =>
      route.fulfill({
        json: {
          user: {
            id: 'fixture-user',
            email: 'student@example.test',
            displayName: 'Alexandra Chen · 学习工作空间',
            preferences: {},
          },
        },
      }),
    );
    await page.goto('/');
    await expect(page.getByRole('radiogroup', { name: 'Conversation mode' })).toHaveCount(0);
    expect(
      await page
        .locator('header[data-chat-header]:visible')
        .evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
    await page.getByRole('button', { name: 'Open navigation' }).tap();
    const drawer = page.getByRole('dialog', { name: 'Navigation' });
    await expect(drawer.getByRole('button', { name: 'More', exact: true })).toBeVisible();
    const account = drawer.getByRole('button', { name: 'Account and preferences' });
    await expect(account).toContainText('Alexandra Chen');
    expect(await drawer.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await account.tap();
    const settings = page.getByRole('menuitem', { name: 'Settings', exact: true });
    await expect(settings).toBeInViewport();
    await page.screenshot({
      path: testInfo.outputPath('account-menu.png'),
      animations: 'disabled',
    });
    await settings.tap();
    await expect(drawer).toBeHidden();
    await expect(page).toHaveURL(/\/settings(?:\/.*)?$/);
  });
});

test('sidebar keeps project previews aligned and expands older chats', async ({
  page,
}, testInfo) => {
  await fixture(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      'socrates-web-preferences',
      JSON.stringify({ state: { language: 'zh' }, version: 0 }),
    );
    localStorage.setItem('mantine-color-scheme-value', 'auto');
  });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 940 });
  await page.route('**/api/v2/projects*', (route) =>
    route.fulfill({
      json: {
        projects: [
          { id: 'notes', name: 'MindLink' },
          { id: 'work', name: 'Socrates' },
        ],
      },
    }),
  );
  const titles = [
    '修复正文引用渲染并优化 SVG 图标',
    '查看最新版本的前端，优化侧边栏细节',
    '重构前端以还原 ChatGPT 界面',
    '查看当前项目，分析工具调用',
    '查看该项目',
    '整理项目资料',
  ];
  await page.route('**/api/v2/sessions?*', (route) =>
    route.fulfill({
      json: {
        sessions: [
          ...titles.map((title, index) => ({
            id: index === 5 ? chatId : index ? 'work-' + index : richId,
            title,
            projectId: 'work',
          })),
          { id: 'other', title: '检查文档中的数学公式与引用格式' },
          { id: 'other-2', title: '了解月球轨道参数' },
          { id: 'other-3', title: '设计物理实验' },
        ],
      },
    }),
  );
  await page.goto('/chat/' + richId);
  const rail = page.locator('[data-workspace-rail]:visible');
  const folder = rail.getByRole('link', { name: 'Socrates', exact: true }).last();
  const active = rail.getByRole('link', { name: titles[0] });
  const toggle = rail.getByRole('button', { name: '展开显示' });
  await expect(active).toHaveAttribute('aria-current', 'page');
  await expect(rail.getByRole('link', { name: 'MindLink', exact: true })).toHaveAccessibleDescription(
    '暂无聊天',
  );
  await expect(rail.getByText('暂无聊天')).toHaveCount(0);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(rail.getByText(titles[5])).toHaveCount(0);
  const x = (row: Locator) =>
    row.locator('span[title]').evaluate((span) => span.getBoundingClientRect().left);
  expect(Math.abs((await x(folder)) - (await x(active)))).toBeLessThan(1);
  await rail.screenshot({ path: testInfo.outputPath('sidebar-dark.png'), animations: 'disabled' });
  await toggle.click();
  await expect(rail.getByText(titles[5])).toBeVisible();
  const older = rail.getByRole('link', { name: titles[5] });
  await older.click();
  await expect(older).toHaveAttribute('aria-current', 'page');
  await rail.getByRole('button', { name: '收起', exact: true }).press('Enter');
  await expect(older).toHaveAttribute('aria-current', 'page');
  await expect(rail.getByText(titles[4])).toHaveCount(0);
  await active.click();
  await expect(rail.getByText(titles[5])).toHaveCount(0);
  await page.mouse.move(500, 100);
  await page.emulateMedia({ colorScheme: 'light' });
  await rail.screenshot({ path: testInfo.outputPath('sidebar-light.png'), animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '打开导航' }).click();
  await expect(toggle).toBeVisible();
  expectTouchTarget(await toggle.boundingBox());
  expect(Math.abs((await x(folder)) - (await x(active)))).toBeLessThan(1);
  const profile = rail.getByRole('button', { name: '账户与偏好设置' });
  await expect(profile).toContainText('Student');
  const accountBox = (await profile.boundingBox())!;
  expectTouchTarget(accountBox);
  const newChat = rail.getByRole('link', { name: '新对话', exact: true });
  await expect(newChat).toBeInViewport();
  await rail.screenshot({ path: testInfo.outputPath('sidebar-phone.png'), animations: 'disabled' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await rail.screenshot({
    path: testInfo.outputPath('sidebar-phone-dark.png'),
    animations: 'disabled',
  });
  await toggle.click();
  await rail.getByText('设计物理实验').scrollIntoViewIfNeeded();
  expect((await profile.boundingBox())!.y).toBeCloseTo(accountBox.y, 0);
  await profile.click();
  await expect(page.getByRole('menuitem', { name: '设置', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(profile).toBeFocused();
  await expect(rail).toBeVisible();
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(profile).toBeInViewport();
  for (const option of await rail.getByRole('radio').all())
    expectTouchTarget(await option.boundingBox());
  await rail.screenshot({
    path: testInfo.outputPath('sidebar-narrow.png'),
    animations: 'disabled',
  });
  await rail.getByRole('button', { name: '收起侧边栏' }).click();
  await expect(rail).toBeHidden();
});

test('home keeps the composer plane quiet and the sidebar lists projects', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const { errors } = await fixture(page);
  await page.goto('/');
  const composer = page.getByRole('textbox', { name: 'Ask anything' });
  await expect(composer).toBeVisible();
  const shell = page.locator('[data-composer-root]');
  /* The desktop home composer is the settled two-row card on the shared
     reading measure, with model selection absent from the top bar. */
  await expect
    .poll(async () => Math.round((await shell.boundingBox())?.height ?? 0))
    .toBeGreaterThan(56);
  const shellBox = (await shell.boundingBox())!;
  await expect(page.getByRole('group', { name: 'Study starters' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Quiz me' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open connected apps' })).toHaveCount(0);
  expect(Math.round((await page.locator('[data-composer-root]').boundingBox())!.width)).toBe(Math.round(await cssVarPixels(page, '--sc-content-width')));
  const mainCenter = await page.locator('main').evaluate((element) => {
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    const padLeft = parseFloat(style.paddingLeft);
    const padRight = parseFloat(style.paddingRight);
    return rect.left + padLeft + (element.clientWidth - padLeft - padRight) / 2;
  });
  expect(Math.abs(shellBox.x + shellBox.width / 2 - mainCenter)).toBeLessThan(2);
  const header = page.locator('header[data-chat-header]:visible');
  expect(Math.round((await header.boundingBox())?.height ?? 0)).toBe(52);
  await expect(
    header.getByRole('button', { name: /Model selection|Reasoning effort/ }),
  ).toHaveCount(0);
  await expect(shell.getByRole('button', { name: /Reasoning effort:/ })).toBeVisible();
  const inputBox = await composer.boundingBox();
  const toolsBox = await page.getByRole('button', { name: 'Tools and attachments' }).boundingBox();
  /* Two rows at rest: the editor owns the top row and the control row sits
     underneath it. */
  expect(inputBox!.y + inputBox!.height).toBeLessThanOrEqual(toolsBox!.y + 1);
  /* The project shelf stays visible with zero projects, and Projects remains
     reachable from More as well. */
  const shelf = page.getByRole('navigation', { name: 'Projects' });
  await expect(shelf).toBeVisible();
  await expect(shelf.getByText('No projects', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Projects', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  /* Capability capsules stay out of the composer plane; modes remain reachable
     from the tools menu. */
  await expect(page.getByRole('group', { name: 'Quick actions' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Create image', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Tools and attachments' }).click();
  const menu = page.getByRole('menu', { name: 'Tools and attachments' });
  await menu.getByRole('menuitemradio', { name: /^Create image/ }).click();
  await expect(composer).toBeFocused();
  await expect(page.getByRole('button', { name: 'Clear image mode', exact: true })).toBeVisible();
  await expect
    .poll(async () => composer.evaluate((element) => getComputedStyle(element).textIndent))
    .not.toBe('0px');
  await page.screenshot({
    path: testInfo.outputPath('home-quiet-composer.png'),
    animations: 'disabled',
  });
  await page.getByRole('button', { name: 'Clear image mode', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Clear image mode', exact: true })).toHaveCount(0);
  await expect
    .poll(async () => composer.evaluate((element) => getComputedStyle(element).textIndent))
    .toBe('0px');
  await expect(page.getByRole('group', { name: 'Quick actions' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('composer focus uses the HeroUI focus border without changing its footprint', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fixture(page);
  await page.goto('/');
  const composer = page.locator('[data-composer-root]');
  const input = page.getByRole('textbox', { name: 'Ask anything' });
  const restingBounds = await composer.boundingBox();
  const surfaces = await page.evaluate(() => {
    const probe = document.createElement('span');
    document.body.append(probe);
    probe.style.boxShadow = 'var(--sc-composer-edge)';
    const edge = getComputedStyle(probe).boxShadow;
    probe.style.boxShadow = 'var(--sc-composer-edge-focus)';
    const edgeFocus = getComputedStyle(probe).boxShadow;
    probe.remove();
    return { edge, edgeFocus };
  });
  await expect(composer).toHaveCSS('box-shadow', surfaces.edge);
  await input.focus();
  await expect(input).toBeFocused();
  await expect(composer).toHaveCSS('box-shadow', surfaces.edgeFocus);
  expect(await composer.boundingBox()).toEqual(restingBounds);
});

test('desktop model entry sits in the message box and opens the slider below', async ({
  page,
}, testInfo) => {
  await page.addInitScript(() => localStorage.setItem('mantine-color-scheme-value', 'auto'));
  await page.setViewportSize({ width: 1440, height: 900 });
  const { errors } = await fixture(page);
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
    const header = page.locator('header[data-chat-header]:visible');
    const headerBox = await header.boundingBox();
    expect(Math.round(headerBox!.height)).toBe(52);
    await expect(
      header.getByRole('button', { name: /Model selection|Reasoning effort/ }),
    ).toHaveCount(0);
    const trigger = page.getByRole('button', { name: /Reasoning effort:/ });
    await expect(trigger).toHaveCount(1);
    const field = await page.locator('[data-composer-root]').boundingBox();
    const addBox = await page.getByRole('button', { name: 'Tools and attachments' }).boundingBox();
    expect((await trigger.boundingBox())!.x).toBeGreaterThanOrEqual(addBox!.x + addBox!.width - 1);
    await trigger.click();
    await expect(effortGroup(page)).toBeVisible();
    await expect(effortGroup(page).getByRole('radio', { checked: true })).toBeFocused();
    const panel = page.locator('[data-composer-popup][data-view="effort"]');
    await expect(panel).toHaveCSS('opacity', '1');
    await expect(panel).toBeInViewport();
    const triggerBox = await trigger.boundingBox();
    const panelBox = await panel.boundingBox();
    expect(panelBox!.y).toBeGreaterThanOrEqual(triggerBox!.y + triggerBox!.height);
    expect(panelBox!.x).toBeGreaterThanOrEqual(field!.x - 2);
    expect(panelBox!.x + panelBox!.width).toBeLessThanOrEqual(field!.x + field!.width + 2);
    expect(
      Math.abs(panelBox!.x - Math.max(field!.x, triggerBox!.x + triggerBox!.width - panelBox!.width)),
    ).toBeLessThanOrEqual(2);
    for (const label of ['Auto', 'Fast', 'Balanced', 'Deep']) {
      await effortLevel(page, label).click();
      await expect(effortLevel(page, label)).toBeChecked();
    }
    await page.keyboard.press('ArrowLeft');
    await expect(effortLevel(page, 'Balanced')).toBeChecked();
    await page.screenshot({
      path: testInfo.outputPath(`desktop-slider-${colorScheme}.png`),
      animations: 'disabled',
    });
    await page.getByRole('button', { name: 'Model selection: Beagle', exact: true }).click();
    await expect(page.getByRole('group', { name: 'Model selection' })).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath(`desktop-${colorScheme}.png`),
      animations: 'disabled',
    });
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  }
  expect(errors).toEqual([]);
});

test('narrow model drawer scrolls choices without moving Done', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await fixture(page);
  await page.route('**/api/v2/api-keys', (route) =>
    route.fulfill({
      json: {
        providers: Array.from({ length: 18 }, (_, i) => ({
          id: `model-${i}`,
          label: `Study model ${i}`,
          hasKey: true,
        })),
      },
    }),
  );
  await page.goto(`/chat/${richId}`);
  await expect(page.getByText(/Socrates can make mistakes|Socrates 可能会出错/)).toHaveCount(0);
  const input = page.getByRole('textbox', { name: 'Follow up' });
  await input.fill('A saved draft');
  const trigger = page.getByRole('button', { name: /Reasoning effort:/ });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Select model' });
  const done = dialog.getByRole('button', { name: 'Done' });
  const last = dialog.getByRole('button', { name: 'Study model 17', exact: true });
  await expect(last).toBeAttached();
  await expect(done).toBeInViewport();
  const list = dialog.getByRole('group', { name: 'Model selection' });
  expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  expect((await dialog.boundingBox())!.height).toBeLessThanOrEqual(410);
  await last.scrollIntoViewIfNeeded();
  const top = (await done.boundingBox())!.y;
  await last.click();
  await expect(last).toHaveAttribute('aria-pressed', 'true');
  await list.evaluate((el) => { el.scrollTop = 0; });
  expect((await done.boundingBox())!.y).toBeCloseTo(top, 0);
  await done.click();
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(trigger).toContainText('Study model 17');
  await expect(input).toHaveValue('A saved draft');
});

test('mobile reasoning and model picker uses the configured models', async ({ page }, testInfo) => {
  await page.addInitScript(() => localStorage.setItem('mantine-color-scheme-value', 'auto'));
  await page.setViewportSize({ width: 390, height: 769 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const { errors } = await fixture(page);
  await page.route('**/api/v2/api-keys', (route) =>
    route.fulfill({
      json: {
        providers: [{ id: 'test-provider', label: 'Study model', model: 'study-v1', hasKey: true }],
      },
    }),
  );
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await expect(page.getByRole('textbox', { name: 'Ask anything' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.screenshot({ path: testInfo.outputPath('mobile-light.png'), animations: 'disabled' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  const input = page.getByRole('textbox', { name: 'Ask anything' });
  const trigger = page.getByRole('button', { name: /Reasoning effort: Auto/ });
  await expect(trigger).toBeVisible();
  await expect(trigger.locator('svg:visible, img:visible')).toHaveCount(1);
  expectTouchTarget(await trigger.boundingBox());
  await input.focus();
  await input.fill('Choose a model');
  await expect(trigger).toBeVisible();
  // The idle model glyph stays mounted for the morph, hidden when the label is shown.
  await expect(trigger.locator('svg:visible, img:visible')).toHaveCount(0);
  await expect(trigger.getByText('Beagle', {exact: true})).toBeVisible();
  await trigger.click();
  const sheet = page.getByRole('dialog', { name: 'Select model' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Beagle', pressed: true })).toBeVisible();
  const study = sheet.getByRole('button', { name: /Study model/ });
  await expect(study).toBeVisible();
  expectTouchTarget(await study.boundingBox());
  expect((await study.boundingBox())!.width).toBeGreaterThanOrEqual(350);
  expect((await sheet.boundingBox())!.height).toBeLessThan(385);
  await study.click({ position: { x: 8, y: 22 } });
  await expect(study).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: testInfo.outputPath('mobile-models.png'), animations: 'disabled' });
  await sheet.getByRole('button', { name: /Reasoning effort/ }).click();
  await expect(effortGroup(page)).toBeVisible();
  await expect(effortLevel(page, 'Auto')).toBeFocused();
  await expect(effortLevel(page, 'Auto')).toBeChecked();
  await page.keyboard.press('ArrowRight');
  await expect(effortLevel(page, 'Fast')).toBeChecked();
  await page.keyboard.press('ArrowRight');
  await expect(effortLevel(page, 'Balanced')).toBeChecked();
  await expect(page.getByRole('switch', { name: 'Fast response' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Model selection: Study model', exact: true }).click();
  await expect(study).toHaveAttribute('aria-pressed', 'true');
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toBeHidden();
  const mediumTrigger = page.getByRole('button', { name: /Reasoning effort: Balanced/ });
  await expect(mediumTrigger).toBeFocused();
  await expect(mediumTrigger.getByText('Study model', { exact: true })).toBeVisible();
  await expect(input).toHaveValue('Choose a model');
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await mediumTrigger.click();
  await expect(study).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(mediumTrigger).toBeFocused();
  await expect(sheet).toBeHidden();
  await page.route('**/api/v2/chat/stream', async (route) => {
    const body = route.request().postDataJSON();
    expect(body.providerId).toBe('test-provider');
    expect(body.reasoning_effort).toBe('medium');
    return route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: 'data: [DONE]\n\n',
    });
  });
  await page.getByRole('textbox', { name: 'Ask anything' }).fill('Test the selected model');
  const turn = page.waitForRequest('**/api/v2/chat/stream');
  await page.getByRole('button', { name: 'Send message' }).click();
  expect((await turn).postDataJSON().providerId).toBe('test-provider');
  expect(errors).toEqual([]);
});

for (const width of [390, 1440]) {
  test(`model lookup recovers an unsent draft at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const { errors, wasSent } = await fixture(page);
    let configReads = 0;
    let providerReads = 0;
    let available = false;
    await page.route('**/api/v2/config', (route) => {
      configReads++;
      return route.fulfill({ json: { hasBeagleKey: false } });
    });
    await page.route('**/api/v2/api-keys', (route) => {
      providerReads++;
      return available
        ? route.fulfill({
            json: {
              providers: [
                { id: 'test-provider', label: 'Study model', model: 'study-v1', hasKey: true },
              ],
            },
          })
        : route.fulfill({ status: 429, json: { error: 'Please try again shortly' } });
    });

    await page.goto('/');
    const composer = page.getByRole('textbox', { name: 'Ask anything' });
    await composer.fill('Keep this unsent draft');
    await expect(page.getByText('Couldn’t load models.', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Configure a model to send messages' }),
    ).toHaveCount(0);
    const send = page.getByRole('button', { name: 'Send message' });
    await expect(send).toBeDisabled();
    const before = { configReads, providerReads };
    available = true;
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await expect(send).toBeEnabled();
    await expect(composer).toHaveValue('Keep this unsent draft');
    await expect(page.getByText('Couldn’t load models.', { exact: true })).toHaveCount(0);
    expect(providerReads).toBe(before.providerReads + 1);
    expect(configReads).toBe(before.configReads);
    expect(wasSent()).toBe(false);
    expect(errors).toEqual([]);
  });
}

test('mobile dark mode keeps composer in view and opens the attachment and navigation menus', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const { errors } = await fixture(page);
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('textbox', { name: 'Ask anything' })).toBeInViewport();
  // The composer is localized neutral frosted glass. The unsupported and
  // reduced-transparency/forced-colors fallback remains a solid readable plane.
  const editorSurface = page.locator('[data-composer-root]');
  await expect(editorSurface).toHaveCSS('background-image', /linear-gradient/);
  await expect(editorSurface).toHaveCSS('backdrop-filter', /blur\(22px\)/);
  await expect(editorSurface).toHaveAttribute('data-composer-compact', 'true');
  await expect.poll(async () => (await editorSurface.boundingBox())!.height).toBe(56);
  const composer = await editorSurface.boundingBox();
  expect(composer?.y).toBeGreaterThan(620);
  expect(composer?.height).toBeGreaterThan(0);
  const tools = page.getByRole('button', { name: 'Tools and attachments' });
  const voice = page.getByRole('button', { name: 'Dictate', exact: true });
  /* Mobile keeps only the dictation microphone: the dictate-and-send shortcut
     was removed and the voice-conversation entry is desktop-only. */
  const voiceShortcut = page.getByRole('button', { name: 'Dictate and send', exact: true });
  await expect(voice).toBeVisible();
  await expect(voiceShortcut).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Voice input' })).toHaveCount(0);
  /* Send appears only once a draft exists; until then the microphone owns
     the composer's trailing action slot. */
  await expect(page.getByRole('button', { name: 'Start dictation' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Record voice message' })).toHaveCount(0);
  const send = page.getByRole('button', { name: 'Send message' });
  await expect(send).toHaveCount(0);
  for (const control of [tools, voice]) {
    expectTouchTarget(await control.boundingBox());
  }
  await page.screenshot({ path: testInfo.outputPath('mobile-home.png'), animations: 'disabled' });
  /* The phone writer expands from the single idle row while focus remains. */
  const input = page.getByRole('textbox', { name: 'Ask anything' });
  await input.click();
  await expect(input).toBeFocused();
  await expect(voice).toBeVisible();
  await input.fill('Hello');
  await expect(send).toBeEnabled();
  await expect(voice).toBeHidden();
  await input.clear();
  await expect(send).toHaveCount(0);
  await expect(voice).toBeVisible();
  await expect(input).toBeFocused();
  await expect.poll(async () => (await editorSurface.boundingBox())!.height).toBe(96);
  await expect(page.getByRole('button', { name: /Reasoning effort: Auto/ })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 520 });
  await page.screenshot({
    path: testInfo.outputPath('mobile-home-editing.png'),
    animations: 'disabled',
  });
  await input.blur();
  await expect
    .poll(async () => (await page.locator('[data-composer-root]').boundingBox())?.height ?? 0)
    .toBe(composer!.height);
  await page.setViewportSize({ width: 390, height: 844 });
  await tools.click();
  const menu = page.getByRole('menu', { name: 'Tools and attachments' });
  await expect(tools).toHaveAttribute('aria-expanded', 'true');
  /* Hints are title tooltips on the compact card, not visible row text. */
  await expect(menu.getByRole('menuitemradio', { name: /Deep research/ })).toBeVisible();
  /* Opening Tools from idle must not grow the composer behind the menu. */
  await expect
    .poll(async () => (await page.locator('[data-composer-root]').boundingBox())?.height ?? 0)
    .toBe(composer!.height);
  await expect(menu).toHaveCSS('backdrop-filter', 'none');
  const overlay = page.locator('[data-composer-popup][data-slot="dropdown-popover"]');
  await expect(overlay).toHaveCSS('background-image', /linear-gradient/);
  await expect(overlay).toHaveCSS('backdrop-filter', /blur/);
  await expect(overlay).not.toHaveCSS('box-shadow', 'none');
  await expect(menu.getByRole('menuitem').first()).toHaveText('Photos');
  await expect(menu.getByRole('menuitem').nth(1)).toHaveText('Files');
  await expect(menu.getByRole('menuitem', { name: 'Camera' })).toHaveCount(0);
  await expect.poll(async () => await menu.getByRole('menuitem').count() + await menu.getByRole('menuitemradio').count()).toBe(6);
  const firstRow = menu.getByRole('menuitem').first();
  /* Rows have bare glyphs and 44px touch targets even in the short menu.
     The anchored popover animates in; measure after it settles. */
  await expect
    .poll(async () => (await firstRow.boundingBox())?.height ?? 0)
    .toBeGreaterThanOrEqual(44);
  expectTouchTarget(await firstRow.boundingBox());
  await expect(firstRow.getByText('Photos', { exact: true })).toHaveCSS('font-size', '14px');
  const iconWell = firstRow.locator('span[aria-hidden="true"]').first();
  await expect(iconWell).toHaveCSS('width', '20px');
  await expect(iconWell).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect
    .poll(async () => {
      const bounds = await menu.boundingBox();
      if (!bounds) return false;
      const tray = await page.locator('[data-composer-root]').boundingBox();
      if (!tray) return false;
      return Math.abs(bounds.x - tray.x) < 2 && Math.abs(bounds.width - Math.min(tray.width, 296)) < 2 && Math.abs(tray.y - (bounds.y + bounds.height) - 6) < 2;
    })
    .toBe(true);
  await expect(menu.getByRole('menuitemcheckbox', { name: /Incognito chat/ })).toHaveCount(0);
  await expect(menu.getByRole('menuitem', { name: 'Prompt templates' })).toHaveCount(0);
  await expect(menu.getByRole('menuitem', { name: 'More tools' })).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath('mobile-tools.png'), animations: 'disabled' });
  await expect(menu.getByRole('menuitemcheckbox', { name: 'Web search' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(tools).toBeFocused();
  await tools.click();
  await menu.getByRole('menuitem', { name: 'More tools', exact: true }).click();
  await expect(menu.getByRole('menuitem', { name: 'Camera' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: /Canvas/ })).toBeAttached();
  await menu.getByRole('menuitem', { name: 'Canvas' }).click();
  await expect(page.getByRole('dialog', { name: 'Canvas' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Canvas' })).toBeHidden();
  await tools.click();
  await menu.getByRole('menuitem', { name: 'More tools', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Add from library' }).click();
  const libraryDialog = page.getByRole('dialog', { name: 'Add from library' });
  await expect(libraryDialog).toBeVisible();
  await expect(libraryDialog.getByText('No saved files')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(libraryDialog).toBeHidden();
  await page.setViewportSize({ width: 390, height: 460 });
  await tools.click();
  await expect(menu).toBeInViewport();
  await menu.getByRole('menuitem', { name: 'More tools' }).click();
  await expect(menu.getByRole('menuitem', { name: 'Files', exact: true })).toHaveCount(0);
  await expect.poll(async () => await menu.getByRole('menuitem').count() + await menu.getByRole('menuitemradio').count()).toBe(10);
  await menu.getByRole('menuitem', { name: 'Practice exam' }).scrollIntoViewIfNeeded();
  await expect(menu.getByRole('menuitem', { name: 'Practice exam' })).toBeInViewport();
  await menu.getByRole('menuitem', { name: 'Connected apps' }).scrollIntoViewIfNeeded();
  await expect(menu.getByRole('menuitem', { name: 'Connected apps' })).toBeInViewport();
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(page.getByRole('button', { name: 'Filter recent conversations' })).toHaveCount(0);
  const navigation = page.getByRole('dialog', { name: 'Navigation' });
  await expect(
    navigation.getByRole('button', { name: 'Conversation list options' }),
  ).toBeVisible();
  await navigation
    .getByRole('link', { name: 'More', exact: true })
    .click();
  await expect(page).toHaveURL('/more');
  await page.getByRole('link', { name: 'Scheduled tasks', exact: true }).click();
  await expect(page).toHaveURL('/scheduled');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const overflows = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflows).toBe(false);
  /* Let the route cross-fade settle before changing the viewport; a resize
     during an active View Transition aborts it with a browser error. */
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.getAnimations().filter((animation) => {
            const pseudo = (animation.effect as KeyframeEffect | null)?.pseudoElement;
            return typeof pseudo === 'string' && pseudo.includes('view-transition');
          }).length,
      ),
    )
    .toBe(0);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  await expect(page.getByRole('textbox', { name: 'Ask anything' })).toBeVisible();
  await expect.poll(async () => (await editorSurface.boundingBox())!.height).toBe(56);
  const narrowComposer = await editorSurface.boundingBox();
  /* The phone composer's 16px gutters hold at every narrow width. */
  expect(narrowComposer?.x).toBe(16);
  expect(narrowComposer?.height).toBe(composer!.height);
  await page.getByRole('textbox', { name: 'Ask anything' }).focus();
  for (const name of ['Tools and attachments', 'Dictate']) {
    expectTouchTarget(await page.getByRole('button', { name, exact: true }).boundingBox());
  }
  const narrowOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(narrowOverflow).toBe(false);
  expect(errors).toEqual([]);
});

test('mobile light mode separates the composer from the canvas', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => localStorage.setItem('mantine-color-scheme-value', 'light'));
  const { errors } = await fixture(page);
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('body')).toHaveCSS(
    'background-color',
    await cssVarColor(page, '--background'),
  );
  const composer = page.locator('[data-composer-root]');
  const expectedSurface = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.backgroundColor = 'var(--sc-composer-glass-bg)';
    probe.style.boxShadow = 'var(--sc-composer-edge)';
    document.body.append(probe);
    const style = getComputedStyle(probe);
    const value = { backgroundColor: style.backgroundColor, boxShadow: style.boxShadow };
    probe.remove();
    return value;
  });
  await expect(composer).toHaveCSS('background-color', expectedSurface.backgroundColor);
  expect(expectedSurface.boxShadow).toContain('0px 0px 0px 1px');
  expect(expectedSurface.boxShadow).not.toBe('none');
  await expect(composer).toHaveCSS('box-shadow', expectedSurface.boxShadow);
  expect(errors).toEqual([]);
});

test('cookie consent remains bottom-anchored on mobile without moving the composer', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('mantine-color-scheme-value', 'light'));
  const { errors } = await fixture(page);
  await page.addInitScript(() => localStorage.removeItem('socrates-cookie-consent'));
  await page.goto('/');
  const composer = page.locator('[data-composer-root]');
  await expect(page.getByRole('textbox', { name: 'Ask anything' })).toBeVisible();
  const consent = page.getByRole('region', { name: 'We respect your privacy' });
  await expect(consent).toBeVisible();
  const composerBox = await composer.boundingBox();
  const consentBox = await consent.boundingBox();
  expect(composerBox).toBeTruthy();
  expect(consentBox).toBeTruthy();
  expect(844 - (consentBox!.y + consentBox!.height)).toBeLessThanOrEqual(24);
  expect(consentBox!.x).toBe(12);
  expect(consentBox!.x + consentBox!.width).toBe(378);
  await page.getByRole('button', { name: 'Essential cookies only' }).click();
  await expect(consent).toBeHidden();
  const settledBox = await composer.boundingBox();
  expect(settledBox!.x).toBeCloseTo(composerBox!.x, 1);
  expect(settledBox!.y).toBeCloseTo(composerBox!.y, 1);
  expect(settledBox!.width).toBeCloseTo(composerBox!.width, 1);
  expect(settledBox!.height).toBeCloseTo(composerBox!.height, 1);
  expect(errors).toEqual([]);
});

test('mobile navigation reaches the project and library directories', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const { errors } = await fixture(page);
  await page.route('**/api/v2/projects*', (route) => route.fulfill({ json: { projects: [] } }));
  await page.route('**/api/v2/files*', (route) =>
    route.fulfill({
      json: {
        files: [
          {
            id: 'file-1',
            name: 'Calculus notes.pdf',
            mimeType: 'application/pdf',
            size: 184320,
            kind: 'document',
            uploadedAt: '2026-12-01T00:00:00.000Z',
          },
        ],
      },
    }),
  );
  const openDrawer = async () => {
    await page.getByRole('button', { name: 'Open navigation' }).click();
    const drawer = page.getByRole('dialog', { name: 'Navigation' });
    await expect(drawer).toBeVisible();
    return drawer;
  };
  await page.goto('/');
  const firstDrawer = await openDrawer();
  await expect(
    firstDrawer.getByRole('button', { name: 'Conversation actions', exact: true }).first(),
  ).toHaveCSS('opacity', '1');
  const heldConversation = firstDrawer.getByRole('link', { name: 'Long conversation', exact: true });
  await heldConversation.evaluate((link) => {
    const row = link.parentElement;
    if (!row) return;
    const bounds = row.getBoundingClientRect();
    const touch = new Touch({
      identifier: 1,
      target: row,
      clientX: bounds.left + 40,
      clientY: bounds.top + bounds.height / 2,
    });
    row.dispatchEvent(
      new TouchEvent('touchstart', {
        touches: [touch],
        targetTouches: [touch],
        changedTouches: [touch],
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(page.getByRole('menu')).toBeVisible();
  await expect(firstDrawer.locator('button[aria-description="Long conversation"]')).toHaveCSS(
    'opacity',
    '1',
  );
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await firstDrawer.getByRole('link', { name: 'More', exact: true }).click();
  await expect(page).toHaveURL('/more');
  await expect(firstDrawer).toBeHidden();
  await page.goto('/projects');
  await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible();
  await expect(
    page.getByText('Create a project to keep related chats, files, and instructions together'),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('mobile-projects-empty.png'),
    animations: 'disabled',
  });
  await page.getByRole('button', { name: 'New project' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create project' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  const secondDrawer = await openDrawer();
  await secondDrawer.getByRole('link', { name: 'Library', exact: true }).click();
  await expect(page).toHaveURL('/library');
  await expect(secondDrawer).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible();
  const row = page.getByRole('row', { name: /Calculus notes\.pdf/ });
  await expect(row).toBeVisible();
  /* The phone card row only keeps the name and menu cells on screen. */
  await expect(row.locator('td').first()).toBeVisible();
  await expect(row.locator('td').nth(1)).toBeHidden();
  await expect(row.locator('td').nth(2)).toBeHidden();
  await expect(row.locator('td').last()).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('mobile-library.png'),
    animations: 'disabled',
  });
  const homeDrawer = await openDrawer();
  await homeDrawer.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page).toHaveURL('/');
  await expect(homeDrawer).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Ask anything' })).toBeVisible();
  /* The palette returns focus to the drawer search button. */
  const palette = page.getByRole('dialog', { name: 'Search' });
  await page.getByRole('button', { name: 'Open navigation' }).click();
  const drawerContent = page.getByRole('dialog', { name: 'Navigation' });
  const drawerSearch = drawerContent.getByRole('button', { name: 'Search chats' });
  await expect(drawerSearch).toBeVisible();
  await drawerSearch.click();
  await expect(palette.getByRole('combobox', { name: 'Search' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();
  await expect(drawerContent).toBeVisible();
  await expect(drawerSearch).toBeFocused();
  await expect(page.getByRole('button', { name: 'Open navigation' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await drawerContent.getByRole('link', { name: 'More', exact: true }).click();
  await expect(page).toHaveURL('/more');
  await expect(page.getByRole('dialog', { name: 'Navigation' })).toBeHidden();
  await page.goto('/library');
  await expect(page).toHaveURL('/library');
  expect(errors).toEqual([]);
});

test('the phone plugin directory searches, filters and opens connection details', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const { errors } = await fixture(page);
  let driveConnected = false;
  await page.route('**/api/v2/project-connectors', (route) =>
    route.fulfill({
      json: {
        configured: true,
        connectors: [
          {
            id: 'gmail',
            name: 'Gmail',
            description: 'Read and manage mail',
            connection: { status: 'connected' },
          },
          {
            id: 'googledrive',
            name: 'Google Drive',
            description: 'Find documents and spreadsheets',
            authType: 'no_auth',
            connection: driveConnected ? { status: 'connected' } : null,
          },
          {
            id: 'linear',
            name: 'Linear',
            description: 'Find issues and projects',
            available: false,
          },
        ],
      },
    }),
  );
  await page.route('**/api/v2/project-connectors/googledrive/connect', (route) => {
    driveConnected = true;
    return route.fulfill({ json: { status: 'connected' } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page
    .getByRole('dialog', { name: 'Navigation' })
    .getByRole('link', { name: 'Plugins', exact: true })
    .click();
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
  await page.screenshot({
    path: testInfo.outputPath('mobile-plugins.png'),
    animations: 'disabled',
  });
  const search = page.getByRole('searchbox', { name: 'Search plugins' });
  await search.fill('spreadsheets');
  await expect(page.getByRole('listitem')).toHaveCount(1);
  await page.getByRole('button', { name: 'Connect Google Drive' }).click();
  await expect(page.getByRole('button', { name: 'Manage Google Drive' })).toBeVisible();
  await search.clear();
  const pluginTabs = page.getByRole('radiogroup', { name: 'Plugin directory' });
  const connectionsTab = pluginTabs.getByRole('radio', { name: 'My connections' });
  await connectionsTab.click();
  await expect(page.getByRole('listitem')).toHaveCount(2);
  const manage = page.getByRole('button', { name: 'Manage Gmail' });
  await manage.click();
  await expect(page.getByRole('dialog', { name: 'Gmail' })).toBeVisible();
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await page.keyboard.press('Escape');
  await expect(manage).toBeFocused();
  await expect(manage).toHaveCSS('outline-style', 'solid');
  await expect(manage).toHaveCSS('outline-width', '2px');
  await expect(manage).toHaveCSS('transition-duration', /^0s(?:, 0s)*$/);
  /* The HeroUI toggle group marks the active segment with aria-checked and
     data-selected; the pressed segment stays styled under forced colors. */
  await expect(connectionsTab).toHaveAttribute('aria-checked', 'true');
  await expect(connectionsTab).toHaveAttribute('data-selected', 'true');
  await page.screenshot({
    path: testInfo.outputPath('mobile-plugins-forced-colors.png'),
    animations: 'disabled',
  });
  expect(errors).toEqual([]);
});

test('phone plugin confirmations stack above the detail sheet', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { errors } = await fixture(page);
  await page.route('**/api/v2/project-connectors', (route) =>
    route.fulfill({
      json: {
        configured: true,
        connectors: [
          {
            id: 'gmail',
            name: 'Gmail',
            description: 'Search and read mail',
            chatActions: [{ name: 'gmail.search_threads', description: 'Search threads' }],
            connection: { status: 'connected' },
          },
        ],
      },
    }),
  );
  await page.goto('/plugins');
  await page.getByRole('button', { name: 'Manage Gmail' }).click();
  const detail = page.getByRole('dialog', { name: 'Gmail' });
  await expect(detail).toBeVisible();
  await detail.getByRole('button', { name: 'Disconnect', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Disconnect this app?' });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Cancel' }).click({ timeout: 3000 });
  await expect(confirm).toBeHidden();
  await expect(detail).toBeVisible();
  await detail.getByRole('button', { name: 'Disconnect', exact: true }).click();
  await expect(confirm).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(confirm).toBeHidden();
  await expect(detail).toBeVisible();
  expect(errors).toEqual([]);
});

test('user messages edit in place across the reading column', async ({ page }, testInfo) => {
  const chat = await fixture(page);
  await seedMediumEffort(page);
  await page.setViewportSize({ width: 857, height: 560 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(`/chat/${richId}`);
  const user = page.locator('[data-author="user"]').first();
  await user.hover();
  const viewport = page.locator('[data-chat-viewport]');
  const trigger = user.getByRole('button', { name: 'Edit message', exact: true });
  const position = () => viewport.evaluate((node) => node.scrollTop);
  await expect
    .poll(() => viewport.evaluate((node) => node.scrollHeight - node.clientHeight))
    .toBeGreaterThan(20);
  await viewport.evaluate((node) => {
    node.scrollTop = 12;
  });
  const before = await position();
  expect(before).toBeGreaterThan(0);
  await page.screenshot({ path: testInfo.outputPath('bubble.png'), animations: 'disabled' });
  await user.getByRole('button', { name: 'Edit message', exact: true }).click();
  const edit = page.getByRole('textbox', { name: 'Edit message' });
  await expect(edit).toHaveValue('What is a derivative?');
  await expect(edit).toBeFocused();
  const form = page.locator('form').filter({ has: edit });
  await expect(form.getByRole('button', { name: 'Send', exact: true })).toBeVisible();
  const answer = page.locator('[data-author="assistant"]').first();
  await expect(answer).toBeVisible();
  expect(
    Math.abs((await form.boundingBox())!.width - (await answer.boundingBox())!.width),
  ).toBeLessThan(3);
  await edit.fill('Explain derivatives geometrically.\nUse a tangent line.');
  await expect.poll(async () => (await form.boundingBox())!.y).toBeGreaterThanOrEqual(52);
  await page.screenshot({ path: testInfo.outputPath('edit.png'), animations: 'disabled' });
  await form.getByRole('button', { name: 'Cancel' }).click();
  await expect(user).toContainText('What is a derivative?');
  await expect(edit).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect.poll(position).toBe(before);
  await page.screenshot({ path: testInfo.outputPath('cancel.png'), animations: 'disabled' });
  await trigger.click();
  await edit.fill('One\nTwo\nThree\nFour\nFive');
  await edit.press('Escape');
  await expect(trigger).toBeFocused();
  await expect.poll(position).toBe(before);
  await expect(user).toContainText('What is a derivative?');
  expect(chat.wasSent()).toBe(false);
  await user.hover();
  await user.getByRole('button', { name: 'Edit message', exact: true }).click();
  await edit.fill('Explain the tangent line.');
  const fork = page.waitForRequest(
    (req) => req.method() === 'POST' && new URL(req.url()).pathname === '/api/v2/sessions',
  );
  await form.getByRole('button', { name: 'Send', exact: true }).click();
  expect((await fork).postDataJSON().branchedFrom.sessionId).toBe(richId);
  await expect
    .poll(() => chat.request()?.messages.at(-1)?.content)
    .toBe('Explain the tangent line.');
});

test('pulling the latest message to the composer edits without unsending or replacing a draft', async ({ page }, testInfo) => {
  const chat = await fixture(page);
  await seedMediumEffort(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Pull to edit',
        messages: [
          { id: 'earlier-u', role: 'user', rawText: 'Earlier question' },
          { id: 'earlier-a', role: 'assistant', rawText: 'Earlier response.' },
          { id: 'latest-u', role: 'user', rawText: 'What is a derivative?' },
          { id: 'latest-a', role: 'assistant', rawText: 'A rate of change.' },
        ],
      },
    }),
  );
  await page.goto(`/chat/${richId}`);
  const handle = page.locator('[data-pull-edit-handle]');
  const draft = page.locator('[data-composer-root] textarea');
  await expect(handle).toHaveCount(1);
  await expect(page.locator('[data-message-id="latest-u"] [data-pull-edit-handle]')).toBeVisible();
  await draft.fill('Keep this unsent draft');
  const composer = page.locator('[data-composer-root]');
  const edit = page.getByRole('textbox', { name: 'Edit message' });

  const begin = async () => {
    await handle.scrollIntoViewIfNeeded();
    const origin = (await handle.boundingBox())!;
    const target = (await composer.boundingBox())!;
    await page.mouse.move(origin.x + origin.width / 2, origin.y + origin.height / 2);
    await page.mouse.down();
    return { x: origin.x + origin.width / 2, y: origin.y + origin.height / 2, target };
  };

  // Moving a little is cancellable, not a concealed edit-button click.
  const first = await begin();
  await page.mouse.move(first.x, first.y + 30, { steps: 3 });
  await expect(page.locator('[data-pull-edit-preview]')).toBeVisible();
  await expect(page.locator('[data-pull-edit-ready]')).toHaveCount(0);
  await page.mouse.up();
  await expect(page.locator('[data-pull-edit-preview]')).toHaveCount(0);
  await expect(edit).toHaveCount(0);
  await expect(draft).toHaveValue('Keep this unsent draft');

  // The live drop zone is the actual composer, not a fixed y coordinate.
  const second = await begin();
  const target = second.target;
  const x = target.x + target.width / 2;
  const y = target.y + Math.min(target.height / 2, 20);
  expect(y - second.y).toBeGreaterThanOrEqual(64);
  await page.mouse.move(x, y, { steps: 12 });
  await expect(page.locator('[data-pull-edit-preview] [data-pull-edit-ready]')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('pull-docked.png'), animations: 'disabled' });
  await page.mouse.up();
  await expect(edit).toHaveValue('What is a derivative?');
  await expect(edit).toBeFocused();
  await expect(page.locator('[data-message-id="latest-a"]')).toContainText('A rate of change.');
  await expect(draft).toHaveValue('Keep this unsent draft');
  await page.locator('form').filter({ has: edit }).getByRole('button', { name: 'Cancel' }).click();
  await expect(edit).toHaveCount(0);
  await expect(page.locator('[data-message-id="latest-u"]')).toContainText('What is a derivative?');
  await expect(draft).toHaveValue('Keep this unsent draft');
  expect(chat.wasSent()).toBe(false);

  // Keyboard and a normal tap/click still use the same accessible edit action.
  await handle.focus();
  await page.keyboard.press('Enter');
  await expect(edit).toHaveValue('What is a derivative?');
  await edit.press('Escape');
  await expect(handle).toBeFocused();
  await handle.click();
  await expect(edit).toHaveValue('What is a derivative?');
  await edit.press('Escape');
  await expect(edit).toHaveCount(0);

  // CDP touch events exercise the real pointer path on a narrow Chromium
  // viewport, rather than calling the React handlers directly.
  if (testInfo.project.use.browserName !== 'chromium' && testInfo.project.use.browserName) return;
  const cdp = await page.context().newCDPSession(page);
  const source = (await handle.boundingBox())!;
  const dock = (await composer.boundingBox())!;
  const from = { x: source.x + source.width / 2, y: source.y + source.height / 2 };
  const to = { x: dock.x + dock.width / 2, y: dock.y + 16 };
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }],
  });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [to] });
  await expect(page.locator('[data-pull-edit-preview] [data-pull-edit-ready]')).toBeVisible();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(edit).toHaveValue('What is a derivative?');
  await expect(draft).toHaveValue('Keep this unsent draft');
  expect(chat.wasSent()).toBe(false);
  await cdp.detach();
});

test('document and Mermaid figures keep utilities off the reading surface', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  const { errors } = await fixture(page);
  await page.addInitScript(() => {
    try {
      if (!localStorage.getItem('mantine-color-scheme-value'))
        localStorage.setItem('mantine-color-scheme-value', 'light');
    } catch {
      /* Sandboxed figure frames have no storage access. */
    }
    const pending: MessageEvent[] = [];
    const holdReady = (event: MessageEvent) => {
      if (event.data?.type !== 'viz-ready') return;
      event.stopImmediatePropagation();
      pending.push(event);
    };
    window.addEventListener('message', holdReady);
    window.addEventListener(
      'fixture-reveal-figure',
      () => {
        window.removeEventListener('message', holdReady);
        /* The replay must carry the original origin: the card now rejects
         messages whose opaque-sandbox origin is not exactly 'null', and a
         bare synthetic MessageEvent defaults to ''. */
        for (const { data, source, origin } of pending)
          window.dispatchEvent(new MessageEvent('message', { data, source, origin }));
      },
      { once: true },
    );
  });
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Figures',
        messages: [
          { id: 'figures-user', role: 'user', rawText: 'Show two figures.' },
          {
            id: 'figures-reply',
            role: 'assistant',
            rawText: [
              '```html',
              '<svg viewBox="0 0 80 80"><circle cx="40" cy="40" r="20"/></svg>',
              '```',
              '',
              '```svg',
              '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><circle cx="80" cy="45" r="30" fill="#3a83f7"/></svg>',
              '```',
              '',
              '```mermaid',
              'flowchart LR',
              '  A[Input] --> B[Output]',
              '```',
            ].join('\n'),
          },
        ],
      },
    }),
  );
  await page.goto(`/chat/${richId}`);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const illustration = page.getByRole('region', { name: 'Diagram', exact: true });
  await expect(illustration.frameLocator('iframe').locator('circle')).toBeAttached({
    timeout: 20000,
  });
  await expect(illustration.locator('iframe')).toHaveAttribute('sandbox', 'allow-same-origin');
  await expect(page.locator('[data-viz-language="svg"]')).toHaveCount(0);
  const vector = page.getByRole('region', { name: 'Visualization', exact: true });
  const diagram = page.getByRole('region', { name: 'Mermaid diagram' });
  const frame = vector.locator('iframe');
  await expect(vector.frameLocator('iframe').locator('circle')).toBeAttached();
  await expect(frame).toHaveCSS('visibility', 'hidden');
  await expect(frame).toHaveAttribute('tabindex', '-1');
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-reveal-figure')));
  await expect(vector.locator('[data-state="ready"]')).toBeVisible();
  await expect(frame).toBeVisible();
  await expect(frame).not.toHaveAttribute('tabIndex', /.*/);
  await expect(frame).toHaveAttribute('sandbox', 'allow-scripts');
  await expect(diagram.locator('[data-mermaid] svg')).toBeVisible();
  await expect(vector.getByRole('button')).toHaveCount(0);
  await expect(vector.getByRole('radiogroup')).toHaveCount(0);
  await vector.frameLocator('iframe').locator('circle').click({ button: 'right' });
  const copySource = page.getByRole('menuitem', { name: 'Copy source' });
  await expect(copySource).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Source', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.screenshot({
    path: testInfo.outputPath('figures-desktop.png'),
    animations: 'disabled',
  });

  await page.setViewportSize({ width: 320, height: 700 });
  await page.evaluate(() => localStorage.setItem('mantine-color-scheme-value', 'light'));
  await page.reload();
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(diagram.locator('[data-mermaid] svg')).toBeVisible();
  await expect(diagram.getByRole('button')).toHaveCount(0);
  const stage = diagram.locator('[aria-keyshortcuts="Shift+F10"]');
  await stage.press('Shift+F10');
  const showSource = page.getByRole('menuitem', { name: 'Source', exact: true });
  await expect(showSource).toBeFocused();
  await showSource.click();
  const source = diagram.locator('pre');
  await expect(source).toContainText('flowchart LR');
  await expect(source).toHaveCSS('animation-name', 'none');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(stage).toBeFocused();
  await stage.press('Shift+F10');
  const showPreview = page.getByRole('menuitem', { name: 'Preview', exact: true });
  await expect(showPreview).toBeFocused();
  await showPreview.click();
  const previewSvg = diagram.locator('[data-mermaid] svg');
  await expect(previewSvg).toBeVisible();
  await expect(previewSvg.getByText('Input', { exact: true })).toBeVisible();
  await expect(previewSvg.getByText('Output', { exact: true })).toBeVisible();
  const diagramScale = await previewSvg.evaluate((svg) => ({
    intrinsic: Number(svg.getAttribute('width')),
    rendered: svg.getBoundingClientRect().width,
  }));
  expect(diagramScale.intrinsic).toBeGreaterThan(0);
  expect(Math.abs(diagramScale.rendered - diagramScale.intrinsic)).toBeLessThan(1);
  const fits = await previewSvg.evaluate((svg) => {
    const frame = svg.getBoundingClientRect();
    const nodes = Array.from(svg.querySelectorAll('.node'));
    return (
      nodes.length === 2 &&
      nodes.every((node) => {
        const { left, right, top, bottom } = node.getBoundingClientRect();
        return (
          left >= frame.left - 1 &&
          right <= frame.right + 1 &&
          top >= frame.top - 1 &&
          bottom <= frame.bottom + 1
        );
      })
    );
  });
  expect(fits).toBe(true);
  await diagram.scrollIntoViewIfNeeded();
  await diagram.screenshot({
    path: testInfo.outputPath('figures-phone.png'),
    animations: 'disabled',
  });
  await stage.press('Shift+F10');
  await expect(page.getByRole('menuitem', { name: 'Source', exact: true })).toBeFocused();
  await expect(page.getByRole('menuitem', { name: 'Expand', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(stage).toBeFocused();

  /* Pointer dismissal transfers focus to the clicked composer instead of
     letting the menu's keyboard focus restoration steal it back. */
  await stage.press('Shift+F10');
  await expect(page.getByRole('menuitem', { name: 'Source', exact: true })).toBeFocused();
  const followUp = page.getByRole('textbox', { name: 'Follow up' });
  await followUp.click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(followUp).toBeFocused();
  await page.keyboard.type('Draft focus check');
  await expect(followUp).toHaveValue('Draft focus check');
  await stage.press('Shift+F10');
  await expect(page.getByRole('menuitem', { name: 'Source', exact: true })).toBeFocused();
  const outside = await page.getByRole('banner').evaluate((element) => {
    const banner = element.getBoundingClientRect();
    for (let x = Math.max(banner.left + 8, 8); x < Math.min(banner.right - 8, innerWidth - 8); x += 8) {
      const y = banner.top + banner.height / 2;
      const target = document.elementFromPoint(x, y);
      if (
        target && element.contains(target) &&
        !target.closest('button, a, input, textarea, [tabindex], [role=menu], [role=dialog]')
      ) return { x, y };
    }
    return null;
  });
  expect(outside).not.toBeNull();
  await page.mouse.click(outside!.x,outside!.y);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.evaluate(() => {
    try {
      localStorage.setItem('mantine-color-scheme-value', 'dark');
      localStorage.setItem(
        'socrates-web-preferences',
        JSON.stringify({ state: { language: 'zh' }, version: 0 }),
      );
    } catch {
      /* Storage is best-effort. */
    }
  });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const diagramZh = page.getByRole('region', { name: 'Mermaid 图表' });
  await expect(diagramZh.locator('[data-mermaid] svg')).toBeVisible();
  await expect(diagramZh.getByRole('button')).toHaveCount(0);
  await diagramZh.locator('[aria-keyshortcuts="Shift+F10"]').press('Shift+F10');
  await expect(page.getByRole('menuitem', { name: '源码', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await diagramZh.screenshot({
    path: testInfo.outputPath('figures-phone-dark.png'),
    animations: 'disabled',
  });
  expect(errors).toEqual([]);
});

test('intelligent surfaces render tabs entity gallery visibility and tool references', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1400 });
  const { errors } = await fixture(page);
  await page.addInitScript(() => {
    try {
      if (!localStorage.getItem('mantine-color-scheme-value'))
        localStorage.setItem('mantine-color-scheme-value', 'light');
    } catch {
      /* ignore storage denial */
    }
  });
  const imageUrl = '/api/v2/intelligent-ui/media/orbit.svg';
  await page.route('**/api/v2/intelligent-ui/media/**', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 60"><rect width="80" height="60" fill="#dceeff"/><circle cx="40" cy="30" r="16" fill="#3867d6"/></svg>',
    }),
  );
  const nodes = [
    { id: 'root', type: 'panel', state: { showDetails: false, view: 'overview' } },
    {
      id: 'views',
      type: 'tabs',
      parent: 'root',
      bind: 'view',
      label: 'Particle views',
      tabs: [
        { id: 'overview', label: 'Overview' },
        { id: 'details', label: 'Details' },
      ],
    },
    { id: 'overview-copy', type: 'text', parent: 'views', tab: 'overview', text: 'Overview copy' },
    { id: 'details-copy', type: 'text', parent: 'views', tab: 'details', text: 'Details copy' },
    {
      id: 'details-switch',
      type: 'toggle',
      parent: 'root',
      bind: 'showDetails',
      label: 'Show extra fact',
    },
    {
      id: 'hidden-fact',
      type: 'text',
      parent: 'root',
      text: 'Hidden copy',
      when: { state: 'showDetails' },
    },
    {
      id: 'count',
      type: 'metric',
      parent: 'root',
      label: 'Sources',
      value: { tool: 'search-call', path: 'result.count' },
    },
    {
      id: 'electron',
      type: 'entity',
      parent: 'root',
      title: 'Electron',
      subtitle: 'Lepton',
      description: 'A lightweight charged particle.',
      image: imageUrl,
      imageAlt: 'Electron orbital sketch',
      fields: [
        { label: 'Rest mass', value: { tool: 'search-call', path: 'result.mass' } },
        { label: 'Charge', value: '−1 e' },
        { label: 'Spin', value: '½' },
        { label: 'Antiparticle', value: 'Positron · 正电子' },
        { label: 'ParticleClassificationIdentifier', value: 'First-generation lepton' },
      ],
    },
    {
      id: 'orbits',
      type: 'image-gallery',
      parent: 'root',
      label: 'Orbital sketches',
      images: [
        {
          src: imageUrl,
          alt: 'Orbit one',
          caption: 'First orbit',
          sourceUrl: 'https://example.test/orbit',
        },
        { src: `${imageUrl}?second=1`, alt: 'Orbit two', caption: 'Second orbit' },
        {
          src: `${imageUrl}?third=1`,
          alt: 'Orbit three',
          caption: '第三张示意图 · A longer explanation of the third orbit and its orientation',
          sourceUrl: 'https://example.test/third',
        },
      ],
    },
  ];
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Particle surface',
        messages: [
          { id: 'surface-user', role: 'user', rawText: 'Show the particle surface.' },
          {
            id: 'surface-reply',
            role: 'assistant',
            rawText: 'The interactive particle surface follows.',
            toolCalls: [
              { id: 'ui-call', name: 'render_intelligent_ui', input: {} },
              {
                id: 'search-call',
                name: 'web_search',
                input: {},
                result: { count: 7, mass: '9.11×10⁻³¹ kg' },
                results: [],
              },
            ],
            turnRuntime: {
              uiSurfaces: [
                { id: 'particle-surface', toolCallId: 'ui-call', phase: 'committed', nodes },
              ],
            },
          },
        ],
      },
    }),
  );
  await page.goto(`/chat/${richId}`);
  const surfaceRow = page.locator('[data-author="assistant"]').last();

  await expect(surfaceRow.getByRole('tab', { name: 'Overview' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(surfaceRow.getByText('Overview copy', { exact: true })).toBeVisible();
  await expect(surfaceRow.getByText('Details copy', { exact: true })).toHaveCount(0);
  await surfaceRow.getByRole('tab', { name: 'Overview' }).press('ArrowRight');
  await expect(surfaceRow.getByRole('tab', { name: 'Details' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(surfaceRow.getByText('Details copy', { exact: true })).toBeVisible();
  await expect(surfaceRow.getByText('Overview copy', { exact: true })).toBeHidden();
  await surfaceRow.getByRole('tab', { name: 'Details' }).press('Home');
  await expect(surfaceRow.getByRole('tab', { name: 'Overview' })).toBeFocused();
  await expect(surfaceRow.locator('[data-surface-chrome]')).toHaveCount(0);
  await surfaceRow.getByRole('tab', { name: 'Details' }).click();

  await expect(surfaceRow.getByText('Hidden copy', { exact: true })).toHaveCount(0);
  const detailsSwitch = surfaceRow.getByRole('switch', { name: 'Show extra fact' });
  await detailsSwitch.focus();
  await detailsSwitch.press(' ');
  await expect(detailsSwitch).toBeChecked();
  await expect(surfaceRow.getByText('Hidden copy', { exact: true })).toBeVisible();

  const sources = surfaceRow.getByText('Sources', { exact: true }).locator('xpath=..');
  await expect(sources).toContainText('7');
  const entity = surfaceRow.locator('article').filter({ hasText: 'Electron' });
  await expect(entity).toContainText('Lepton');
  await expect(entity).toContainText('Rest mass');
  await expect(entity).toContainText('9.11×10⁻³¹ kg');
  await expect(entity.getByRole('img', { name: 'Electron orbital sketch' })).toBeVisible();
  const showDetails = entity.getByRole('button', { name: 'Show all 5 details' });
  const finalField = entity.getByText('First-generation lepton');
  await expect(finalField).toBeHidden();
  await showDetails.press('Enter');
  await expect(finalField).toBeVisible();
  await entity.getByRole('button', { name: 'Show less' }).press('Enter');
  await expect(showDetails).toBeFocused();
  await expect(finalField).toBeHidden();

  const galleryImage = surfaceRow.getByRole('img', { name: 'Orbit one' });
  await expect(galleryImage).toBeVisible();
  await expect(galleryImage).toHaveAttribute('src', imageUrl);
  await expect(surfaceRow.getByText('First orbit', { exact: true })).toBeVisible();
  await expect(surfaceRow.getByRole('img', { name: 'Orbit two' })).toBeVisible();
  await expect(surfaceRow.getByText('Second orbit', { exact: true })).toBeVisible();
  await surfaceRow.getByRole('button', { name: 'Orbit one' }).click();
  const dialog = page.getByRole('dialog', { name: 'First orbit' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('img', { name: 'Orbit one' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  const surface = surfaceRow.locator('[data-surface]');
  await surface.evaluate((node) => node.scrollIntoView({ block: 'start' }));
  await surface.screenshot({
    path: testInfo.outputPath('intelligent-surface-desktop-light.png'),
    animations: 'disabled',
  });

  await page.evaluate(() => localStorage.setItem('mantine-color-scheme-value', 'dark'));
  await page.setViewportSize({ width: 390, height: 1280 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(surface.getByRole('tab', { name: 'Overview' })).toBeVisible();
  const tabBounds = await surface.getByRole('tab', { name: 'Overview' }).boundingBox();
  expect(tabBounds?.height).toBeGreaterThanOrEqual(40);
  await expect(surface.getByText('Electron', { exact: true })).toBeVisible();
  await expect(surface.getByRole('img', { name: 'Orbit one' })).toBeVisible();
  expectTouchTarget(await showDetails.boundingBox());
  expectTouchTarget(
    await surface.getByRole('link', { name: 'Image source' }).first().boundingBox(),
  );
  await surface.evaluate((node) => node.scrollIntoView({ block: 'start' }));
  await surface.screenshot({
    path: testInfo.outputPath('intelligent-surface-phone-dark.png'),
    animations: 'disabled',
  });
  await page.setViewportSize({ width: 320, height: 800 });
  await showDetails.click();
  await expect(finalField).toBeVisible();
  expect(await entity.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  const third = surface.getByRole('button', { name: 'Orbit three' });
  await surface.getByRole('button', { name: 'Orbit two' }).press('Tab');
  await expect(third).toBeFocused();
  await expect(third).toBeInViewport({ ratio: 0.95 });
  await third.press('Enter');
  await expect(page.getByRole('dialog', { name: /第三张.*orientation/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(third).toBeFocused();
  expect(await surface.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect(errors).toEqual([]);
});

test('legacy UI fences reuse the live figure stage', async ({ page }, testInfo) => {
  await seedMediumEffort(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  const { errors, request } = await fixture(page, undefined, richId);
  await page.addInitScript(() => {
    try {
      localStorage.setItem('mantine-color-scheme-value', 'auto');
    } catch {
      /* Sandboxed figure frames have no storage access. */
    }
  });
  const surface = {
    version: 1,
    nodes: [
      { id: 'panel', type: 'panel', title: 'Function explorer', state: { k: 1 } },
      {
        id: 'frequency',
        type: 'slider',
        parent: 'panel',
        bind: 'k',
        value: 1,
        min: 1,
        max: 4,
        step: 1,
        label: 'Frequency',
      },
      {
        id: 'views',
        type: 'tabs',
        parent: 'panel',
        label: 'Explorer views',
        tabs: [
          { id: 'overview', label: 'Overview' },
          { id: 'details', label: 'Details' },
        ],
      },
      {
        id: 'overview-copy',
        type: 'text',
        parent: 'views',
        tab: 'overview',
        text: 'Overview state copy',
      },
      {
        id: 'details-copy',
        type: 'text',
        parent: 'views',
        tab: 'details',
        text: 'Details state copy',
      },
      {
        id: 'nested-views',
        type: 'tabs',
        parent: 'views',
        tab: 'details',
        label: 'Nested views',
        tabs: [
          { id: 'summary', label: 'Summary' },
          { id: 'assumptions', label: 'Assumptions' },
        ],
      },
      {
        id: 'nested-summary-copy',
        type: 'text',
        parent: 'nested-views',
        tab: 'summary',
        text: 'Nested summary copy',
      },
      {
        id: 'nested-assumptions-copy',
        type: 'text',
        parent: 'nested-views',
        tab: 'assumptions',
        text: 'Nested assumptions copy',
      },
      {
        id: 'curve',
        type: 'visualization',
        parent: 'panel',
        template: 'function',
        title: 'Live sine curve',
        payload: {
          functions: [{ expression: '{k}*sin(x)', domain: [-2, 2] }],
          yLabel: 'Amplitude {k}',
        },
      },
      {
        id: 'details',
        type: 'accordion',
        parent: 'panel',
        items: [
          { title: 'First', content: 'First section body', defaultOpen: true },
          { title: 'Second', content: 'Second section body' },
        ],
      },
      {
        id: 'follow-up',
        type: 'button',
        parent: 'panel',
        label: 'Ask a follow-up',
        action: { type: 'prompt', prompt: 'Explain this function.' },
      },
      {
        id: 'quiz',
        type: 'learning',
        kind: 'quiz',
        q: 'Which is even?',
        options: [
          {
            letter: 'A',
            text: 'Three',
            explanation: 'Three is odd. [Proof](https://example.test/odd-proof)',
          },
          { letter: 'B', text: 'Four', explanation: 'Four is divisible by two.' },
        ],
        correct: 'B',
      },
    ],
  };
  const alias = {
    version: 1,
    nodes: [
      { id: 'alias-note', type: 'text', text: 'The sui alias renders the same live surface.' },
    ],
  };
  const rawText = [
    'Before the interactive widget.',
    '',
    '```socrates-ui',
    JSON.stringify(surface, null, 2),
    '```',
    '',
    'Between the two surfaces.',
    '',
    '```sui',
    JSON.stringify(alias, null, 2),
    '```',
    '',
    'After the interactive widget.',
  ].join('\n');
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Live figure',
        messages: [
          { id: 'live-user', role: 'user', rawText: 'Show the live figure.' },
          { id: 'live-reply', role: 'assistant', rawText },
        ],
      },
    }),
  );
  await page.goto(`/chat/${richId}`);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByText('Before the interactive widget.')).toHaveCSS('font-size', '17px');
  await expect(page.getByText('Between the two surfaces.')).toBeVisible();
  await expect(page.getByText('After the interactive widget.')).toBeVisible();
  await expect(page.getByText('The sui alias renders the same live surface.')).toBeVisible();
  await expect(page.getByText('Function explorer')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ask a follow-up' })).toBeVisible();
  const figure = page.getByRole('region', { name: 'Live sine curve' });
  await expect(figure).toBeVisible();
  await expect(figure.getByText('Live sine curve')).toBeVisible();
  await figure.scrollIntoViewIfNeeded();
  const chartSvg = figure.locator('[role="img"] svg');
  await expect(chartSvg).toBeVisible();
  expect((await chartSvg.boundingBox())?.height).toBeGreaterThan(250);
  await expect(figure.getByRole('button', { name: 'Expand figure' })).toHaveCount(0);
  await expect(figure.getByText('Amplitude 1')).toBeVisible();
  const explorerSurface = page
    .locator('[data-surface]')
    .filter({ has: page.getByRole('slider', { name: 'Frequency' }) });
  await expect(explorerSurface.locator('[data-surface-chrome]')).toHaveCount(0);
  await expect(explorerSurface.getByText('Function explorer', { exact: true })).toBeVisible();
  await expect(explorerSurface.getByRole('slider', { name: 'Frequency' })).toBeVisible();
  const expandedBox = await explorerSurface.boundingBox();
  expect(expandedBox?.width).toBeLessThanOrEqual(390);
  const expandedComposer = page.getByRole('textbox', { name: 'Follow up' });
  await expect(expandedComposer).toBeVisible();
  await expect(figure.getByText('Amplitude 1')).toBeVisible();

  const slider = page.getByRole('slider', { name: 'Frequency' });
  await explorerSurface.getByText('Frequency', { exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('slider-phone.png') });
  const oldSvg = await chartSvg.elementHandle();
  expect(oldSvg).toBeTruthy();
  await slider.press('ArrowRight');
  await expect(slider).toBeFocused();
  await expect(figure.getByText('Amplitude 2')).toBeVisible();
  expect(await oldSvg!.evaluate((node) => node.isConnected)).toBe(true);
  await figure.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await page.screenshot({
    path: testInfo.outputPath('live-figure-dark-phone.png'),
    animations: 'disabled',
  });
  const second = page.locator('summary').filter({ hasText: 'Second' });
  await expect(second).toBeVisible();
  await second.focus();
  await second.press('Enter');
  await expect(page.getByText('Second section body')).toBeVisible();
  await expect(second).toBeFocused();
  await second.press('Enter');
  await expect(page.getByText('Second section body')).not.toBeVisible();
  await expect(second).toBeFocused();

  const detailsTab = page.getByRole('tab', { name: 'Details', exact: true });
  await detailsTab.click();
  await expect(detailsTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('Details state copy', { exact: true })).toBeVisible();
  const assumptionsTab = page.getByRole('tab', { name: 'Assumptions', exact: true });
  await assumptionsTab.click();
  await expect(assumptionsTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('Nested assumptions copy', { exact: true })).toBeVisible();
  const overviewTab = page.getByRole('tab', { name: 'Overview', exact: true });
  await overviewTab.click();
  await expect(overviewTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('Nested assumptions copy', { exact: true })).not.toBeVisible();

  const composer = page.getByRole('textbox', { name: 'Follow up' });
  await composer.fill('What did I change?');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText('The slope is')).toBeVisible();
  const widgetContext = request()?.messages.find(
    (message) =>
      message.role === 'system' && message.content.includes('[Live interactive UI state]'),
  );
  expect(widgetContext?.content).toContain('Function explorer');
  expect(widgetContext?.content).toContain('Frequency: 2');
  expect(widgetContext?.content).toContain('Explorer views: Overview');
  expect(widgetContext?.content).not.toContain('Nested views: Assumptions');

  /* The same fences in a public share render read-only: local controls still
     work, but prompt actions and mistake-book writes must not fire. */
  let mistakePosts = 0;
  await page.route('**/api/mistakes', (route) => {
    mistakePosts += 1;
    return route.fulfill({ json: { id: 'mistake-fixture' } });
  });
  await page.route('**/api/v2/shares/ui-figure-fixture', (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Shared live figure',
        messages: [
          {
            id: 'shared-user',
            role: 'user',
            rawText: [
              '```sui',
              JSON.stringify({ id: 'user-prose', type: 'text', text: 'This is source only.' }),
              '```',
            ].join('\n'),
          },
          { id: 'shared-assistant', role: 'assistant', rawText },
        ],
      },
    }),
  );
  await page.goto('/a/ui-figure-fixture');
  const sharedFigure = page.getByRole('region', { name: 'Live sine curve' });
  await expect(sharedFigure).toBeVisible();
  await expect(sharedFigure.locator('[role="img"] svg')).toBeVisible();
  const sharedSlider = page.getByRole('slider', { name: 'Frequency' });
  await sharedSlider.press('ArrowRight');
  await expect(sharedFigure.getByText('Amplitude 2')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ask a follow-up' })).toHaveCount(0);
  const sharedUser = page.locator('[data-author="user"]');
  await expect(sharedUser.locator('pre')).toHaveCount(1);
  await expect(sharedUser.locator('pre')).toContainText('This is source only.');
  await expect(sharedUser.locator('[data-surface]')).toHaveCount(0);
  const quiz = page.locator('[data-learn-kind="quiz"]');
  await expect(quiz).toBeVisible();
  const answer = quiz.getByRole('button', { name: /Three/ });
  expectTouchTarget(await answer.boundingBox());
  expect((await answer.boundingBox())!.width).toBeLessThan((await quiz.boundingBox())!.width);
  await answer.press('Space');
  await expect(answer).toHaveAttribute('aria-pressed', 'true');
  await expect(answer).toHaveCSS('border-top-width', '0px');
  await expect(answer).toBeFocused();
  const checkAnswer = quiz.getByRole('button', { name: 'Check answer' });
  expect((await checkAnswer.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await checkAnswer.click();
  await expect(quiz.getByText('Not quite')).toBeVisible();
  await expect(quiz.getByText('Answer: B')).toBeVisible();
  await expect(quiz.getByText('Three is odd.')).toBeVisible();
  await expect(quiz.getByText('Four is divisible by two.')).toBeVisible();
  const proof = quiz.getByRole('link', { name: 'Proof' });
  await expect(proof).toHaveAttribute('href', 'https://example.test/odd-proof');
  await expect(proof).toHaveAttribute('target', '_blank');
  await expect(proof).toHaveAttribute('rel', /noopener/);
  const discColors = (option: Locator) =>
    option.evaluate((node) => {
      const style = getComputedStyle(node.firstElementChild as HTMLElement);
      return [style.backgroundColor, style.color] as const;
    });
  const incorrectDisc = await discColors(answer);
  const correctOption = quiz.getByRole('button', { name: /Four/ });
  const correctDisc = await discColors(correctOption);
  expect(await contrastRatio(page, ...incorrectDisc)).toBeGreaterThanOrEqual(4.5);
  expect(await contrastRatio(page, ...correctDisc)).toBeGreaterThanOrEqual(4.5);
  await quiz.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await quiz.screenshot({
    path: testInfo.outputPath('quiz-answered-mobile-dark.png'),
    animations: 'disabled',
  });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await contrastRatio(page, ...(await discColors(correctOption)))).toBeGreaterThanOrEqual(4.5);
  await quiz.screenshot({
    path: testInfo.outputPath('quiz-answered-mobile-light.png'),
    animations: 'disabled',
  });
  expect(mistakePosts).toBe(0);
  expect(errors).toEqual([]);
});

test('published artifacts open through the same /a/:token reader', async ({ page }) => {
  const { errors } = await fixture(page);
  await page.route('**/api/v2/shares/artifact-fixture', (route) =>
    route.fulfill({
      status: 404,
      json: { code: 'NOT_FOUND', message: 'Share not found' },
    }),
  );
  await page.route('**/api/v2/public/artifacts/artifact-fixture', (route) =>
    route.fulfill({
      json: {
        kind: 'artifact',
        id: 'artifact-fixture',
        type: 'markdown',
        title: 'Orbit notes',
        source: '## Period\n\nThe period follows $T^2 \\propto a^3$.',
        language: 'markdown',
        version: 2,
        visibility: 'unlisted',
        updatedAt: '2026-12-02T00:00:00.000Z',
      },
    }),
  );
  await page.goto('/a/artifact-fixture');
  await expect(page.getByRole('heading', { level: 1, name: 'Orbit notes' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Period' })).toBeVisible();
  await expect(page.locator('main .katex').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('library artifacts publish a read-only link from the row menu', async ({ page }) => {
  await fixture(page);
  await page.route(/\/api\/v2\/artifacts(\?|$)/, (route) =>
    route.fulfill({
      json: {
        artifacts: [
          {
            id: 'artifact-1',
            type: 'markdown',
            title: 'Orbit notes',
            source: '# Orbit notes',
            language: 'markdown',
            visibility: 'private',
            shareToken: null,
            version: 1,
            createdAt: '2026-12-01T00:00:00.000Z',
            updatedAt: '2026-12-02T00:00:00.000Z',
          },
        ],
      },
    }),
  );
  await page.route(/\/api\/v2\/artifacts\/artifact-1\/share$/, (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          status: 201,
          json: { token: 'artifact-token', url: '/a/artifact-token', visibility: 'unlisted' },
        })
      : route.fulfill({ status: 204 }),
  );
  await page.goto('/library');
  await page.getByRole('button', { name: 'Orbit notes: Item actions' }).click();
  await page.getByRole('menuitem', { name: 'Share' }).click();
  await expect(page.getByRole('dialog', { name: 'Share artifact' })).toBeVisible();
  await page.getByRole('button', { name: 'Create link' }).click();
  await expect(page.getByRole('link', { name: 'Open published link' })).toHaveAttribute(
    'href',
    '/a/artifact-token',
  );
});

test('inline diffraction keeps linked controls and legacy figures in the answer', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem(
      'socrates-web-preferences',
      JSON.stringify({ state: { language: 'zh' }, version: 0 }),
    );
    /* These capture paths exercise explicit schemes. Respect a later in-test override. */
    if (!localStorage.getItem('mantine-color-scheme-value'))
      localStorage.setItem('mantine-color-scheme-value', 'light');
  });
  const { errors } = await fixture(page);
  const lead =
    '光栅衍射是大量等间距狭缝产生的**多光束干涉与单缝衍射共同作用**的结果。\n\n### 1. 光栅衍射交互实验\n\n拖动下方参数，观察衍射条纹如何变化。\n\n';
  const messages = [
    {
      id: 'prior',
      role: 'assistant',
      rawText: 'A previous measurement.',
      toolCalls: [
        {
          id: 'legacy',
          name: 'render_visualization',
          input: {
            version: 1,
            template: 'line',
            title: 'Previous readings',
            payload: { categories: ['A', 'B'], series: [{ name: 'Values', data: [1, 2] }] },
          },
        },
      ],
    },
    { id: 'question', role: 'user', rawText: '展示光栅衍射' },
    {
      id: 'reply',
      role: 'assistant',
      rawText: lead + '### 2. 光栅方程的推导\n\n相邻狭缝的光程差决定了主极大的位置。',
      toolCalls: [
        { id: 'exp', name: 'render_intelligent_ui', textOffset: lead.length, status: 'completed' },
      ],
      turnRuntime: {
        uiSurfaces: [
          {
            id: 'exp',
            toolCallId: 'exp',
            phase: 'committed',
            textOffset: lead.length,
            nodes: diffractionNodes,
          },
        ],
      },
    },
  ];
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: { id: richId, title: '光栅衍射', messages },
    }),
  );
  await page.goto(`/chat/${richId}`);

  await expect(page.getByText('Previous readings', { exact: true })).toBeVisible();
  await expect(page.getByText('工具执行未完成，请先检查结果再重试。')).toHaveCount(0);
  const surface = page.locator('[data-surface]');
  await expect(surface).toHaveCount(1);
  await expect(page.locator('[data-activity-id]')).toHaveCount(0);
  const scene = surface.getByRole('img', { name: '平行入射光' });
  await expect(scene).toBeVisible();
  const canvas = surface.locator('canvas').first();
  await expect(canvas).toBeVisible();
  await expect(surface.getByText('衍射光强分布（单色光）', { exact: true })).toBeVisible();
  await expect(surface.getByText(/15\.96/)).toBeVisible();

  const firstHeading = page.getByRole('heading', { name: '1. 光栅衍射交互实验' });
  await firstHeading.evaluate((element) => element.scrollIntoView({ block: 'start' }));
  await page.screenshot({
    path: testInfo.outputPath('experiment-scene.png'),
    animations: 'disabled',
  });
  await surface
    .getByText('衍射光强分布（单色光）', { exact: true })
    .evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await page.screenshot({
    path: testInfo.outputPath('experiment-chart.png'),
    animations: 'disabled',
  });

  const slider = surface.getByRole('slider', { name: '光栅常数 d' });
  await expect(slider).toHaveAttribute('aria-valuenow', '2');
  const canvasData = () => canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL());
  const before = await canvasData();
  await slider.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuenow', '2.1');
  await expect(surface.getByText(/15\.18/)).toBeVisible();
  await expect.poll(canvasData).not.toBe(before);

  const monoTab = surface.getByRole('tab', { name: '单色光' });
  await monoTab.focus();
  await page.keyboard.press('ArrowRight');
  const whiteTab = surface.getByRole('tab', { name: '白光近似' });
  await expect(whiteTab).toHaveAttribute('aria-selected', 'true');
  await expect(surface.getByText('五种波长的平均相对光强', { exact: true })).toBeVisible();
  await whiteTab.press('ArrowLeft');
  await expect(monoTab).toHaveAttribute('aria-selected', 'true');
  await expect(slider).toHaveAttribute('aria-valuenow', '2.1');
  await expect(surface.getByText('衍射光强分布（单色光）', { exact: true })).toBeVisible();

  for (const { width, height, colorScheme, shot } of [
    { width: 393, height: 852, colorScheme: 'dark' as const, shot: 'experiment-mobile-dark.png' },
    { width: 320, height: 640, colorScheme: 'light' as const, shot: 'experiment-small.png' },
  ]) {
    await page.evaluate(
      (scheme) => localStorage.setItem('mantine-color-scheme-value', scheme),
      colorScheme,
    );
    await page.reload();
    await page.setViewportSize({ width, height });
    await expect(surface).toBeVisible();
    const box = await surface.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(-1);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
    await surface.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: testInfo.outputPath(shot), animations: 'disabled' });
  }

  await expect(page.getByText(/工具执行未完成|无法渲染此模拟|该组件无法显示/)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('physics and demonstrations reuse simulation cards', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    try {
      localStorage.setItem(
        'mantine-color-scheme-value',
        localStorage.getItem('e2e-color-scheme') ||
          (location.pathname.startsWith('/a/') ? 'dark' : 'light'),
      );
    } catch {
      /* Frames may have no storage access. */
    }
  });
  const { errors } = await fixture(page);
  const parabola = {
    version: 1,
    duration: 12,
    parameters: [{ id: 'gain', label: 'Gain', min: 1, max: 3, step: 1, value: 1 }],
    views: [
      { kind: 'field', label: 'Scalar field', x: [-1, 1], y: [-1, 1], expression: 'gain*x+y' },
      {
        kind: 'field',
        presentation: 'surface',
        label: 'Spatial field',
        x: [-1, 1],
        y: [-1, 1],
        zRange: [-1, 1],
        expression: 'x*y',
      },
      { kind: 'controls' },
      {
        kind: 'plot',
        label: 'Gain curve',
        x: [-2, 2],
        y: [0, 12],
        curves: [{ expression: 'gain*x^2' }],
      },
      { kind: 'metrics', values: [{ label: 'Measured value', expression: 'gain+2*t' }] },
    ],
    presets: [{ label: 'Use gain three', values: { gain: 3 } }],
  };
  const fallbackParabola = {
    ...parabola,
    views: parabola.views.filter((view) => view.kind !== 'controls'),
  };
  const physicsNode = {
    id: 'physics-node',
    type: 'physics',
    title: 'Projectile simulation',
    scene: 'projectile',
    parameters: { speed: 20, angle: 45, gravity: 10 },
  };
  const pendulumNode = {
    id: 'pendulum-node',
    type: 'physics',
    title: 'Pendulum simulation',
    scene: 'pendulum',
    parameters: { length: 2, angle: 60 },
  };
  const demoNode = {
    id: 'demo-node',
    type: 'demonstration',
    title: 'Adjustable parabola',
    program: parabola,
  };
  const messages = [
    { id: 'sim-user', role: 'user', rawText: 'Simulate projectile motion and a parabola.' },
    {
      id: 'sim-reply',
      role: 'assistant',
      rawText: [
        'Two simulations follow.',
        '',
        '```sui',
        JSON.stringify({ id: 'broken-sim', type: 'demonstration', program: null }),
        JSON.stringify({
          id: 'sibling-note',
          type: 'text',
          text: 'Sibling note survives the broken simulation.',
        }),
        '```',
      ].join('\n'),
      toolCalls: [{ id: 'sim-call', name: 'render_intelligent_ui', input: {} }],
      turnRuntime: {
        uiSurfaces: [
          {
            id: 'sim-surface',
            toolCallId: 'sim-call',
            phase: 'committed',
            nodes: [physicsNode, demoNode, pendulumNode],
          },
        ],
      },
    },
  ];
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: { id: richId, title: 'Simulations', messages },
    }),
  );
  await page.goto(`/chat/${richId}`);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  const physicsCard = page.getByRole('region', { name: 'Projectile simulation', exact: true });
  await expect(physicsCard).toBeVisible();
  const scene = physicsCard.getByRole('img', { name: 'Scientific scene', exact: true });
  await expect(scene).toBeVisible();
  const ball = scene.locator('circle');
  await expect(ball).toHaveCount(1);
  await physicsCard.getByText('Ballistic path', { exact: true }).scrollIntoViewIfNeeded();
  await expect(physicsCard.getByRole('img', { name: 'Ballistic path', exact: true })).toBeVisible();
  const rangeMetric = physicsCard.getByText('Range', { exact: true }).locator('xpath=..');
  await expect(rangeMetric).toContainText('40 m');
  const speed = physicsCard.getByRole('slider', { name: 'Launch speed', exact: true });
  await expect(speed).toHaveAttribute('aria-valuenow', '20');
  await speed.press('ArrowRight');
  await expect(speed).toHaveAttribute('aria-valuenow', '21');
  await expect(rangeMetric).toContainText('44.1');
  await physicsCard.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(speed).toHaveAttribute('aria-valuenow', '20');
  await expect(rangeMetric).toContainText('40 m');
  const timeSlider = physicsCard.getByRole('slider', { name: 'Time', exact: true });
  const cyBefore = await ball.getAttribute('cy');
  expect(cyBefore).not.toBeNull();
  await timeSlider.press('ArrowRight');
  await expect(ball).not.toHaveAttribute('cy', cyBefore!);

  const demoCard = page.getByRole('region', { name: 'Adjustable parabola', exact: true });
  await expect(demoCard).toBeVisible();
  const field = demoCard.getByRole('img', { name: 'Scalar field', exact: true });
  await expect(field).toBeVisible();
  await expect
    .poll(() =>
      field.evaluate(
        (canvas: HTMLCanvasElement) => canvas.getContext('2d')?.getImageData(40, 40, 1, 1).data[3],
      ),
    )
    .toBe(255);
  const spatial = demoCard.getByRole('img', { name: 'Spatial field', exact: true });
  const path = await spatial.locator('path').first().getAttribute('d');
  expect(path).toBeTruthy();
  await spatial.press('ArrowRight');
  await expect(spatial.locator('path').first()).not.toHaveAttribute('d', path!);
  await demoCard.getByText('Gain curve', { exact: true }).scrollIntoViewIfNeeded();
  await expect(demoCard.getByRole('img', { name: 'Gain curve', exact: true })).toBeVisible();
  const gain = demoCard.getByRole('slider', { name: 'Gain', exact: true });
  const measured = demoCard
    .getByText('Measured value', { exact: true })
    .locator('xpath=following-sibling::*[1]');
  await expect(gain).toHaveAttribute('aria-valuenow', '1');
  await expect(measured).toHaveText('1');
  await gain.press('ArrowRight');
  await expect(gain).toHaveAttribute('aria-valuenow', '2');
  await expect(measured).toHaveText('2');
  const demoTime = demoCard.getByRole('slider', { name: 'Time', exact: true });
  await demoTime.press('End');
  await expect(measured).toHaveText('26');
  await demoCard.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(gain).toHaveAttribute('aria-valuenow', '1');
  await expect(measured).toHaveText('1');
  await demoCard.getByRole('button', { name: 'Use gain three', exact: true }).click();
  await expect(gain).toHaveAttribute('aria-valuenow', '3');
  await expect(measured).toHaveText('3');
  await demoCard.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(gain).toHaveAttribute('aria-valuenow', '1');
  await expect(measured).toHaveText('1');
  await demoCard.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(demoTime).not.toHaveAttribute('aria-valuenow', '0');
  await demoCard.getByRole('button', { name: 'Pause', exact: true }).click();
  const paused = await stableAttribute(demoTime, 'aria-valuenow');
  expect(Number(paused)).toBeGreaterThan(0);

  /* Playback follows a picture-in-picture display mode: the same live card stays
     available when the transcript scrolls away, returns inline when the reader
     scrolls back, and unpinning pauses instead of leaving a hidden clock running. */
  await demoCard.getByRole('button', { name: 'Play', exact: true }).click();
  const transcriptViewport = page.locator('[data-chat-viewport]');
  const scrollTranscript = async (top: number) => {
    await transcriptViewport.evaluate((node, nextTop) => {
      node.scrollTo({ top: nextTop, behavior: 'instant' });
    }, top);
  };
  await scrollTranscript(Number.MAX_SAFE_INTEGER);
  const pinnedSession = page.locator('[data-live-session-pinned="true"]');
  await expect(pinnedSession).toBeVisible();
  await expect(pinnedSession.getByRole('img', { name: 'Scalar field', exact: true })).toBeVisible();
  await expect(pinnedSession.getByRole('img', { name: 'Spatial field', exact: true })).toBeHidden();
  await expect(pinnedSession.getByRole('img', { name: 'Gain curve', exact: true })).toBeHidden();
  await expect(pinnedSession.getByRole('slider', { name: 'Gain', exact: true })).toBeHidden();
  await expect(pinnedSession.getByText('Measured value', { exact: true })).toBeVisible();
  const pinBounds = await pinnedSession.boundingBox();
  expect(pinBounds!.y).toBeGreaterThanOrEqual(40);
  expect(pinBounds!.y).toBeLessThan(120);
  const unpin = page.getByRole('button', {
    name: 'Unpin and pause Adjustable parabola',
    exact: true,
  });
  await expect(unpin).toBeVisible();
  const pinnedTime = await demoTime.getAttribute('aria-valuenow');
  await expect
    .poll(async () => demoTime.getAttribute('aria-valuenow'))
    .not.toBe(pinnedTime);
  await pinnedSession.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(pinnedSession).toBeVisible();
  await expect(pinnedSession.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  const manuallyPausedTime = await demoTime.getAttribute('aria-valuenow');
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  expect(await demoTime.getAttribute('aria-valuenow')).toBe(manuallyPausedTime);
  await pinnedSession.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(pinnedSession).toBeVisible();
  await pinnedSession.getByRole('slider', { name: 'Time', exact: true }).press('Home');
  await expect(demoTime).toHaveAttribute('aria-valuenow', '0');
  await expect(pinnedSession).toBeVisible();
  await pinnedSession.getByRole('button', { name: 'Play', exact: true }).click();
  await page.screenshot({
    path: testInfo.outputPath('simulation-pip-light.png'),
    animations: 'disabled',
  });
  await scrollTranscript(0);
  await expect(pinnedSession).toHaveCount(0);
  await expect(demoCard).toBeVisible();
  await scrollTranscript(Number.MAX_SAFE_INTEGER);
  await expect(pinnedSession).toBeVisible();
  await unpin.click();
  await expect(pinnedSession).toHaveCount(0);
  const inlinePlay = demoCard.getByRole('button', { name: 'Play', exact: true });
  await expect(inlinePlay).toBeFocused();
  await expect(inlinePlay).toHaveAttribute('aria-pressed', 'false');
  await scrollTranscript(0);
  await demoCard.screenshot({
    path: testInfo.outputPath('simulation-desktop-light.png'),
    animations: 'disabled',
  });

  /* The pendulum sibling exercises the RK4 dynamics path: seeded angle,
     live phase portrait and a motion scene that keeps integrating. */
  const pendulumCard = page.getByRole('region', { name: 'Pendulum simulation', exact: true });
  await expect(pendulumCard).toBeVisible();
  await expect(
    pendulumCard.getByRole('img', { name: 'Scientific scene', exact: true }),
  ).toBeVisible();
  await expect(
    pendulumCard.getByRole('img', { name: 'Phase portrait', exact: true }),
  ).toBeVisible();
  const pendulumAngle = pendulumCard.getByText('Angle', { exact: true }).locator('xpath=..');
  await expect(pendulumAngle).toContainText('60');
  const pendulumTime = pendulumCard.getByRole('slider', { name: 'Time', exact: true });
  const angleBefore = await pendulumAngle.textContent();
  for (let step = 0; step < 3; step++) await pendulumTime.press('ArrowRight');
  await expect(pendulumTime).toHaveAttribute('aria-valuenow', /0\.3/);
  await expect(pendulumAngle).not.toHaveText(angleBefore!);

  /* The invalid demonstration fence degrades to its own error card; the
     JSONL fallback still renders the healthy sibling next to it. */
  const brokenCard = page.getByRole('region', { name: 'Simulation', exact: true });
  await expect(
    brokenCard.getByText('This simulation could not be rendered.', { exact: true }),
  ).toBeVisible();
  await expect(brokenCard.getByRole('alert')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(
    page.getByText('Sibling note survives the broken simulation.', { exact: true }),
  ).toBeVisible();

  /* A broken simulation is a recoverable workflow, not a dead end: local retry
     re-runs the worker and the AI handoff enters the composer as an editable draft. */
  const recoveryDraft = page.getByRole('textbox', { name: 'Follow up' });
  await expect(brokenCard.getByText('This simulation could not be rendered.')).toBeVisible();
  await brokenCard.screenshot({
    path: testInfo.outputPath('simulation-recovery-light.png'),
    animations: 'disabled',
  });
  await brokenCard.getByRole('button', { name: 'Fix with AI', exact: true }).click();
  await expect(recoveryDraft).toHaveValue(/Repair the interactive simulation "Simulation"/);
  const repairPrompt = await recoveryDraft.inputValue();
  expect(repairPrompt).toContain('Failed simulation source JSON:');
  expect(repairPrompt).toContain('"kind":"demonstration"');
  await recoveryDraft.fill('');
  await brokenCard.getByRole('button', { name: 'Retry simulation', exact: true }).click();
  await expect(brokenCard.getByText('This simulation could not be rendered.')).toBeVisible();

  /* With two live sessions contending for the shared PiP slot, synchronous
     suspension must not hand the slot back and forth forever. Both clocks
     pause instead of overflowing the stack while the composer keeps focus. */
  await physicsCard.getByRole('button', { name: 'Play', exact: true }).click();
  await demoCard.getByRole('button', { name: 'Play', exact: true }).click();
  await scrollTranscript(Number.MAX_SAFE_INTEGER);
  await expect(pinnedSession).toBeVisible();
  const physicsTimeBeforeSuspend = await timeSlider.getAttribute('aria-valuenow');
  await expect
    .poll(async () => timeSlider.getAttribute('aria-valuenow'))
    .not.toBe(physicsTimeBeforeSuspend);
  const crowdedDraft = page.getByRole('textbox', { name: 'Follow up' });
  await crowdedDraft.fill(
    Array.from({ length: 9 }, (_, index) => `Crowded draft line ${index + 1}`).join('\n'),
  );
  await page.setViewportSize({ width: 390, height: 390 });
  await expect(pinnedSession).toHaveCount(0);
  await expect(crowdedDraft).toBeFocused();
  await expect(physicsCard.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await expect(demoCard.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  const suspendedPhysicsTime = await timeSlider.getAttribute('aria-valuenow');
  const suspendedDemoTime = await demoTime.getAttribute('aria-valuenow');
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  expect(await timeSlider.getAttribute('aria-valuenow')).toBe(suspendedPhysicsTime);
  expect(await demoTime.getAttribute('aria-valuenow')).toBe(suspendedDemoTime);
  await crowdedDraft.fill('');

  /* The share API omits private runtime data. Completed tool records restore
     the same interactive cards, including the latest accepted edit. */
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.evaluate(() => localStorage.setItem('e2e-color-scheme', 'dark'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  /* PiP keeps the phone composer visible instead of becoming a second
     fullscreen surface: compact width, live playback and an explicit pause path. */
  await demoCard.getByRole('button', { name: 'Play', exact: true }).click();
  await scrollTranscript(Number.MAX_SAFE_INTEGER);
  await expect(pinnedSession).toBeVisible();
  await expect(pinnedSession.getByText('Measured value', { exact: true })).toBeVisible();
  const mobilePinBounds = await pinnedSession.boundingBox();
  expect(mobilePinBounds!.width).toBeLessThanOrEqual(370);
  expect(mobilePinBounds!.height).toBeLessThan(500);

  /* A growing multiline draft owns the bottom of a short phone screen; PiP
     measures the live footer instead of overlapping the text being written. */
  await page.setViewportSize({ width: 390, height: 600 });
  const followUp = page.getByRole('textbox', { name: 'Follow up' });
  await followUp.fill(
    Array.from({ length: 9 }, (_, index) => `Draft line ${index + 1}`).join('\n'),
  );
  await expect
    .poll(async () => {
      const pin = await pinnedSession.boundingBox();
      const footer = await page.locator('[data-chat-footer]').boundingBox();
      const pause = await pinnedSession
        .getByRole('button', { name: 'Pause', exact: true })
        .boundingBox();
      const unpinBox = await unpin.boundingBox();
      return pin && footer && pause && unpinBox
        ? pin.y + pin.height <= footer.y + 1 &&
            pause.y + pause.height <= pin.y + pin.height &&
            unpinBox.y + unpinBox.height <= pin.y + pin.height
        : false;
    })
    .toBe(true);

  /* Below the minimum usable floating-control height the session suspends
     instead of clipping Pause/Unpin or stealing focus from the draft. */
  await page.setViewportSize({ width: 390, height: 390 });
  await expect(pinnedSession).toHaveCount(0);
  await expect(followUp).toBeFocused();
  const restartedPlay = demoCard.getByRole('button', { name: 'Play', exact: true });
  await expect(restartedPlay).toHaveAttribute('aria-pressed', 'false');
  await page.setViewportSize({ width: 390, height: 600 });
  await followUp.fill('');
  await restartedPlay.click();
  await scrollTranscript(Number.MAX_SAFE_INTEGER);
  await expect(pinnedSession).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('simulation-pip-phone-dark.png'),
    animations: 'disabled',
  });
  await unpin.click();
  await expect(pinnedSession).toHaveCount(0);
  await scrollTranscript(0);

  await page.route('**/api/v2/shares/sim-fixture', (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Shared simulations',
        messages: [
          { id: 'share-user', role: 'user', rawText: 'Shared simulations.' },
          {
            id: 'share-reply',
            role: 'assistant',
            rawText: 'Three simulations.',
            toolCalls: [
              {
                id: 'shared-sim',
                name: 'render_intelligent_ui',
                status: 'completed',
                input: {
                  version: 1,
                  nodes: [physicsNode, { ...demoNode, program: fallbackParabola }, pendulumNode],
                },
              },
              {
                id: 'shared-edit',
                name: 'patch_intelligent_ui',
                status: 'completed',
                input: {
                  surfaceId: 'shared-sim',
                  revision: 0,
                  operations: [
                    { op: 'patch', nodeId: demoNode.id, props: { title: 'Shared parabola' } },
                  ],
                },
              },
              {
                id: 'failed-sim',
                name: 'render_intelligent_ui',
                status: 'failed',
                input: { version: 1, nodes: [{ ...demoNode, title: 'Failed simulation' }] },
              },
            ],
          },
        ],
      },
    }),
  );
  await page.goto('/a/sim-fixture');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const sharedPhysics = page.getByRole('region', { name: 'Projectile simulation', exact: true });
  await expect(
    sharedPhysics.getByRole('img', { name: 'Scientific scene', exact: true }),
  ).toBeVisible();
  const sharedDemo = page.getByRole('region', { name: 'Shared parabola', exact: true });
  await expect(page.getByRole('region', { name: 'Failed simulation', exact: true })).toHaveCount(0);
  // Shared pages scroll the document; activate the lazy plot before inspecting its rendered data.
  await sharedDemo.getByText('Gain curve', { exact: true }).scrollIntoViewIfNeeded();
  await expect(sharedDemo.getByRole('img', { name: 'Gain curve', exact: true })).toBeVisible();
  await expect(sharedDemo.getByRole('img', { name: 'Scalar field', exact: true })).toBeVisible();
  await expect(sharedDemo.getByRole('img', { name: 'Spatial field', exact: true })).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Pendulum simulation', exact: true }),
  ).toBeVisible();
  const sharedGain = sharedDemo.getByRole('slider', { name: 'Gain', exact: true });
  await sharedGain.press('ArrowRight');
  await expect(sharedGain).toHaveAttribute('aria-valuenow', '2');
  await expect(
    sharedDemo
      .getByText('Measured value', { exact: true })
      .locator('xpath=following-sibling::*[1]'),
  ).toHaveText('2');

  /* Shared transcripts scroll the window rather than the chat viewport. PiP
     follows that scroll in both directions, including the slow return across
     the header inset where an intersection notification alone is incomplete. */
  await sharedDemo.getByRole('button', { name: 'Play', exact: true }).click();
  await page.evaluate(() => {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
  });
  await expect(pinnedSession).toBeVisible();
  await expect(pinnedSession.getByRole('slider', { name: 'Gain', exact: true })).toBeHidden();
  await page.evaluate(async () => {
    for (let y = window.scrollY; y > 0; y -= 48) {
      window.scrollTo({ top: Math.max(0, y - 48), behavior: 'instant' });
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  });
  await expect(pinnedSession).toHaveCount(0);
  await expect(page.locator('[data-chat-footer]')).toHaveCount(0);
  await expect(sharedDemo.getByRole('textbox', { name: 'Gain exact value' })).toHaveValue('2');
  await page.screenshot({
    path: testInfo.outputPath('simulation-share-phone.png'),
    animations: 'disabled',
  });
  expect(errors).toEqual([]);
});

test('simulation timeline jumps to solver events and updates after parameter edits', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem(
      'mantine-color-scheme-value',
      localStorage.getItem('e2e-scheme') || 'light',
    );
  });
  const { errors } = await fixture(page);
  const program = {
    version: 1,
    diagnostics: true,
    parameters: [{ id: 'rise', label: 'Inflow', value: 2, min: 1, max: 3, step: 1, unit: 'm/s' }],
    dynamics: {
      method: 'rk45',
      initial: { level: 0 },
      derivatives: { level: 'rise' },
      duration: 2.1,
      step: 0.05,
      events: [{ expression: 'level-1.15', direction: 1, reset: { level: 0 } }],
    },
    views: [
      {
        kind: 'plot',
        label: 'Tank level',
        history: true,
        x: [0, 2.1],
        y: [0, 1.2],
        xLabel: 'Time (s)',
        yLabel: 'Level (m)',
        curves: [{ expression: 'level' }],
      },
      {
        kind: 'metrics',
        values: [{ label: 'Water level', expression: 'level', unit: 'm', digits: 3 }],
      },
      { kind: 'controls' },
    ],
    presets: [
      { label: 'Slow inflow', values: { rise: 1 } },
      { label: 'Fast inflow', values: { rise: 3 } },
    ],
  };
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Tank filling and draining',
        messages: [
          { id: 'tank-user', role: 'user', rawText: 'Show how the tank fills and drains.' },
          {
            id: 'tank-answer',
            role: 'assistant',
            rawText: 'The tank drains when the water reaches 1.15 m.',
            toolCalls: [{ id: 'tank-call', name: 'render_intelligent_ui', input: {} }],
            turnRuntime: {
              uiSurfaces: [
                {
                  id: 'tank-surface',
                  toolCallId: 'tank-call',
                  phase: 'committed',
                  nodes: [{ id: 'tank', type: 'demonstration', title: 'Tank cycle', program }],
                },
              ],
            },
          },
        ],
      },
    }),
  );

  await page.goto(`/chat/${richId}`);
  const card = page.getByRole('region', { name: 'Tank cycle' });
  const time = card.getByRole('slider', { name: 'Time', exact: true });
  const events = card.getByRole('button', { name: /Jump to event/ });
  const rate = card.getByRole('button', { name: /Playback speed/ });
  const level = card
    .getByText('Water level', { exact: true })
    .locator('xpath=following-sibling::*[1]');
  await events.click();
  await expect(page.getByRole('option')).toHaveCount(4);
  await page.keyboard.press('Escape');
  await time.press('ArrowRight');
  await expect(level).toHaveText('0.2 m');
  await chooseSelect(page, events, 'Event 1 · 0.575 s');
  await expect(time).toHaveAttribute('aria-valuetext', '0.575 / 2.10 s');
  await expect(level).toHaveText('0 m');
  await chooseSelect(page, rate, '0.5×');
  await expect(rate).toContainText('0.5×');

  const baseline = card.getByRole('button', { name: 'Set baseline', exact: true });
  const clearBaseline = card.getByRole('button', { name: 'Clear baseline', exact: true });
  await baseline.click();
  await card.getByRole('slider', { name: 'Inflow' }).press('ArrowLeft');
  await events.click();
  await expect(page.getByRole('option')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(level).toHaveText('0.575 m');
  await expect(card.getByText('Baseline: 0 m', { exact: true })).toBeVisible();
  await expect(card.getByText('Baseline: Inflow 2 m/s', { exact: true })).toBeVisible();
  await expect(card.getByText('Baseline', { exact: true })).toBeVisible();
  await card.screenshot({ path: testInfo.outputPath('simulation-comparison-desktop-light.png') });
  await chooseSelect(page, events, 'Event 1 · 1.15 s');
  await expect(time).toHaveAttribute('aria-valuetext', '1.15 / 2.10 s');
  await expect(level).toHaveText('0 m');
  await clearBaseline.click();
  await expect(card.getByText('Baseline', { exact: true })).toHaveCount(0);

  const exact = card.getByRole('textbox', { name: 'Inflow exact value' });
  await exact.fill('4');
  await exact.press('Enter');
  await expect(card.getByText('Enter a number from 1 to 3.')).toBeVisible();
  await expect(level).toHaveText('0 m');
  await exact.press('Escape');
  await expect(exact).toHaveValue('1');
  await exact.fill('1.2e0');
  await exact.press('Enter');
  await expect(exact).toHaveValue('1.2');
  await expect(level).toHaveText('0.23 m');
  const settingsSummary = card.getByText('Simulation settings', { exact: true });
  const settings = settingsSummary.locator('xpath=..');
  await settingsSummary.click();
  const sampling = card.getByRole('button', { name: /Curve sampling/ });
  await chooseSelect(page, sampling, '4×');
  await expect(sampling).toContainText('4×');
  await expect(card.getByText('rk45', { exact: true })).toBeVisible();
  await expect(card.getByText('Accepted steps', { exact: true })).toBeVisible();
  await chooseSelect(page, card.getByRole('button', { name: /Integration method/ }), 'SDIRK2');
  const step = card.getByRole('textbox', { name: 'Maximum step (s)' });
  await step.fill('0.000001');
  const applySolver = card.getByRole('button', { name: 'Apply solver settings' });
  await applySolver.click();
  await expect(card.getByRole('alert')).toContainText('10,000 nominal steps');
  await step.fill('0.04');
  await card.getByRole('textbox', { name: 'Relative tolerance' }).fill('1e-7');
  await card.getByRole('textbox', { name: 'Absolute tolerance' }).fill('1e-8');
  await applySolver.click();
  await expect(card.getByText('sdirk2', { exact: true })).toBeVisible();
  await card.getByRole('button', { name: 'Compare presets' }).click();
  await expect(card.getByText('Slow inflow (2)', { exact: true })).toBeVisible();
  await expect(card.getByText('Fast inflow (3)', { exact: true })).toBeVisible();
  await card.getByRole('button', { name: 'Use model defaults' }).click();
  await expect(card.getByText('rk45', { exact: true })).toBeVisible();
  await expect(card.getByText(/Slow inflow \(2\):.*SDIRK2.*rtol 1e-7/)).toBeVisible();
  await card.getByRole('button', { name: 'Remove Slow inflow (2)' }).click();
  await expect(card.getByText('Slow inflow (2)', { exact: true })).toHaveCount(0);
  await settings.screenshot({ path: testInfo.outputPath('simulation-settings-desktop-light.png') });

  const experimentSummary = card.getByText('Experiment tools', { exact: true });
  const experiment = experimentSummary.locator('xpath=..');
  await experimentSummary.click();
  await card.getByRole('button', { name: /^Scan at / }).click();
  const scanRows = experiment.getByRole('row');
  await expect(scanRows).toHaveCount(6);
  const originalScan = await scanRows.allTextContents();
  const scanDownload = page.waitForEvent('download');
  await experiment.getByRole('button', { name: 'Export scan CSV' }).click();
  const scanFile = readFileSync(await (await scanDownload).path(), 'utf8');
  expect(scanFile).toContain('"actual_time_s"');
  expect(scanFile.split('\r\n')).toHaveLength(6);
  const resultsDownload = page.waitForEvent('download');
  await experiment.getByRole('button', { name: 'Export results CSV' }).click();
  const results = readFileSync(await (await resultsDownload).path(), 'utf8');
  expect(results).toContain('"current","curve"');
  expect(results).toContain('"Fast inflow (3)","metric"');
  const saved = page.waitForEvent('download');
  await experiment.getByRole('button', { name: 'Save experiment' }).click();
  const snapshot = await (await saved).path();
  await exact.fill('2');
  await exact.press('Enter');
  await expect(exact).toHaveValue('2');
  await experiment.locator('input[type="file"]').setInputFiles(snapshot);
  await expect(exact).toHaveValue('1.2');
  await expect(card.getByText(/Fast inflow \(3\):.*SDIRK2/)).toBeVisible();
  await experimentSummary.click();
  await experiment.getByRole('button', { name: 'Repeat saved scan' }).click();
  await expect(scanRows).toHaveCount(6);
  expect(await scanRows.allTextContents()).toEqual(originalScan);
  await experiment
    .getByRole('grid')
    .screenshot({ path: testInfo.outputPath('parameter-scan-desktop-light.png') });

  await page.evaluate(() => localStorage.setItem('e2e-scheme', 'dark'));
  await page.setViewportSize({ width: 320, height: 760 });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await chooseSelect(page, events, 'Event 1 · 0.575 s');
  await expect(time).toHaveAttribute('aria-valuetext', '0.575 / 2.10 s');
  await baseline.click();
  await card.getByRole('slider', { name: 'Inflow' }).press('ArrowLeft');
  await expect(level).toHaveText('0.575 m');
  await expect(card.getByText('Baseline: 0 m', { exact: true })).toBeVisible();
  await settingsSummary.click();
  await expect(card.getByText('Solver statistics', { exact: true })).toBeVisible();
  await settings.screenshot({ path: testInfo.outputPath('simulation-settings-phone-dark.png') });
  await settingsSummary.click();
  await experimentSummary.click();
  await card.getByRole('button', { name: /^Scan at / }).click();
  await expect(scanRows).toHaveCount(6);
  await experiment
    .getByRole('grid')
    .screenshot({ path: testInfo.outputPath('parameter-scan-phone-dark.png') });
  expect(errors).toEqual([]);
});

test('2D parameter scans render a heatmap and reproduce across conversations', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    try {
      localStorage.setItem(
        'mantine-color-scheme-value',
        localStorage.getItem('e2e-scheme') || 'light',
      );
    } catch {
      /* Sandboxed frames may have no storage access. */
    }
  });
  const { errors } = await fixture(page);

  const oscillator = {
    version: 1,
    title: 'Tunable oscillator',
    diagnostics: true,
    parameters: [
      { id: 'k', label: 'Stiffness', value: 4, min: 1, max: 8, step: 0.5, unit: 'N/m' },
      { id: 'c', label: 'Damping', value: 0.4, min: 0, max: 5, step: 0.1, unit: 'N·s/m' },
    ],
    definitions: { energy: '0.5*v^2+0.5*k*q^2' },
    dynamics: {
      method: 'rk45',
      initial: { q: 1, v: 0 },
      derivatives: { q: 'v', v: '-k*q-c*v' },
      duration: 8,
      step: 0.05,
    },
    views: [
      {
        kind: 'plot',
        history: true,
        label: 'Displacement',
        x: [0, 8],
        y: [-1.05, 1.05],
        xLabel: 'Time (s)',
        yLabel: 'Displacement (m)',
        curves: [{ expression: 'q' }],
      },
      {
        kind: 'metrics',
        values: [
          { label: 'Mechanical energy', expression: 'energy', unit: 'J', digits: 3 },
          { label: 'Peak speed', expression: 'sqrt(2*energy)', unit: 'm/s', digits: 3 },
        ],
      },
      { kind: 'controls' },
    ],
  };
  const cooling = {
    version: 1,
    title: 'Cooling curve',
    parameters: [
      { id: 'k', label: 'Cooling rate', value: 0.05, min: 0.02, max: 0.2, step: 0.01, unit: '1/s' },
    ],
    dynamics: {
      method: 'rk45',
      initial: { temperature: 80 },
      derivatives: { temperature: '-k*(temperature-20)' },
      duration: 60,
      step: 0.25,
    },
    views: [
      {
        kind: 'plot',
        history: true,
        label: 'Cooling curve',
        x: [0, 60],
        y: [20, 80],
        xLabel: 'Time (s)',
        yLabel: 'Temperature (°C)',
        curves: [{ expression: 'temperature' }],
      },
      {
        kind: 'metrics',
        values: [{ label: 'Temperature', expression: 'temperature', unit: '°C' }],
      },
      { kind: 'controls' },
    ],
  };

  const session = (id: string, title: string, program: object, nodeTitle: string) => ({
    id,
    title,
    messages: [
      { id: `${id}-q`, role: 'user', rawText: `Show the ${nodeTitle} experiment.` },
      {
        id: `${id}-a`,
        role: 'assistant',
        rawText: `Adjust the controls on ${nodeTitle}.`,
        toolCalls: [{ id: `${id}-call`, name: 'render_intelligent_ui', input: {} }],
        turnRuntime: {
          uiSurfaces: [
            {
              id: `${id}-surface`,
              toolCallId: `${id}-call`,
              phase: 'committed',
              nodes: [{ id: `${id}-sim`, type: 'demonstration', title: nodeTitle, program }],
            },
          ],
        },
      },
    ],
  });
  await page.route('**/api/v2/sessions/scan-a-1111?*', (route) =>
    route.fulfill({
      json: session('scan-a-1111', 'Oscillator lab', oscillator, 'Tunable oscillator'),
    }),
  );
  await page.route('**/api/v2/sessions/scan-b-2222?*', (route) =>
    route.fulfill({ json: session('scan-b-2222', 'Second lab', oscillator, 'Tunable oscillator') }),
  );

  type StoredArtifact = {
    id: string;
    type: string;
    title: string;
    source: string;
    language: string;
    version: number;
    visibility: string;
    shareToken: string | null;
    createdAt: string;
    updatedAt: string;
  };
  const artifacts = new Map<string, StoredArtifact>();
  const tokens = new Map<string, string>();
  let artifactSequence = 0;
  const foreignExperiment = {
    version: 2,
    kind: 'socrates-experiment',
    source: { kind: 'demonstration', program: cooling },
    values: { k: 0.1 },
    time: 3,
    density: 1,
    comparisons: [],
  };
  artifacts.set('foreign-art', {
    id: 'foreign-art',
    type: 'socrates-experiment',
    title: 'Cooling experiment',
    source: JSON.stringify(foreignExperiment),
    language: 'json',
    version: 1,
    visibility: 'unlisted',
    shareToken: 'foreign-experiment-token',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  });
  tokens.set('foreign-experiment-token', 'foreign-art');

  await page.route(/\/api\/v2\/artifacts(?:\?.*)?$/, (route) => {
    const request = route.request();
    if (request.method() === 'POST') {
      const body = request.postDataJSON() as {
        type: string;
        title: string;
        source: string;
        language?: string;
      };
      artifactSequence += 1;
      const id = `exp-art-${artifactSequence}`;
      const row: StoredArtifact = {
        id,
        type: body.type,
        title: body.title,
        source: body.source,
        language: body.language ?? 'json',
        version: 1,
        visibility: 'private',
        shareToken: null,
        createdAt: '2026-12-25T00:00:00.000Z',
        updatedAt: '2026-12-25T00:00:00.000Z',
      };
      artifacts.set(id, row);
      return route.fulfill({ status: 201, json: row });
    }
    return route.fulfill({ json: { artifacts: [...artifacts.values()] } });
  });
  await page.route(/\/api\/v2\/artifacts\/[^/]+\/share$/, (route) => {
    const request = route.request();
    const segments = new URL(request.url()).pathname.split('/');
    const row = artifacts.get(decodeURIComponent(segments.at(-2)!));
    if (!row) return route.fulfill({ status: 404, json: { message: 'Artifact not found' } });
    if (request.method() === 'POST') {
      const body = request.postDataJSON() as { visibility?: string };
      row.shareToken = 'experiment-token-123456';
      row.visibility = body.visibility === 'public' ? 'public' : 'unlisted';
      tokens.set(row.shareToken, row.id);
      return route.fulfill({
        status: 201,
        json: { token: row.shareToken, url: `/a/${row.shareToken}`, visibility: row.visibility },
      });
    }
    if (request.method() === 'DELETE') {
      row.shareToken = null;
      row.visibility = 'private';
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 405, json: {} });
  });
  await page.route(/\/api\/v2\/artifacts\/[^/]+$/, (route) => {
    const request = route.request();
    const row = artifacts.get(
      decodeURIComponent(new URL(request.url()).pathname.split('/').at(-1)!),
    );
    if (!row) return route.fulfill({ status: 404, json: { message: 'Artifact not found' } });
    if (request.method() === 'PATCH') {
      const body = request.postDataJSON() as { title?: string; source?: string };
      if (body.title !== undefined) row.title = body.title;
      if (body.source !== undefined) {
        row.source = body.source;
        row.version += 1;
      }
      return route.fulfill({ json: row });
    }
    return route.fulfill({ json: row });
  });
  await page.route(/\/api\/v2\/public\/artifacts\/[^/]+$/, (route) => {
    const token = decodeURIComponent(new URL(route.request().url()).pathname.split('/').at(-1)!);
    const artifactId = tokens.get(token);
    const row = artifactId ? artifacts.get(artifactId) : undefined;
    if (!row || row.visibility === 'private')
      return route.fulfill({
        status: 404,
        json: { code: 'NOT_FOUND', message: 'Artifact not found' },
      });
    return route.fulfill({
      json: {
        kind: 'artifact',
        id: row.id,
        type: row.type,
        title: row.title,
        source: row.source,
        language: row.language,
        version: row.version,
        visibility: row.visibility,
        updatedAt: row.updatedAt,
      },
    });
  });

  await page.goto('/chat/scan-a-1111');
  const card = page.getByRole('region', { name: 'Tunable oscillator', exact: true });
  await expect(card).toBeVisible();
  const damping = card.getByRole('textbox', { name: 'Damping exact value' });
  await damping.fill('1.2');
  await damping.press('Enter');
  await expect(card.getByRole('textbox', { name: 'Damping exact value' })).toHaveValue('1.2');
  const time = card.getByRole('slider', { name: 'Time', exact: true });
  for (let index = 0; index < 10; index++) await time.press('ArrowRight');
  await expect(time).toHaveAttribute('aria-valuetext', '1.00 / 8.00 s');

  const toolsSummary = card.getByText('Experiment tools', { exact: true });
  await toolsSummary.click();
  const tools = toolsSummary.locator('xpath=..');
  const dimensions = tools.getByRole('radiogroup', { name: 'Scan dimensions' });
  await dimensions.getByRole('radio', { name: '2D heatmap' }).click();
  await expect(tools.getByRole('button', { name: 'Scan grid at 1 s' })).toBeVisible();
  await tools.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('parameter-scan-controls-desktop-light.png') });
  await tools.getByRole('button', { name: 'Scan grid at 1 s' }).click();

  const heatmap = tools.getByRole('group', { name: /Heatmap cells/ });
  await expect(heatmap.getByRole('button')).toHaveCount(25);
  const expectedLabel = await heatmap
    .locator('[data-xi="2"][data-yi="1"]')
    .getAttribute('aria-label');
  expect(expectedLabel).toMatch(/Mechanical energy: [\d.]+ J/);
  const selected = heatmap.locator('[data-selected="true"]');
  await expect(selected).toHaveAttribute('data-xi', '2');
  await expect(selected).toHaveAttribute('data-yi', '1');
  await selected.focus();
  await page.keyboard.press('ArrowRight');
  await expect(heatmap.locator('[data-selected="true"]')).toHaveAttribute('data-xi', '3');
  await page.keyboard.press('ArrowUp');
  await expect(heatmap.locator('[data-selected="true"]')).toHaveAttribute('data-yi', '2');
  const readout = tools.locator('[data-heat-readout]');
  await expect(readout).toContainText('6.25');
  await expect(readout).toContainText('2.5');

  await tools.getByText('Value table', { exact: true }).click();
  const table = tools.getByRole('grid');
  await expect(table.getByRole('row')).toHaveCount(6);
  await expect(table.getByRole('columnheader')).toHaveCount(6);
  await expect(table.getByRole('row').nth(5).getByRole('rowheader').first()).not.toHaveText('—');
  await tools.getByText('Value table', { exact: true }).click();
  await tools.locator('figure').screenshot({
    path: testInfo.outputPath('parameter-scan-heatmap-desktop-light.png'),
  });

  const scanDownload = page.waitForEvent('download');
  await tools.getByRole('button', { name: 'Export scan CSV' }).click();
  const scanCsv = readFileSync(await (await scanDownload).path(), 'utf8');
  expect(scanCsv).toContain('"x_parameter","x_value","y_parameter","y_value"');
  expect(scanCsv.split('\r\n')).toHaveLength(26);

  const savedDownload = page.waitForEvent('download');
  await tools.getByRole('button', { name: 'Save experiment', exact: true }).click();
  const savedSnapshot = JSON.parse(readFileSync(await (await savedDownload).path(), 'utf8'));
  expect(savedSnapshot).toMatchObject({ version: 2, scanMode: '2d' });
  expect(savedSnapshot.scan2d.config).toMatchObject({
    xParameter: 'k',
    yParameter: 'c',
    xCount: 5,
    yCount: 5,
  });
  expect(savedSnapshot.values.c).toBeCloseTo(1.2, 8);

  await tools.getByRole('button', { name: 'Save to Library' }).click();
  await expect(tools.getByText('Saved to Library.', { exact: true })).toBeVisible();
  await expect(tools.getByRole('button', { name: 'Update in Library' })).toBeVisible();
  await tools.getByRole('button', { name: 'Copy share link' }).click();
  const openShare = tools.getByRole('link', { name: 'Open share page' });
  await expect(openShare).toHaveAttribute('href', '/a/experiment-token-123456');
  await expect(tools.getByText('Share link ready to paste.', { exact: true })).toBeVisible();
  const shareHref = (await openShare.getAttribute('href'))!;
  await tools.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('experiment-tools-desktop-light.png') });

  await page.goto('/chat/scan-b-2222');
  const secondCard = page.getByRole('region', { name: 'Tunable oscillator', exact: true });
  await expect(secondCard).toBeVisible();
  await expect(secondCard.getByRole('textbox', { name: 'Damping exact value' })).toHaveValue('0.4');
  const secondSummary = secondCard.getByText('Experiment tools', { exact: true });
  await secondSummary.click();
  const secondTools = secondSummary.locator('xpath=..');
  await secondTools
    .getByRole('textbox', { name: 'Experiment link or JSON' })
    .fill(`https://socrates.example${shareHref}`);
  await secondTools.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(secondCard.getByRole('textbox', { name: 'Damping exact value' })).toHaveValue('1.2');
  const restoredSummary = secondCard.getByText('Experiment tools', { exact: true });
  await restoredSummary.click();
  const restoredTools = restoredSummary.locator('xpath=..');
  const restoredDimensions = restoredTools.getByRole('radiogroup', { name: 'Scan dimensions' });
  await expect(restoredDimensions.getByRole('radio', { name: '2D heatmap' })).toBeChecked();
  await restoredTools.getByRole('button', { name: 'Repeat saved scan' }).click();
  const restoredHeatmap = restoredTools.getByRole('group', { name: /Heatmap cells/ });
  await expect(restoredHeatmap.getByRole('button')).toHaveCount(25);
  await expect(restoredHeatmap.locator('[data-xi="2"][data-yi="1"]')).toHaveAttribute(
    'aria-label',
    expectedLabel!,
  );

  await restoredTools
    .getByRole('textbox', { name: 'Experiment link or JSON' })
    .fill('https://socrates.example/a/foreign-experiment-token');
  await restoredTools.getByRole('button', { name: 'Import', exact: true }).click();
  const imported = page.getByRole('dialog', { name: 'Imported experiment' });
  await expect(imported).toBeVisible();
  await expect(
    imported.getByRole('region', { name: 'Cooling experiment', exact: true }),
  ).toBeVisible();
  await expect(imported.getByRole('textbox', { name: 'Cooling rate exact value' })).toHaveValue(
    '0.1',
  );
  await imported.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(imported).toHaveCount(0);

  await page.goto(shareHref);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Tunable oscillator experiment' }),
  ).toBeVisible();
  const sharedCard = page.getByRole('region', { name: 'Tunable oscillator', exact: true });
  await expect(sharedCard).toBeVisible();
  await expect(sharedCard.getByRole('textbox', { name: 'Damping exact value' })).toHaveValue('1.2');
  const sharedSummary = sharedCard.getByText('Experiment tools', { exact: true });
  await sharedSummary.click();
  const sharedTools = sharedSummary.locator('xpath=..');
  await expect(sharedTools.getByRole('button', { name: 'Save to Library' })).toHaveCount(0);
  await expect(sharedTools.getByRole('button', { name: 'Copy share link' })).toHaveCount(0);
  await expect(
    sharedTools.getByRole('radiogroup', { name: 'Scan dimensions' }).getByRole('radio', {
      name: '2D heatmap',
    }),
  ).toBeChecked();
  await sharedTools.getByRole('button', { name: 'Repeat saved scan' }).click();
  await expect(
    sharedTools.getByRole('group', { name: /Heatmap cells/ }).getByRole('button'),
  ).toHaveCount(25);

  await page.evaluate(() => localStorage.setItem('e2e-scheme', 'dark'));
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto('/chat/scan-a-1111');
  const phoneCard = page.getByRole('region', { name: 'Tunable oscillator', exact: true });
  await expect(phoneCard).toBeVisible();
  const phoneTime = phoneCard.getByRole('slider', { name: 'Time', exact: true });
  for (let index = 0; index < 10; index++) await phoneTime.press('ArrowRight');
  const phoneSummary = phoneCard.getByText('Experiment tools', { exact: true });
  await phoneSummary.click();
  const phoneTools = phoneSummary.locator('xpath=..');
  await phoneTools
    .getByRole('radiogroup', { name: 'Scan dimensions' })
    .getByRole('radio', { name: '2D heatmap' })
    .click();
  await phoneTools.scrollIntoViewIfNeeded();
  await page.mouse.move(2, 2);
  await page.screenshot({ path: testInfo.outputPath('parameter-scan-controls-phone-dark.png') });
  await phoneTools.getByRole('button', { name: 'Scan grid at 1 s' }).click();
  await expect(
    phoneTools.getByRole('group', { name: /Heatmap cells/ }).getByRole('button'),
  ).toHaveCount(25);
  await page.mouse.move(2, 2);
  await phoneTools.locator('figure').scrollIntoViewIfNeeded();
  await phoneTools.locator('figure').screenshot({
    path: testInfo.outputPath('parameter-scan-heatmap-phone-dark.png'),
  });
  const pageOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(pageOverflow).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
});

test('scientific plots preserve signed parameters, fine steps and discrete samples', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    try {
      localStorage.setItem(
        'mantine-color-scheme-value',
        localStorage.getItem('e2e-color-scheme') || 'light',
      );
    } catch {
      /* Frames may have no storage access. */
    }
  });
  const { errors } = await fixture(page);

  /* {a} resolves against panel state — in a formula field a negative bound
     must substitute parenthesised so `{a}^2+x` stays `(-2)^2+x`, while the
     plain label `a={a}` keeps its authored shape. */
  const panelNode = {
    id: 'science-panel',
    type: 'panel',
    title: 'Signed coefficient',
    state: { a: -2 },
  };
  const functionNode = {
    id: 'science-function',
    type: 'visualization',
    parent: 'science-panel',
    title: 'Signed function',
    template: 'function',
    payload: {
      functions: [{ expression: '{a}^2+x', domain: [1000, 1001], label: 'a={a}' }],
      xLabel: 'x',
      yLabel: 'y',
    },
  };
  const sliderNode = {
    id: 'science-slider',
    type: 'slider',
    parent: 'science-panel',
    bind: 'a',
    label: 'Coefficient a',
    min: -3,
    max: 3,
    step: 1,
  };
  const stemProgram = {
    version: 1,
    parameters: [{ id: 'gain', label: 'Gain', min: 1e-7, max: 9e-7, step: 1e-7, value: 2e-7 }],
    views: [
      {
        kind: 'plot',
        label: 'Stem samples',
        x: [0, 256],
        y: [0, 2.2],
        curves: [
          {
            expression: '1.1+cos(pi*x/8)',
            interpolation: 'stem',
            samples: 257,
            label: 'Amplitude',
          },
        ],
      },
      {
        kind: 'metrics',
        values: [
          {
            label: '增益 Gain across the 负载 load with an intentionally long mixed label',
            expression: 'gain',
            unit: 'V',
          },
        ],
      },
      { kind: 'controls' },
    ],
  };
  const demoNode = {
    id: 'science-demo',
    type: 'demonstration',
    title: 'Discrete gain samples',
    program: stemProgram,
  };
  const messages = [
    {
      id: 'science-user',
      role: 'user',
      rawText: 'Plot a linear function with a signed parameter and a stem plot.',
    },
    {
      id: 'science-reply',
      role: 'assistant',
      rawText: 'A bound function and a discrete demonstration follow.',
      toolCalls: [{ id: 'science-call', name: 'render_intelligent_ui', input: {} }],
      turnRuntime: {
        uiSurfaces: [
          {
            id: 'science-surface',
            toolCallId: 'science-call',
            phase: 'committed',
            nodes: [panelNode, functionNode, sliderNode, demoNode],
          },
        ],
      },
    },
  ];
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({ json: { id: richId, title: 'Scientific plots', messages } }),
  );
  await page.goto(`/chat/${richId}`);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  await expect(page.getByText('Signed coefficient', { exact: true })).toBeVisible();
  const chart = page.getByRole('region', { name: 'Signed function', exact: true });
  await expect(chart).toBeVisible();
  await expect(chart.locator('[role="img"] svg')).toBeVisible();
  const coefSlider = page.getByRole('slider', { name: 'Coefficient a' });
  await expect(coefSlider).toHaveAttribute('aria-valuenow', '-2');
  await expect(coefSlider).toHaveAttribute('aria-valuetext', '-2');

  /* Inline evaluate-at-x: the entered value is evaluated exactly, and it
     keeps tracking the bound coefficient after slider moves and view
     toggles — no retyping. */
  const evaluate = chart.getByLabel('Evaluate at x');
  await evaluate.fill('1000.125');
  await expect(chart.getByText('1004.125', { exact: true })).toBeVisible();

  const stage = chart.locator('[aria-keyshortcuts="Shift+F10"]');
  await stage.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Data', exact: true }).click();
  const dataTable = page.getByRole('grid', { name: 'Figure data' });
  await expect(dataTable).toBeVisible();
  const firstRow = dataTable.getByRole('row').nth(1);
  /* (-2)^2 + 1000 = 1004: a raw substitution would read -(2^2)+1000 = 996. */
  await expect(firstRow).toContainText('a=-2');
  await expect(firstRow).toContainText('1004');
  await coefSlider.press('ArrowRight');
  await expect(coefSlider).toHaveAttribute('aria-valuenow', '-1');
  await expect(coefSlider).toHaveAttribute('aria-valuetext', '-1');
  await expect(dataTable.getByRole('row').nth(1)).toContainText('a=-1');
  await expect(dataTable.getByRole('row').nth(1)).toContainText('1001');
  /* The draft survives the data-table view; the value re-evaluates. */
  await expect(evaluate).toHaveValue('1000.125');

  /* Back to the chart view: the same draft now reads under the new bound
     without retyping. */
  await stage.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Show chart' }).click();
  await expect(dataTable).toBeHidden();
  await expect(chart.locator('[role="img"] svg')).toBeVisible();
  await expect(evaluate).toHaveValue('1000.125');
  await expect(chart.getByText('1001.125', { exact: true })).toBeVisible();

  /* Feedback states: outside the authored domain, then not a number, then
     Escape restores the hint. */
  await evaluate.fill('999');
  await expect(chart.getByText('Outside domain', { exact: true })).toBeVisible();
  await evaluate.fill('1e');
  await expect(chart.getByText('Enter a valid number', { exact: true })).toBeVisible();
  await evaluate.press('Escape');
  await expect(evaluate).toHaveValue('');
  await expect(chart.getByText('Or tap the plot', { exact: true })).toBeVisible();
  const chartImage = chart.locator('[role="img"]');
  const imageBox = (await chartImage.boundingBox())!;
  await page.mouse.click(imageBox.x + imageBox.width / 2, imageBox.y + imageBox.height / 2);
  const tapped = Number(await evaluate.inputValue());
  expect(tapped).toBeGreaterThan(1000);
  expect(tapped).toBeLessThan(1001);
  await evaluate.fill('1000.125');
  await expect(chart.getByText('1001.125', { exact: true })).toBeVisible();

  const demoCard = page.getByRole('region', { name: 'Discrete gain samples', exact: true });
  await expect(demoCard).toBeVisible();
  const stems = demoCard.getByRole('img', { name: 'Stem samples', exact: true });
  await expect(stems).toBeVisible();
  const stemSvg = stems.locator('svg');
  await expect(stemSvg).toBeVisible();
  /* All 257 authored samples render as stems: the single ECharts line path
     carries one move-to per stem, so the M commands in the richest path
     must reach 257 (the old cap silently dropped the whole curve). */
  const stemSegments = await stemSvg.evaluate((svg) =>
    Math.max(
      ...Array.from(svg.querySelectorAll('path')).map(
        (path) => (path.getAttribute('d') || '').match(/M/g)?.length ?? 0,
      ),
    ),
  );
  expect(stemSegments).toBeGreaterThanOrEqual(257);
  await expect(demoCard.getByRole('note')).toHaveCount(0);
  const gain = demoCard.getByRole('slider', { name: 'Gain', exact: true });
  await expect(gain).toHaveAttribute('aria-valuenow', '2e-7');
  await expect(gain).toHaveAttribute('aria-valuetext', '2e-7');
  await gain.press('ArrowRight');
  await expect(gain).toHaveAttribute('aria-valuenow', '3e-7');
  await expect(gain).toHaveAttribute('aria-valuetext', '3e-7');
  const metricLabel = demoCard.getByText(
    '增益 Gain across the 负载 load with an intentionally long mixed label',
    { exact: true },
  );
  await expect(metricLabel).toBeVisible();
  const metricValue = metricLabel.locator('xpath=following-sibling::*[1]');
  await expect(metricValue).toContainText('3e-7');
  await expect(metricValue).toContainText('V');
  /* The long mixed label wraps inside the card instead of overflowing it. */
  const cardBox = (await demoCard.boundingBox())!;
  const metricBox = (await metricLabel.boundingBox())!;
  expect(metricBox.x + metricBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width + 1);

  /* Keyboard point inspection walks the real stem tips: ordinals count the
     257 tips, never the baseline/gap triplet rows. The host carries ECharts'
     img role (it stamps its own role on the element) but stays focusable. */
  const stemStage = stems;
  await stemStage.focus();
  await stemStage.press('Home');
  await expect(
    demoCard.getByText('Amplitude · 1 / 257 · x: 0 · y: 2.1', { exact: true }),
  ).toBeVisible();
  await stemStage.press('ArrowRight');
  await expect(
    demoCard.getByText('Amplitude · 2 / 257 · x: 1 · y: 2.02388', { exact: true }),
  ).toBeVisible();
  await stemStage.press('End');
  await expect(
    demoCard.getByText('Amplitude · 257 / 257 · x: 256 · y: 2.1', { exact: true }),
  ).toBeVisible();
  await stemStage.press('Escape');
  await expect(demoCard.getByText(/· 257 \/ 257/)).toHaveCount(0);

  /* Tap-to-inspect: a click inside the grid selects the nearest real stem
     tip — never a baseline vertex — and a second tap clears it. A new
     simulation frame must drop any stale selection, not re-announce it. */
  await stems.scrollIntoViewIfNeeded();
  const stemBox = (await stems.boundingBox())!;
  const tapPoint = { x: stemBox.width / 2, y: stemBox.height / 2 };
  const selectedRow = demoCard.getByText(/Amplitude · \d+ \/ 257 · x: \d+ · y: /);
  await stems.click({ position: tapPoint });
  await expect(selectedRow).toBeVisible();
  await stems.click({ position: tapPoint });
  await expect(selectedRow).toHaveCount(0);
  await stems.click({ position: tapPoint });
  await expect(selectedRow).toBeVisible();
  await gain.press('ArrowLeft');
  await expect(gain).toHaveAttribute('aria-valuenow', '2e-7');
  await expect(selectedRow).toHaveCount(0);

  /* Capture both figures on desktop and phone, in both themes, plus a 320px
     reduced-motion pass — the overflow stress case for the long metric
     label and the 1e-7 slider ticks. */
  const shots: Array<{ w: number; h: number; scheme: 'light' | 'dark'; reduce?: boolean }> = [
    { w: 1440, h: 900, scheme: 'light' },
    { w: 1440, h: 900, scheme: 'dark' },
    { w: 390, h: 844, scheme: 'light' },
    { w: 390, h: 844, scheme: 'dark' },
    { w: 320, h: 700, scheme: 'light', reduce: true },
  ];
  for (const shot of shots) {
    await page.evaluate((scheme) => localStorage.setItem('e2e-color-scheme', scheme), shot.scheme);
    await page.emulateMedia({
      colorScheme: shot.scheme,
      reducedMotion: shot.reduce ? 'reduce' : 'no-preference',
    });
    await page.setViewportSize({ width: shot.w, height: shot.h });
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', shot.scheme);
    await chart.locator('[role="img"] svg').waitFor();
    await stemSvg.waitFor();
    /* The [1000,1001] domain must keep both endpoint ticks readable at
       every width — narrow phones previously dropped both. */
    const fnSvg = chart.locator('[role="img"] svg');
    await expect(fnSvg.getByText('1000', { exact: true })).toBeVisible();
    await expect(fnSvg.getByText('1001', { exact: true })).toBeVisible();
    /* A filled readout and a selected stem tip stay in frame for the shots;
       the reload restored the a=-2 default so (-2)^2+x reads 1004.125. */
    await evaluate.fill('1000.125');
    await expect(chart.getByText('1004.125', { exact: true })).toBeVisible();
    await stemStage.focus();
    await stemStage.press('Home');
    await expect(demoCard.getByText(/Amplitude · 1 \/ 257/)).toBeVisible();
    const name = `${shot.w}x${shot.h}-${shot.scheme}${shot.reduce ? '-rm' : ''}`;
    await chart.screenshot({
      path: testInfo.outputPath(`scientific-function-${name}.png`),
      animations: 'disabled',
    });
    await demoCard.screenshot({
      path: testInfo.outputPath(`scientific-demo-${name}.png`),
      animations: 'disabled',
    });
  }
  const narrowCard = (await demoCard.boundingBox())!;
  const narrowMetric = (await metricLabel.boundingBox())!;
  expect(narrowMetric.x + narrowMetric.width).toBeLessThanOrEqual(
    narrowCard.x + narrowCard.width + 1,
  );
  expect(errors).toEqual([]);
});

test('committed cards stay inline when edited', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const { errors } = await fixture(page);
  await page.addInitScript(() => {
    const fetchPage = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (!String(input).endsWith('/api/v2/chat/stream')) return fetchPage(input, init);
      const encoder = new TextEncoder();
      const event = (name: string, value: unknown) =>
        encoder.encode(`event: ${name}\ndata: ${JSON.stringify(value)}\n\n`);
      const runtimeEvent = (seq: number, value: Record<string, unknown>) =>
        event('turn_event', {
          version: 1,
          turnId: 'motion-fixture-turn',
          at: 1,
          seq,
          ...value,
        });
      return Promise.resolve(
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              // A later visual call can stream before the whole batch is announced.
              const first = { id: 'first-surface-call', name: 'render_intelligent_ui' };
              const read = { id: 'read', name: 'web_fetch' };
              controller.enqueue(event('tool_call_delta', { ...first, arguments: '{"nodes":[' }));
              controller.enqueue(
                event('tool_use', [
                  { ...read, input: { url: 'https://example.test/guide' } },
                  { ...first, input: {} },
                  { id: 'second-surface-call', name: 'render_intelligent_ui', input: {} },
                ]),
              );
              controller.enqueue(event('tool_result', { ...read, ok: true, status: 'completed' }));
              window.addEventListener(
                'fixture-surfaces-commit',
                () => {
                  controller.enqueue(
                    runtimeEvent(1, {
                      type: 'ui.begin',
                      surfaceId: 'first-surface',
                      toolCallId: 'first-surface-call',
                      textOffset: 0,
                    }),
                  );
                  controller.enqueue(
                    runtimeEvent(2, {
                      type: 'ui.commit',
                      surfaceId: 'first-surface',
                      nodes: [
                        {
                          id: 'flash',
                          type: 'learning',
                          kind: 'flashcard',
                          front: 'Question on the front',
                          back: 'Answer on the back',
                        },
                        {
                          id: 'legacy-chart',
                          type: 'chart',
                          kind: 'line',
                          title: 'Temperature over time',
                          points: [
                            { label: 'Morning', value: -2 },
                            { label: 'Evening', value: 6 },
                          ],
                        },
                        {
                          id: 'wiring',
                          type: 'visualization',
                          template: 'svg_illustration',
                          title: 'Delta and star wiring',
                          payload: {
                            source:
                              '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 160" width="180" height="90"><path d="M20 120H140L80 30Z M200 120L260 85L310 120 M260 85V30" stroke="currentColor" stroke-width="4" fill="none"/></svg>',
                          },
                        },
                        {
                          id: 'counter',
                          type: 'visualization',
                          template: 'interactive_simulation',
                          title: 'Ready counter',
                          payload: {
                            source:
                              '<output id="count">Starting</output><script>addEventListener("load", () => { document.getElementById("count").textContent = "Ready"; });</script>',
                          },
                        },
                      ],
                    }),
                  );
                  controller.enqueue(
                    runtimeEvent(3, {
                      type: 'ui.begin',
                      surfaceId: 'second-surface',
                      toolCallId: 'second-surface-call',
                      textOffset: 0,
                    }),
                  );
                  controller.enqueue(
                    runtimeEvent(4, {
                      type: 'ui.commit',
                      surfaceId: 'second-surface',
                      nodes: [
                        { id: 'second-note', type: 'panel', title: 'Second result' },
                        {
                          id: 'second-flash',
                          type: 'learning',
                          kind: 'flashcard',
                          front: 'Second question',
                          back: 'Second answer',
                        },
                      ],
                    }),
                  );
                },
                { once: true },
              );
              window.addEventListener(
                'fixture-surfaces-edit',
                () => {
                  const edit = { id: 'edit-note', name: 'patch_intelligent_ui' };
                  const operations = [
                    { op: 'patch', nodeId: 'second-note', props: { title: 'Updated result' } },
                  ];
                  controller.enqueue(
                    event('tool_use', [
                      { ...edit, input: { surfaceId: 'second-surface', revision: 0, operations } },
                    ]),
                  );
                  controller.enqueue(
                    runtimeEvent(5, {
                      type: 'ui.edit',
                      surfaceId: 'second-surface',
                      baseRevision: 0,
                      operations,
                    }),
                  );
                  controller.enqueue(
                    event('tool_result', {
                      ...edit,
                      ok: true,
                      status: 'completed',
                      output: 'Updated surface second-surface; revision 1. Nodes: second-note',
                    }),
                  );
                },
                { once: true },
              );
              window.addEventListener(
                'fixture-surfaces-finish',
                () => {
                  controller.enqueue(encoder.encode('data: [DONE]\n\n'));
                  controller.close();
                },
                { once: true },
              );
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
      );
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Temporary chat' }).click();
  const composer = page.getByRole('textbox', { name: 'Ask anything' });
  await composer.fill('Show interactive results.');
  await composer.press('Enter');
  const reply = page.locator('[data-author="assistant"]').last();
  await expect(reply.getByText('Creating interactive view', { exact: true }).first()).toBeVisible();
  await expect(reply.getByRole('button', { name: 'Creating interactive view', exact: true })).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-surfaces-commit')));
  await expect(reply.getByText('Created interactive view', { exact: true })).toHaveCount(0);
  await expect(reply.getByText('Question on the front')).toBeVisible();
  await expect(reply.getByText('Second result')).toBeVisible();
  const chart = reply.getByRole('region', { name: 'Temperature over time' });
  await chart.scrollIntoViewIfNeeded();
  await expect(chart.locator('svg')).toBeVisible();
  await expect(chart.getByText('Morning', { exact: true })).toBeVisible();
  await expect(chart.getByText('Evening', { exact: true })).toBeVisible();
  const wiring = reply.getByRole('region', { name: 'Delta and star wiring' });
  const inlineWiring = wiring
    .frameLocator('iframe')
    .getByRole('img', { name: 'Delta and star wiring' });
  await expect(inlineWiring).toBeVisible();
  const inlineWidth = (await inlineWiring.boundingBox())!.width;
  expect(inlineWidth).toBeGreaterThan(180);
  await expect(wiring.getByRole('button', { name: 'Expand figure' })).toHaveCount(0);
  await expect(wiring.getByRole('button')).toHaveCount(0);
  await expect(wiring.locator('iframe')).toHaveCount(1);
  const counter = reply.getByRole('region', { name: 'Ready counter' });
  await expect(counter.locator('iframe')).toBeVisible();
  await expect(counter.frameLocator('iframe').locator('output')).toHaveText('Ready');
  await reply.getByRole('button', { name: 'Turn the card' }).nth(1).click();
  await expect(reply.getByText('Second answer')).toBeVisible();
  await expect(reply.getByRole('button', { name: 'Back to question' }).first()).toBeFocused();
  await reply.getByRole('button', { name: 'Turn the card' }).first().click();
  await expect(reply.getByText('Answer on the back')).toBeVisible();
  await expect(reply.getByRole('button', { name: 'Back to question' }).first()).toBeFocused();
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-surfaces-edit')));
  await expect(reply.getByText('Updated result', { exact: true })).toBeVisible();
  await expect(reply.getByText('Second result')).toHaveCount(0);
  await expect(reply.getByText('Answer on the back')).toBeVisible();
  await expect(reply.getByText('Second answer')).toBeVisible();
  await expect(reply.getByRole('button', { name: 'Back to question' }).first()).toBeFocused();
  await expect(reply.getByText('Updated interactive view', { exact: true })).toHaveCount(0);
  await expect(reply.getByRole('button', { name: 'Updated interactive view' })).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-surfaces-finish')));
  await expect(page.getByRole('button', { name: 'Stop generating' })).toHaveCount(0);
  await expect(reply.getByText('Answer on the back')).toBeVisible();
  expect(errors).toEqual([]);
});

test('geometry SVGs preserve equal units and scope each arrow to its own figure', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { errors } = await fixture(page);
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Geometry',
        messages: [
          { id: 'geometry-user', role: 'user', rawText: 'Draw two geometric constructions.' },
          {
            id: 'geometry-reply',
            role: 'assistant',
            rawText: 'Here are the constructions.',
            toolCalls: [
              ...[1, 2].map((index) => ({
                id: `construction-${index}`,
                name: 'render_visualization',
                input: {
                  template: 'math_construction',
                  title: `Construction ${index}`,
                  payload: {
                    commands: [
                      'A=(0,0)',
                      'B=(1,1)',
                      'C=(8,0)',
                      'v=Vector(A,B)',
                      'Segment(A,C)',
                      'Circle(C,2)',
                      'l=Line(A,C)',
                      'p=PerpendicularLine(B,l)',
                      'X=Intersect(l,p)',
                      'Y=Translate(X,v)',
                      'f(x)=sin(x)',
                    ],
                  },
                },
              })),
              {
                id: 'board',
                name: 'render_visualization',
                input: {
                  template: 'whiteboard',
                  title: 'Workshop board',
                  payload: { items: [{ label: 'Question' }] },
                },
              },
            ],
          },
        ],
      },
    }),
  );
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
    const circle = await figure
      .locator('circle[r]:not(g circle)')
      .evaluate((element: SVGCircleElement) => ({
        right: element.cx.baseVal.value + element.r.baseVal.value,
        limit: element.ownerSVGElement!.viewBox.baseVal.width,
      }));
    expect(circle.right).toBeLessThan(circle.limit);
  }
  expect(arrowIds.size).toBe(2);
  await expect(
    page
      .getByRole('region', { name: 'Construction 1' })
      .getByText('Construction 1', { exact: true }),
  ).toBeVisible();
  const firstFigure = page.getByRole('img', { name: 'Construction 1' });
  const firstRegion = page.getByRole('region', { name: 'Construction 1' });
  await expect(firstFigure.locator('text').filter({ hasText: /^X$/ })).toBeVisible();
  await expect(firstFigure.locator('text').filter({ hasText: /^Y$/ })).toBeVisible();
  await expect(firstFigure.locator('path[data-geo-curve]')).toHaveCount(1);
  await expect(firstRegion).not.toContainText('Not drawn');
  const pointCenter = async (label: string) =>
    firstFigure
      .locator('text')
      .filter({ hasText: new RegExp(`^${label}$`) })
      .locator('xpath=..')
      .locator('circle')
      .first()
      .evaluate((element: SVGCircleElement) => ({
        cx: element.cx.baseVal.value,
        cy: element.cy.baseVal.value,
      }));
  const [pointA, pointB, pointX] = [
    await pointCenter('A'),
    await pointCenter('B'),
    await pointCenter('X'),
  ];
  expect(pointX.cy).toBeCloseTo(pointA.cy);
  expect(pointX.cx).toBeCloseTo(pointB.cx);
  await firstRegion.getByText('Point coordinates', { exact: true }).click();
  await firstRegion.getByLabel('B x', { exact: true }).fill('3');
  await expect.poll(async () => (await pointCenter('X')).cx).toBeGreaterThan(pointX.cx);
  await page.screenshot({
    path: testInfo.outputPath('geometry-phone.png'),
    animations: 'disabled',
  });
  await expect(page.getByRole('textbox', { name: 'Note 1', exact: true })).toHaveValue('Question');
  const addNote = page.getByRole('button', { name: 'Add note', exact: true });
  await expect(addNote).not.toHaveAttribute('aria-haspopup');
  await addNote.click();
  const note = page.getByRole('textbox', { name: 'Note 2', exact: true });
  await expect(note).toBeVisible();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await note.fill('Evidence');
  await expect(note).toHaveValue('Evidence');
  await page.getByRole('button', { name: 'Remove Note 2', exact: true }).click();
  await expect(note).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('committed views stay with their own reply across replay, even with repeated call IDs', async ({
  page,
}) => {
  const { errors } = await fixture(page);
  const view = (title: string, phase = 'committed') => ({
    id: title,
    toolCallId: 'call_0',
    phase,
    nodes: [{ id: 'node', type: 'panel', title }],
  });
  const calls = [{ id: 'call_0', name: 'render_intelligent_ui', ok: true }];
  const messages = ['First', 'Second', 'Recovered', 'Aborted'].flatMap((title, index) => [
    { id: 'prompt-' + index, role: 'user', rawText: title },
    {
      id: 'reply-' + index,
      role: 'assistant',
      rawText: 'Result ' + index,
      toolCalls: index < 2 ? calls : [],
      turnRuntime: {
        uiSurfaces:
          index === 3
            ? [view('Aborted panel', 'aborted'), view('Failed panel', 'failed')]
            : index === 2
              ? [view('Recovered panel'), { ...view('Next panel'), toolCallId: 'call_1' }]
              : [view(title + ' panel')],
      },
    },
  ]);
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({ json: { id: richId, title: 'Restored views', messages } }),
  );
  await page.goto(`/chat/${richId}`);
  const replies = page.locator('[data-author="assistant"]');
  const checkReplay = async () => {
    await expect(replies.nth(0).getByText('First panel', { exact: true })).toBeVisible();
    await expect(replies.nth(1).getByText('Second panel', { exact: true })).toBeVisible();
    await expect(replies.nth(2).getByText(/^(Recovered|Next) panel$/)).toHaveText([
      'Recovered panel',
      'Next panel',
    ]);
    await expect(replies.nth(3)).not.toContainText(/Aborted panel|Failed panel|View activity/);
  };
  await checkReplay();
  await page.reload();
  await checkReplay();
  expect(errors).toEqual([]);
});

test('generated site previews return focus to their preview action', async ({ page }) => {
  const { errors } = await fixture(page);
  const artifactId = '7d3f9915-3097-4bf4-8d7c-b28a224f6101';
  await page.route('**/api/v2/chat/stream', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body:
        [
          `data: ${JSON.stringify({ delta: 'Created the site.' })}`,
          `event: tool_use\ndata: ${JSON.stringify([{ id: 'site-call', name: 'create_site', input: { title: 'Product tour', source: '<html></html>' } }])}`,
          `event: tool_result\ndata: ${JSON.stringify({
            id: 'site-call',
            ok: true,
            status: 'completed',
            output: JSON.stringify({ id: artifactId, title: 'Product tour' }),
          })}`,
          'data: [DONE]',
        ].join('\n\n') + '\n\n',
    }),
  );
  await page.route(`**/api/v2/artifacts/${artifactId}`, (route) =>
    route.fulfill({
      json: {
        id: artifactId,
        type: 'site',
        title: 'Product tour',
        language: 'html',
        source:
          '<!doctype html><html><head><title>Product tour</title></head><body><h1>Product tour</h1><button>Tour action</button></body></html>',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    }),
  );

  await page.goto('/');
  await page.getByRole('button', { name: 'Temporary chat' }).click();
  const composer = page.getByRole('textbox', { name: 'Ask anything' });
  await composer.fill('Build a product tour.');
  await composer.press('Enter');
  const trigger = page.getByRole('button', { name: 'Preview', exact: true });
  await expect(trigger).toBeVisible();
  await trigger.click();
  const preview = page.getByRole('dialog', { name: 'Product tour' });
  await expect(preview).toBeVisible();
  const site = page.frameLocator('iframe[title="Product tour"]');
  await expect(site.getByRole('heading', { name: 'Product tour' })).toBeVisible();
  await site.getByRole('button', { name: 'Tour action' }).focus();
  await page.keyboard.press('Tab');
  const focusBridge = preview.locator('[data-focus-bridge]');
  await expect(focusBridge).toBeFocused();
  await expect(focusBridge).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(preview).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect
    .poll(() =>
      page.evaluate(() =>
        Array.from(document.body.children).some(
          (element) => element instanceof HTMLElement && element.inert,
        ),
      ),
    )
    .toBe(false);
  expect(errors).toEqual([]);
});

test('execution files preview from live and saved code tool output', async ({ page }, testInfo) => {
  const { errors } = await fixture(page);
  let rawFetches = 0;
  await page.route('**/api/v2/chat/stream', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body:
        [
          `data: ${JSON.stringify({ delta: 'Ran the snippet.' })}`,
          `event: tool_use\ndata: ${JSON.stringify([{ id: 'exec-fixture', name: 'code_interpreter', input: { code: 'print(1)' } }])}`,
          `event: tool_result\ndata: ${JSON.stringify({
            id: 'exec-fixture',
            ok: true,
            status: 'completed',
            output: 'First output',
            stderr: 'One warning',
            artifacts: [
              { id: 'exec-html', name: 'report.html', mimeType: 'text/html' },
              { id: 'exec-csv', name: 'values.csv', mimeType: 'text/csv' },
              { id: 'exec-md', name: 'notes.md', mimeType: 'text/markdown' },
              { id: 'exec-zip', name: 'archive.zip', mimeType: 'application/zip' },
              { id: 'exec-doc', name: 'legacy.doc', mimeType: 'application/msword' },
              '../bad',
            ],
          })}`,
          'data: [DONE]',
        ].join('\n\n') + '\n\n',
    }),
  );
  await page.route('**/api/v2/files/*/raw', (route) => {
    rawFetches += 1;
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith('/exec-html/raw')) {
      return route.fulfill({
        status: 200,
        contentType: 'text/html',
        headers: { 'content-disposition': 'attachment; filename="report.html"' },
        body:
          '<!doctype html><html><head><title>report</title></head><body>' +
          '<h1>Execution report</h1><p id="marker">Static preview</p>' +
          '<button>First inside action</button><button>Last inside action</button>' +
          '<script>document.getElementById("marker").textContent="unexpected";</script></body></html>',
      });
    }
    if (pathname.endsWith('/exec-csv/raw')) {
      return route.fulfill({
        status: 200,
        contentType: 'text/csv',
        body: 'name,count\nApples,6\nPears,3\n',
      });
    }
    if (pathname.endsWith('/exec-md/raw')) {
      return route.fulfill({
        status: 200,
        contentType: 'text/markdown',
        body: '## Notes\n\nThe period follows $T^2 \\propto a^3$.\n\n- **Bold** result',
      });
    }
    return route.fulfill({ status: 200, contentType: 'application/zip', body: 'PK' });
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Temporary chat' }).click();
  const composer = page.getByRole('textbox', { name: 'Ask anything' });
  await composer.fill('Run a snippet.');
  await composer.press('Enter');
  const files = page.getByRole('region', { name: 'Execution files' });
  await expect(files).toBeVisible();
  const execution = page.getByRole('button', { name: /Ran code/ });
  await expect(execution).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('[data-execution-panel]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'View activity' })).toHaveCount(0);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page
      .locator('[data-author="assistant"]')
      .last()
      .screenshot({
        path: testInfo.outputPath(`execution-${width}.png`),
        animations: 'disabled',
      });
  }
  await page.setViewportSize({ width: 1280, height: 844 });
  await execution.click();
  const source = page.locator('[data-execution-panel] [data-slot="code-block-content"]');
  await expect(source).toHaveCount(1);
  await expect(source).toHaveText('print(1)');
  await expect(page.getByText('First output One warning', { exact: true })).toHaveCount(1);
  await execution.click();
  await expect(source).toBeHidden();
  await expect(files).toContainText('report.html');
  await expect(files).toContainText('values.csv');
  await expect(files).toContainText('notes.md');
  await expect(files).toContainText('archive.zip');
  await expect(files).toContainText('legacy.doc');
  await expect(files).not.toContainText('../bad');
  await expect(files.getByRole('link', { name: /^Download / })).toHaveCount(5);
  const previewReport = files.getByRole('button', { name: 'Preview report.html' });
  const previewCsv = files.getByRole('button', { name: 'Preview values.csv' });
  const previewMarkdown = files.getByRole('button', { name: 'Preview notes.md' });
  await expect(previewReport).toBeVisible();
  await expect(previewCsv).toBeVisible();
  await expect(previewMarkdown).toBeVisible();
  await expect(files.getByRole('button', { name: 'Preview archive.zip' })).toHaveCount(0);
  await expect(files.getByRole('button', { name: 'Preview legacy.doc' })).toHaveCount(0);
  await expect(files.getByRole('link', { name: 'Download legacy.doc' })).toHaveAttribute(
    'href',
    '/api/v2/files/exec-doc/raw',
  );
  await expect(files.getByRole('link', { name: 'Download report.html' })).toHaveAttribute(
    'href',
    '/api/v2/files/exec-html/raw',
  );
  expect(rawFetches).toBe(0);

  await expect(files.getByRole('link', { name: 'Download values.csv' })).toHaveAttribute(
    'download',
    'values.csv',
  );
  await previewReport.click();
  const panel = page.getByRole('dialog', { name: 'File preview' });
  await expect(panel).toBeVisible();
  const frame = panel.locator('iframe[title="report.html"]');
  await expect(frame).toHaveAttribute('sandbox', '');
  await expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer');
  const report = page.frameLocator('iframe[title="report.html"]');
  await expect(report.getByRole('heading', { name: 'Execution report' })).toBeVisible();
  await expect(report.getByText('Static preview', { exact: true })).toBeVisible();
  await expect(report.getByText('unexpected')).toHaveCount(0);
  expect(rawFetches).toBeGreaterThan(0);
  await report.getByRole('button', { name: 'Last inside action' }).focus();
  await page.keyboard.press('Tab');
  const focusBridge = panel.locator('[data-focus-bridge]');
  await expect(focusBridge).toBeFocused();
  await expect(focusBridge).toBeVisible();
  await page.keyboard.press('Tab');
  await expect
    .poll(() =>
      panel.evaluate(
        (node) =>
          node.contains(document.activeElement) &&
          document.activeElement?.tagName !== 'IFRAME' &&
          document.activeElement?.textContent !== 'Return to preview controls',
      ),
    )
    .toBe(true);
  await panel.getByRole('button', { name: 'Close file preview' }).click();
  await expect(panel).toHaveCount(0);
  await expect(previewReport).toBeFocused();

  await previewMarkdown.click();
  await expect(panel.getByRole('heading', { level: 2, name: 'Notes' })).toBeVisible();
  await expect(panel.locator('.katex')).toHaveCount(1);
  await expect(panel.locator('strong')).toHaveText('Bold');
  await panel.getByRole('radio', { name: 'Source' }).click();
  await expect(panel.locator('pre')).toContainText('## Notes');
  await panel.getByRole('button', { name: 'Close file preview' }).click();

  const storedMessages = [
    { id: 'exec-user', role: 'user', rawText: 'Run it again.' },
    {
      id: 'exec-assistant',
      role: 'assistant',
      rawText: 'Saved run done.',
      toolCalls: [
        {
          id: 'exec-stored',
          name: 'code_interpreter',
          input: { code: 'print(2)' },
          output: 'Stored output',
          stderr: 'Stored warning',
          ok: true,
          status: 'completed',
          artifacts: [{ id: 'exec-csv', name: 'values.csv', mimeType: 'text/csv' }],
        },
      ],
    },
  ];
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: { id: richId, title: 'Saved execution', messages: storedMessages },
    }),
  );
  await page.goto(`/chat/${richId}`);
  await expect(page.getByText('Saved run done.')).toBeVisible();
  await expect(page.locator('[data-activity-id]')).toHaveCount(0);
  await previewCsv.click();
  await expect(panel.getByText('Apples,6')).toBeVisible();
  await panel.getByRole('button', { name: 'Close file preview' }).click();

  await page.route('**/api/v2/shares/exec-fixture', (route) =>
    route.fulfill({
      json: { id: richId, title: 'Shared execution', messages: storedMessages },
    }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/a/exec-fixture');
  await previewCsv.click();
  const sharedPreview = page.locator('[data-fullscreen-file-preview]');
  await expect(sharedPreview.getByText('Apples,6')).toBeVisible();
  await expect(sharedPreview).toHaveAttribute('role', 'dialog');
  expect(errors).toEqual([]);
});

test('long chat fetches earlier pages and mounts a limited number of message rows', async ({
  page,
}) => {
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

test('mixed exam excludes subjective answers and jumps to review', async ({ page }, testInfo) => {
  const { errors } = await fixture(page);
  await page.route('**/api/v2/sessions/mixed-exam?*', (route) =>
    route.fulfill({ json: { mode: 'chat', examData: {
      topic: 'Mechanics', submitted: true,
      questions: [
        { q: 'What is 2 + 2?', type: 'fill-blank', answers: ['4'] },
        { q: 'What keeps a body moving?', type: 'short-answer', answer: 'Inertia' },
      ],
      answers: { 0: '4', 1: 'Not inertia' },
    } } }),
  );
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/exam/mixed-exam');
  await expect(page.getByText('1 / 1 correct · 100%')).toBeVisible();
  await expect(page.getByText(/1 awaiting review/)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('exam-review.png'), animations: 'disabled' });
  await page.getByRole('button', { name: 'Review answers' }).press('Enter');
  await expect(page.locator('#exam-q-1')).toBeFocused();
  await expect(page.getByText('Needs review', { exact: true })).toBeVisible();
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

test('deep research can be stopped without opening its plan', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await fixture(page, undefined, richId);
  await seedMediumEffort(page);
  await page.goto('/chat/' + richId);
  await page.getByRole('button', { name: 'Tools and attachments' }).click();
  await page.getByRole('menuitemradio', { name: /Deep research/ }).click();
  await expect(page.getByRole('dialog', { name: 'Deep research' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Clear deep research mode' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Follow up' }).fill('How should I learn calculus?');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText('Deep research has started.', { exact: true })).toBeVisible();
  const timeline = page.locator('[data-research-timeline]');
  const detail = timeline.getByRole('button', { name: /How should I learn calculus/ });
  const stop = timeline.getByRole('button', { name: 'Stop research' });
  await expect(detail).toHaveAttribute('aria-expanded', 'false');
  await expect(stop).toBeInViewport();
  await stop.focus();
  await stop.press('Enter');
  await expect(timeline.getByText('Stopped', { exact: true })).toBeVisible();
  await expect(stop).toBeHidden();
  await expect(detail).toBeFocused();
  await detail.press('Enter');
  await expect(timeline.getByText('2 searches · 3 sources')).toBeVisible();
  await expect(timeline.getByRole('button', { name: 'Retry research' })).toBeVisible();
});

test('pasted links preview only useful metadata and keep original links usable', async ({
  page,
}, testInfo) => {
  const available = 'https://example.org/guide';
  const unavailable = 'https://example.net/missing';
  await fixture(page);
  await page.route('**/api/v2/sessions/' + richId + '?*', (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Link previews',
        messages: [
          { id: 'link-message', role: 'user', rawText: `Compare ${available} and ${unavailable}.` },
        ],
      },
    }),
  );
  await page.route('**/api/v2/fetch-batch', (route) =>
    route.fulfill({
      json: {
        results: [
          {
            url: available,
            title: 'Reference guide',
            content: 'A useful preview excerpt.',
            ok: true,
            chars: 24,
          },
          { url: unavailable, ok: false, reason: 'Upstream blocked preview' },
        ],
      },
    }),
  );
  await page.goto('/chat/' + richId);
  const preview = page.locator('[data-slot="link-preview"]');
  await expect(preview).toHaveCount(1);
  await expect(preview.getByRole('link', { name: 'Reference guide' })).toHaveAttribute(
    'href',
    available,
  );
  await expect(preview).toContainText('A useful preview excerpt.');
  const original = page
    .locator('[data-message-id="link-message"]')
    .getByRole('link', { name: 'example.net/missing', exact: true });
  await expect(original).toBeVisible();
  await expect(original).toHaveAttribute('href', unavailable);
  await expect(page.getByText('Upstream blocked preview')).toBeHidden();
  await page
    .locator('[data-message-id="link-message"]')
    .screenshot({ path: testInfo.outputPath('link-preview-desktop.png') });
  await page.setViewportSize({ width: 320, height: 740 });
  await expect(preview).toBeVisible();
  await page
    .locator('[data-message-id="link-message"]')
    .screenshot({ path: testInfo.outputPath('link-preview-phone.png') });
});

test('shared appearance and chat controls adapt across desktop and phone', async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => {
    if (!localStorage.getItem('mantine-color-scheme-value'))
      localStorage.setItem('socrates-theme', 'dark');
    localStorage.setItem('socrates-cookie-consent', 'essential');
  });
  const { errors, shareVisibility } = await fixture(page, undefined, richId);
  await page.goto(`/chat/${richId}`);
  await expect(page.getByRole('heading', { name: 'Example' })).toBeVisible();
  await expect(
    page
      .getByRole('region', { name: 'Today' })
      .getByRole('link', { name: 'Understanding derivatives' }),
  ).toBeVisible();
  await expect(page.locator('body')).toHaveCSS(
    'background-color',
    await cssVarColor(page, '--background'),
  );
  await expect(page.locator('pre .hljs-keyword').first()).toHaveText('def');
  await expect(page.locator('pre .hljs-keyword').first()).toHaveCSS('color', 'rgb(248, 166, 200)');
  await expect(page.locator('table')).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('conversation-dark.png'),
    animations: 'disabled',
  });

  const runCode = page.getByRole('button', { name: 'Run code' });
  await expect(runCode).toBeDisabled();
  await expect(runCode).toHaveCSS('opacity', '0.4');
  const conversationOptions = page.getByRole('button', { name: 'Conversation options' });
  await conversationOptions.click();
  const shareTrigger = page.getByRole('menuitem', { name: 'Share this conversation' });
  await shareTrigger.click();
  const shareDialog = page.getByRole('dialog', { name: 'Share conversation' });
  await expect(shareDialog.getByRole('radio', { name: 'Anyone with the link' })).toBeChecked();
  const shareBounds = await shareDialog.boundingBox();
  expect(shareBounds && shareBounds.y + shareBounds.height / 2).toBeCloseTo(400, 0);
  await page.screenshot({ path: testInfo.outputPath('share-dark.png'), animations: 'disabled' });
  await shareDialog.getByText('Only you', { exact: true }).click();
  await expect(shareDialog.getByRole('radio', { name: 'Only you' })).toBeChecked();
  await shareDialog.getByRole('button', { name: 'Create share link' }).click();
  await expect(shareDialog.getByText('Only you can use this link.')).toBeVisible();
  expect(shareVisibility()).toBe('private');
  await page.keyboard.press('Escape');
  await expect(conversationOptions).toBeFocused();

  const tools = page.getByRole('button', { name: 'Tools and attachments' });
  await tools.click();
  await page.getByRole('menuitemradio', { name: /Deep research/ }).click();
  await expect(page.getByRole('button', { name: 'Clear deep research mode' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Follow up' }).fill('How should I learn calculus?');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText('Deep research has started.', { exact: true })).toBeVisible();
  const researchTimeline = page.locator('[data-research-timeline]');
  await expect(researchTimeline.getByText('Researching')).toBeVisible();
  const plan = researchTimeline.getByText('Review prerequisites', { exact: false });
  await expect(plan).toBeHidden();
  await researchTimeline.getByRole('button', { name: /How should I learn calculus/ }).click();
  await expect(plan).toBeVisible();

  const accountMenu = page.getByRole('button', { name: 'Account and preferences' });
  await accountMenu.click();
  await page.getByRole('menuitem', { name: 'Use light theme' }).click();
  await expect(page.locator('body')).toHaveCSS(
    'background-color',
    await cssVarColor(page, '--background'),
  );
  await accountMenu.click();
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('searchbox', { name: 'Search settings' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'General', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await page.screenshot({
    path: testInfo.outputPath('settings-light.png'),
    animations: 'disabled',
  });
  await page.getByRole('link', { name: 'Close settings' }).click();
  await expect(page).toHaveURL(`/chat/${richId}`);
  await accountMenu.click();
  await page.getByRole('menuitem', { name: 'Use dark theme' }).click();
  await expect(page.locator('body')).toHaveCSS(
    'background-color',
    await cssVarColor(page, '--background'),
  );
  await page.reload();
  await expect(page.locator('body')).toHaveCSS(
    'background-color',
    await cssVarColor(page, '--background'),
  );

  await page.setViewportSize({ width: 393, height: 852 });
  await expect(page.getByRole('heading', { name: 'Example' })).toBeVisible();
  await tools.click();
  const menu = page.getByRole('menu', { name: 'Tools and attachments' });
  await expect(menu.getByRole('menuitem', { name: 'Photos' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Camera' })).toHaveCount(0);
  await expect(menu.getByRole('menuitem', { name: 'More tools' })).toBeVisible();
  await expect(menu.getByRole('menuitemcheckbox', { name: 'Web search' })).toHaveCount(0);
  const menuPanel = page.locator('[data-composer-popup][data-slot="dropdown-popover"]');
  await expect
    .poll(async () => {
      const bounds = await menuPanel.boundingBox();
      const composerBounds = await page.locator('[data-composer-root]').boundingBox();
      const viewportWidth = page.viewportSize()?.width ?? 0;
      return Boolean(
        bounds &&
        composerBounds &&
        bounds.x >= 0 &&
        bounds.x + bounds.width <= viewportWidth &&
        Math.abs(bounds.x - composerBounds.x) < 1 &&
        Math.abs(bounds.width - Math.min(composerBounds.width, 296)) < 2 &&
        bounds.height <= 432,
      );
    })
    .toBe(true);
  await page.screenshot({ path: testInfo.outputPath('tools-phone.png'), animations: 'disabled' });
  await menu.getByRole('menuitem', { name: 'More tools' }).click();
  await expect(menu.getByRole('menuitem', { name: 'Camera' })).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Prompt templates' }).scrollIntoViewIfNeeded();
  await expect(menu.getByRole('menuitem', { name: 'Prompt templates' })).toBeVisible();

  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/settings');
  const displayLink = page.getByRole('link', { name: 'Display', exact: true });
  await expect(displayLink).toHaveCSS('min-height', '44px');
  await page.screenshot({
    path: testInfo.outputPath('settings-phone.png'),
    animations: 'disabled',
  });
  await displayLink.click();
  await page.getByRole('link', { name: 'Back to settings' }).click();
  await expect(displayLink).toBeFocused();
  expect(errors).toEqual([]);
});

test('stopped research keeps collected links available on demand after reload', async ({
  page,
}) => {
  await fixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  let fetches = 0;
  let firstLoadFails = true;
  const job = {
    id: 'stopped-research',
    sessionId: richId,
    status: 'cancelled',
    query: 'Interrupted evidence review',
    plan: ['Search sources'],
    searched: 1,
    sourceCount: 0,
    eventSequence: 3,
    error: null,
  };
  await page.route('**/api/v2/research-jobs?sessionId=*', (route) =>
    route.fulfill({ json: { jobs: [job] } }),
  );
  await page.route('**/api/v2/research-jobs/stopped-research/sources', (route) => {
    fetches += 1;
    if (firstLoadFails) {
      firstLoadFails = false;
      return route.fulfill({ status: 503, json: { error: 'Temporarily unavailable' } });
    }
    return route.fulfill({
      json: {
        sources: [
          { url: 'https://example.com/found', title: 'Found article', status: 'found' },
          { url: 'https://example.com/read', title: 'Read article', status: 'read' },
        ],
      },
    });
  });
  await page.goto(`/chat/${richId}`);
  const disclosure = page.getByRole('button', { name: 'Sources collected' });
  await expect(disclosure).toHaveAttribute('aria-expanded', 'false');
  expect(fetches).toBe(0);
  await disclosure.click();
  await expect(page.getByText('Could not load sources.')).toBeVisible();
  await page.getByRole('button', { name: 'Retry loading sources' }).click();
  await expect(page.getByRole('link', { name: 'Found article' })).toHaveAttribute(
    'href',
    'https://example.com/found',
  );
  await expect(page.getByText('Page read', { exact: true })).toBeVisible();
  await page.reload();
  await expect(disclosure).toHaveAttribute('aria-expanded', 'false');
  expect(fetches).toBe(2);
  await disclosure.click();
  await expect(page.getByRole('link', { name: 'Read article' })).toBeVisible();
  expect(fetches).toBe(3);
});

test('science answer renders formulas, isolated SVG and linked controls inline', async ({
  page,
}, testInfo) => {
  test.setTimeout(90000);
  const { errors } = await fixture(page);
  const svg =
    '<svg viewBox="0 0 500 170" font-size="15"><defs><path id="coil" d="M0 0h20l5-10 10 20 10-20 10 20 5-10h20" /></defs>' +
    '<g stroke="currentColor" stroke-width="2" fill="none"><path d="M80 86V38H210M290 38H420V138H80V100M61 86H99M70 100H90"/>' +
    '<use href="#coil" x="210" y="38"/></g><text x="250" y="20" text-anchor="middle">$R_1$</text>' +
    '<text x="110" y="98">**Voltage**</text><text fill="#303642" x="258" y="98">$V=IR_1$</text></svg>';
  const nodes = [
    { id: 'main', type: 'panel', state: { a: 1 } },
    { id: 'prose', parent: 'main', type: 'text', text: '**Resistance** is measured in $\\Omega$.' },
    {
      id: 'chart',
      type: 'visualization',
      parent: 'main',
      template: 'function',
      title: 'Current',
      accessibilitySummary: 'Current versus voltage',
      payload: {
        functions: [{ expression: 'x/{a}', domain: [0, 10] }],
        xLabel: '$U$',
        yLabel: '$I$',
      },
    },
    { id: 'physics', type: 'physics', scene: 'pendulum' },
    {
      id: 'control',
      type: 'slider',
      label: 'Resistance',
      bind: 'a',
      min: 1,
      max: 10,
      parent: 'main',
    },
  ];
  const text =
    '### Ohm’s law\n\nWith \\(R_1\\) fixed, **current** grows with voltage.\n\n$$I=\\frac{V}{R_1}$$\n\nCosts $5 and $10.\n\n| Symbol | Meaning |\n| --- | --- |\n| $R_1$ | **Resistance** |';
  const before = '## Circuit connections\n\n';
  const illustration = {
    id: 'parallel',
    type: 'visualization',
    template: 'svg_illustration',
    title: 'Parallel circuit',
    accessibilitySummary: 'Two branches share a voltage source',
    payload: {
      source:
        '<svg viewBox="0 0 300 150"><path d="M50 120V30H250V120ZM150 30V120" stroke="currentColor" fill="none"/>' +
        '<text x="100" y="62" text-anchor="middle">U_AB</text><text x="200" y="62" text-anchor="middle">**$R_1$**</text>' +
        '<text x="100" y="90" text-anchor="middle">*Series*</text><text x="200" y="90" text-anchor="middle">\x60$code$\x60</text></svg>',
    },
  };
  await page.route('**/api/v2/sessions/' + richId + '?*', (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Circuits',
        messages: [
          {
            id: 'question',
            role: 'user',
            rawText: 'Show the relationship between voltage and current.',
          },
          {
            id: 'answer',
            role: 'assistant',
            rawText: before + text,
            toolCalls: [
              { id: 'inline', name: 'render_intelligent_ui', textOffset: before.length },
              {
                id: 'diagram',
                name: 'render_visualization',
                textOffset: before.length + text.length,
                input: {
                  template: 'svg_illustration',
                  title: 'Series circuit',
                  payload: { source: svg },
                },
              },
              {
                id: 'controls',
                name: 'render_intelligent_ui',
                textOffset: before.length + text.length,
              },
            ],
            turnRuntime: {
              uiSurfaces: [
                { id: 's0', toolCallId: 'inline', phase: 'committed', nodes: [illustration] },
                { id: 's1', toolCallId: 'controls', phase: 'committed', nodes },
              ],
            },
          },
        ],
      },
    }),
  );
  await page.addInitScript(() => {
    if (window !== window.top) return;
    localStorage.setItem('mantine-color-scheme-value', location.hash.slice(1));
    const fetchOriginal = window.fetch;
    window.fetch = (input, init) => {
      if (!String(input instanceof Request ? input.url : input).includes('/api/v2/chat/stream'))
        return fetchOriginal(input, init);
      const stream = new ReadableStream({
        start(controller) {
          window.addEventListener('science-frame', (event) => {
            const data = (event as CustomEvent<string>).detail;
            controller.enqueue(new TextEncoder().encode(data + '\n\n'));
            if (data === 'data: [DONE]') controller.close();
          });
          document.body.dataset.scienceReady = 'yes';
        },
      });
      return Promise.resolve(
        new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } }),
      );
    };
  });
  for (const scheme of ['light', 'dark']) {
    await page.setViewportSize({ width: 1280, height: 940 });
    await page.goto('/chat/' + richId + '?preview=' + scheme + '#' + scheme);
    const inline = page.getByRole('region', { name: 'Parallel circuit', exact: true });
    await expect(
      inline.frameLocator('iframe').getByRole('img', { name: illustration.accessibilitySummary }),
    ).toBeVisible({ timeout: 25000 });
    await expect(inline.getByText(illustration.title)).toHaveCount(0);
    await expect(inline.locator('xpath=ancestor::details')).toHaveCount(0);
    const inlineFrame = inline.locator('iframe');
    const labels = inline.frameLocator('iframe');
    await expect(labels.locator('foreignObject msub')).toHaveCount(2);
    await expect(labels.locator('.katex').first()).toHaveCSS('font-family', /KaTeX_Main/);
    await expect(labels.locator('foreignObject strong .katex')).toHaveCount(1);
    await expect(labels.locator('foreignObject em')).toHaveText('Series');
    await expect(labels.locator('foreignObject code')).toHaveText('$code$');
    await expect(
      page.getByRole('button', { name: /Copy LaTeX|Expand formula/ }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('table').filter({ hasText: 'Symbol' }).locator('.katex'),
    ).toHaveCount(1);
    await expect(inlineFrame).toHaveAttribute('sandbox', 'allow-same-origin');
    await expect
      .poll(() => inlineFrame.evaluate((el) => el.clientWidth / el.clientHeight))
      .toBeCloseTo(2, 1);
    const figure = page.frameLocator('iframe[title="Series circuit"]');
    await expect(figure.locator('svg use')).toHaveCount(1, { timeout: 25000 });
    await expect(figure.locator('foreignObject .katex')).toHaveCount(2);
    await expect(figure.locator('foreignObject strong')).toHaveText('Voltage');
    const reader = page.getByRole('region', { name: 'Series circuit', exact: true });
    await expect(reader.getByRole('button', { name: 'Expand figure' })).toHaveCount(0);
    await expect(reader.getByRole('button')).toHaveCount(0);
    // The object chrome (view definition / expand) is the only legitimate
    // buttonry inside a pure-illustration surface; no widget action buttons.
    await expect(
      inline
        .locator('xpath=ancestor::*[@data-surface]')
        .locator('xpath=.//button[not(ancestor::*[@data-surface-chrome])]'),
    ).toHaveCount(0);
    await expect(page.locator('.katex-display')).toHaveCount(1);
    await expect(page.getByText('Costs $5 and $10.', { exact: true })).toBeVisible();
    await expect(page.locator('[data-surface] strong').first()).toHaveText('Resistance');
    const chart = page.getByRole('img', { name: 'Current versus voltage' });
    await expect(chart.locator('svg')).toBeVisible({ timeout: 15000 });
    await expect(
      page.locator('[data-surface]').getByRole('img', { name: /Scientific scene|科学场景/ }),
    ).toBeVisible({ timeout: 10000 });
    const instance = await chart.getAttribute('_echarts_instance_');
    const current = page.getByRole('region', { name: 'Current', exact: true });
    await expect(current.getByRole('button')).toHaveCount(0);
    // The chart typesets its axis labels near the viewport.
    await chart.scrollIntoViewIfNeeded();
    await expect(chart).toBeInViewport();
    await expect(chart.locator('foreignObject[data-viz-math]')).toHaveCount(2);
    await chart.click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Reset figure' })).toBeVisible();
    const figureDownload = page.waitForEvent('download');
    await page.getByRole('menuitem', { name: 'Download figure' }).click();
    const exportedFigure = readFileSync(await (await figureDownload).path(), 'utf8');
    expect(exportedFigure).not.toContain('data-viz-math');
    expect(exportedFigure).not.toContain('<foreignObject');
    const exportedCurrentLabel = /<text\b[^>]*>\$I\$<\/text>/.exec(exportedFigure)?.[0];
    expect(exportedCurrentLabel).toBeTruthy();
    expect(exportedCurrentLabel).not.toMatch(/opacity\s*:\s*0|opacity=["']0/);
    await chart.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Data', exact: true }).click();
    await expect(page.getByRole('grid', { name: 'Figure data' })).toBeVisible();
    await expect(chart).toBeHidden();
    await current.locator('[aria-keyshortcuts="Shift+F10"]').press('Shift+F10');
    await expect(page.getByRole('menuitem', { name: 'Download CSV' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Show chart' }).click();
    await expect(chart).toHaveAttribute('_echarts_instance_', instance!);
    const control = page.getByRole('slider', { name: 'Resistance' });
    await control.press('ArrowRight');
    await expect(control).toHaveAttribute('aria-valuenow', '2');
    await expect(chart).toHaveAttribute('_echarts_instance_', instance!);
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 940 });
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
      await expect
        .poll(() =>
          figure
            .locator('text')
            .first()
            .evaluate((el) => {
              const node = el as SVGTextElement;
              return node.getScreenCTM()!.a * parseFloat(getComputedStyle(node).fontSize);
            }),
        )
        .toBeGreaterThan(13.9);
      if (scheme === 'dark')
        await expect(figure.locator('text').last()).not.toHaveCSS('fill', 'rgb(48, 54, 66)');
      const heading = page.getByRole('heading', { name: 'Circuit connections' });
      const after = page.getByRole('heading', { name: 'Ohm’s law' });
      // The desktop sidebar animates out during a resize to phone width.
      await expect(async () => {
        const bounds = (await inline.boundingBox())!;
        const preceding = (await heading.boundingBox())!;
        /* Same column as the surrounding paragraphs: identical x and width.
           The phone column discounts the scrollbar gutter that
           `scrollbar-gutter: stable both-edges` reserves, so the width cannot
           be hardcoded to viewport - 2 * view-gutter. */
        expect(bounds.x).toBeCloseTo(preceding.x, 0);
        expect(bounds.width).toBeCloseTo(preceding.width, 0);
        expect(bounds.y).toBeGreaterThan(preceding.y + preceding.height);
        expect(bounds.y + bounds.height).toBeLessThan((await after.boundingBox())!.y);
      }).toPass({ timeout: 5000 });
      await page
        .locator('.katex-display')
        .first()
        .evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await expect
        .poll(() => chart.evaluate((el) => el.getBoundingClientRect().right))
        .toBeLessThanOrEqual(width);
      await page.screenshot({
        path: testInfo.outputPath('science-' + scheme + '-' + width + '.png'),
        animations: 'disabled',
      });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
    }
  }
  const composer = page.locator('[data-composer-root] textarea').first();
  await composer.fill('Draw a diagram');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-science-ready', 'yes');
  const push = (data: string) =>
    page.evaluate(
      (frame) => window.dispatchEvent(new CustomEvent('science-frame', { detail: frame })),
      data,
    );
  const send = (args: string) =>
    push(
      'event: tool_call_delta\ndata: ' +
        JSON.stringify({
          id: 'live',
          name: 'render_intelligent_ui',
          arguments: args,
        }),
    );
  const source = JSON.stringify({
    nodes: [{ type: 'visualization', template: 'svg_illustration', payload: { source: svg } }],
  });
  const liveAnswer = page.locator('[data-author="assistant"]').last();
  const pendingFigure = liveAnswer.locator('[role="status"][aria-busy="true"]');
  await push(
    'event: tool_call_delta\ndata: ' +
      JSON.stringify({
        id: 'layout',
        name: 'get_ui_contract',
        arguments: '{"kind":"private layout input"',
      }),
  );
  await expect(liveAnswer.locator('[data-activity-id]')).toHaveText('Preparing the layout');
  await expect(liveAnswer).not.toContainText('private layout input');
  await push(
    'event: tool_use\ndata: ' +
      JSON.stringify([{ id: 'layout', name: 'get_ui_contract', input: {} }]),
  );
  await push(
    'event: tool_result\ndata: ' + JSON.stringify({ id: 'layout', ok: true, status: 'completed' }),
  );
  await expect(liveAnswer.locator('[data-activity-id]')).toHaveCount(0);
  await send('{"nodes":[');
  // The incomplete call has no details to disclose, only a visible progress line.
  await expect(liveAnswer.getByText('Creating interactive view', { exact: true })).toBeVisible();
  await expect(
    liveAnswer.getByRole('button', { name: 'Creating interactive view', exact: true }),
  ).toHaveCount(0);
  await expect(pendingFigure).toHaveCount(0);
  await send('{"nodes":[{"type":"learning"');
  await expect(pendingFigure).toBeVisible();
  await send(source.slice(0, source.indexOf('<use')));
  await expect(liveAnswer.locator('[data-activity-id]')).toHaveCount(0);
  await expect(
    liveAnswer.getByRole('button', { name: 'Creating interactive view', exact: true }),
  ).toHaveCount(0);
  const live = page.frameLocator('iframe[title="Diagram"],iframe[title="示意图"]');
  await expect(live.locator('g path')).toHaveCount(1);
  await expect(live.locator('use')).toHaveCount(0);
  await send(source.slice(0, source.indexOf('</svg>')));
  await expect(live.locator('use')).toHaveCount(1);
  await expect(live.locator('foreignObject .katex')).toHaveCount(2);
  const plot = (expr: string) => '\x60\x60\x60plot\n' + expr + ' from -3 to 3\n\x60\x60\x60';
  const htmlFence =
    '\x60\x60\x60html\n<p>**Voltage** $U_{AN}$</p><code>$x$</code><p>Costs $5 and $10.</p>\n\x60\x60\x60';
  await push(
    'data: ' +
      JSON.stringify({
        delta: ['Complete.', htmlFence, plot('-x^2'), plot('2x'), plot('sin(x)')].join('\n\n'),
      }),
  );
  await push('data: [DONE]');
  await expect(liveAnswer.locator('[data-activity-id]')).toHaveCount(0);
  const html = page.frameLocator('[data-viz-language="html"] iframe');
  await expect(html.locator('strong')).toHaveText('Voltage');
  await expect(html.locator('math msub')).toHaveCount(1);
  await expect(html.locator('code')).toHaveText('$x$');
  await expect(html.locator('p').last()).toHaveText('Costs $5 and $10.');
  const plots = page.locator('[data-viz-language="plot"] iframe');
  await expect(plots).toHaveCount(3);
  for (const [index, fn] of [(x: number) => -(x ** 2), (x: number) => 2 * x, Math.sin].entries()) {
    const doc = await plots.nth(index).getAttribute('srcdoc');
    const sample = JSON.parse(doc!.split('window.__plot=')[1].split(';</script>')[0]);
    const [x, y] = sample.points[600];
    expect(y).toBeCloseTo(fn(x), 8);
  }
  expect(errors).toEqual([]);
});

test('library pagination keeps loaded rows and skips an exhausted source', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const { errors } = await fixture(page);
  let artifactRequests = 0;
  let failNext = true;
  await page.route('**/api/v2/artifacts?*', (route) => {
    artifactRequests += 1;
    return route.fulfill({
      json: {
        artifacts: [{ id: 'card', title: 'Loaded artifact', type: 'markdown' }],
        nextCursor: null,
      },
    });
  });
  await page.route('**/api/v2/files?*', (route) => {
    const cursor = new URL(route.request().url()).searchParams.get('cursor');
    if (cursor && failNext)
      return route.fulfill({ status: 429, json: { message: 'Try again later' } });
    return route.fulfill({
      json: {
        files: [
          {
            id: cursor ? 'older' : 'first',
            name: cursor ? 'Older.txt' : 'First.txt',
            mimeType: 'text/plain',
            size: 12,
          },
        ],
        nextCursor: cursor ? null : 'second',
      },
    });
  });
  await page.goto('/library');
  await expect(page.getByText('First.txt', { exact: true })).toBeVisible();
  const initialArtifactRequests = artifactRequests;
  await page.getByRole('button', { name: 'Load more' }).click();
  await expect(page.getByRole('alert')).toHaveText('Could not load more items.');
  await expect(page.getByText('First.txt', { exact: true })).toBeVisible();
  failNext = false;
  await page.getByRole('button', { name: 'Retry loading more' }).click();
  await expect(page.getByText('Older.txt', { exact: true })).toBeVisible();
  await expect(page.getByText('Loaded artifact', { exact: true })).toHaveCount(1);
  expect(artifactRequests).toBe(initialArtifactRequests);
  await expect(page.getByRole('radiogroup', { name: 'Library filter' })).toBeHidden();
  await page.getByRole('button', { name: 'Filter library' }).click();
  await expect(page.getByRole('menuitemradio', { name: /Images/ })).toBeVisible();
  await expect(page.getByRole('menuitemradio', { name: 'Grid', exact: true })).toBeVisible();
  await expect(page.getByRole('menuitemradio', { name: 'List', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('scheduled task filter follows navigation history', async ({ page }) => {
  const { errors } = await fixture(page);
  await page.route('**/api/v2/scheduled-tasks', (route) =>
    route.fulfill({
      json: {
        tasks: [
          {
            id: 'running',
            title: 'Running fixture',
            status: 'active',
            prompt: '',
            frequency: 'daily',
            runCount: 0,
          },
          {
            id: 'paused',
            title: 'Paused fixture',
            status: 'paused',
            prompt: '',
            frequency: 'daily',
            runCount: 0,
          },
        ],
      },
    }),
  );
  await page.goto('/scheduled/active');
  const filter = page.getByRole('radiogroup', { name: 'Task filter' });
  await expect(filter.getByRole('radio', { name: 'Active' })).toBeChecked();
  const paused = page.getByText('Paused fixture', { exact: true });
  await expect(paused).toBeHidden();
  await filter.getByRole('radio', { name: 'All' }).click();
  await expect(page).toHaveURL('/scheduled');
  await expect(paused).toBeVisible();
  await page.goBack();
  await expect(filter.getByRole('radio', { name: 'Active' })).toBeChecked();
  await expect(paused).toBeHidden();
  await page.goForward();
  await expect(filter.getByRole('radio', { name: 'All' })).toBeChecked();
  await expect(paused).toBeVisible();
  expect(errors).toEqual([]);
});

test('saved exams distinguish load failures from broken links', async ({ page }) => {
  const { errors } = await fixture(page);
  let status = 429;
  await page.route('**/api/v2/sessions/missing-exam?*', (route) =>
    route.fulfill({ status, json: { message: 'Unavailable' } }),
  );
  await page.goto('/exam/missing-exam');
  await expect(page.getByText('Could not load the exam')).toBeVisible();
  status = 404;
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Exam not found' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to exams' }).click();
  await expect(page).toHaveURL('/exam');
  await expect(page.getByRole('heading', { name: 'Create an exam' })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 844 });
  for (const label of ['Decrease Questions', 'Increase Questions', 'Intermediate Difficulty']) {
    expectTouchTarget(await page.getByRole('button', { name: label, exact: true }).boundingBox());
  }
  expect(errors).toEqual([]);
});

test('workbench previews files, offers connected apps and reads pages', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { errors } = await fixture(page);
  await page.route('**/api/v2/project-connectors', (route) =>
    route.fulfill({
      json: {
        configured: true,
        connectors: [
          {
            id: 'oc_figma',
            service: 'oc_figma',
            name: 'Figma',
            connection: { status: 'connected' },
          },
          { id: 'github', name: 'GitHub', connection: { status: 'connected' } },
          { id: 'slack', name: 'Slack', connection: { status: 'disconnected' } },
        ],
      },
    }),
  );
  await page.route('**/api/v2/files?*', (route) =>
    route.fulfill({
      json: {
        files: [
          {
            id: 'file-notes',
            name: 'notes.txt',
            mimeType: 'text/plain',
            size: 42,
            kind: 'text',
            uploadedAt: '2026-12-10T00:00:00.000Z',
          },
          {
            id: 'file-data',
            name: 'data.csv',
            mimeType: 'text/csv',
            size: 400,
            kind: 'csv',
            uploadedAt: '2026-12-10T00:00:00.000Z',
          },
          {
            id: 'file-page',
            name: 'page.html',
            mimeType: 'text/html',
            size: 320,
            kind: 'text',
            uploadedAt: '2026-12-10T00:00:00.000Z',
          },
        ],
      },
    }),
  );
  await page.route('**/api/v2/files/file-notes/content', (route) =>
    route.fulfill({
      json: {
        ok: true,
        id: 'file-notes',
        name: 'notes.txt',
        mimeType: 'text/plain',
        kind: 'text',
        text: 'Derivative rules summary',
        truncated: false,
      },
    }),
  );
  await page.route('**/api/v2/files/file-page/content', (route) =>
    route.fulfill({
      json: {
        ok: true,
        id: 'file-page',
        name: 'page.html',
        mimeType: 'text/html',
        kind: 'text',
        text: '<!doctype html><html><body><h1>Inline page preview</h1><button>Page action</button></body></html>',
        truncated: false,
      },
    }),
  );
  await page.route('**/api/fetch-batch', (route) =>
    route.fulfill({
      json: {
        results: [
          {
            title: 'Example article',
            url: 'https://example.com/article',
            content: 'Readable article body.',
          },
        ],
      },
    }),
  );

  await page.goto('/');
  await page.getByRole('button', { name: 'Open workspace' }).click();
  const panel = page.locator('aside[aria-label="Files, web and plugins"]');
  await expect(panel.getByRole('tab', { name: 'Files', exact: true })).toBeVisible();
  const search = panel.getByRole('searchbox', { name: 'Search files or enter URL' });
  await expect(search).toBeVisible();

  // Connected apps show their brand marks; disconnected ones stay hidden.
  const figmaTile = panel.getByRole('button', { name: 'Figma' });
  const githubTile = panel.getByRole('button', { name: 'GitHub' });
  await expect(figmaTile).toBeVisible();
  await expect(githubTile).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Slack' })).toHaveCount(0);
  const figmaSource = await figmaTile.locator('img').getAttribute('src');
  expect(figmaSource).toMatch(/^data:image\/svg\+xml,/);
  expect(decodeURIComponent(figmaSource ?? '')).toContain('#0acf83');
  await expect(githubTile.locator('img')).toHaveAttribute('data-mono', 'true');

  await page.screenshot({
    path: testInfo.outputPath('workbench-desktop.png'),
    animations: 'disabled',
  });

  // File search and the in-panel preview.
  await search.fill('notes');
  const row = panel.getByRole('button', { name: 'notes.txt' });
  await expect(row).toBeVisible();
  await row.click();
  await expect(panel.getByText('Derivative rules summary')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Attach to chat' })).toBeVisible();
  await panel.getByRole('button', { name: 'Expand workspace' }).click();
  await expect(panel.getByRole('button', { name: 'Restore workspace' })).toBeVisible();
  await expect(panel.getByText('Derivative rules summary')).toBeVisible();
  await panel.getByRole('button', { name: 'Restore workspace' }).click();

  await panel.getByRole('button', { name: 'New workspace tab' }).click();
  await expect(search).toHaveValue('');
  await panel.getByRole('tab', { name: 'Files' }).press('ArrowLeft');
  await expect(panel.getByRole('tab', { name: 'notes.txt' })).toHaveAttribute('aria-selected', 'true');
  await expect(panel.getByText('Derivative rules summary')).toBeVisible();
  await panel.getByRole('button', { name: 'Back', exact: true }).click();

  await expect(search).toHaveValue('notes');
  await search.fill('page');
  await panel.getByRole('button', { name: 'page.html' }).click();
  await expect(
    page
      .frameLocator('iframe[title="page.html"]')
      .getByRole('heading', { name: 'Inline page preview' }),
  ).toBeVisible();
  await expect(panel.locator('[data-focus-bridge]')).toHaveCount(0);
  await panel.getByRole('button', { name: 'Back', exact: true }).click();

  // A URL opens the readable-page view, which cites itself into the draft.
  await search.fill('example.com/article');
  await panel.getByRole('button', { name: 'Go' }).click();
  await expect(panel.getByText('Example article')).toBeVisible();
  await expect(panel.getByText('Readable article body.')).toBeVisible();
  await panel.getByRole('button', { name: 'Add link to draft' }).click();
  await expect(page.getByRole('textbox', { name: 'Ask anything' })).toHaveValue(
    /https:\/\/example\.com\/article/,
  );

  // Picking an app tile on the home view selects it for the next message.
  await panel.getByRole('button', { name: 'Back', exact: true }).click();
  await githubTile.click();
  await expect(page.getByRole('button', { name: 'Remove GitHub from next message' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('workbench browser scrolls, clicks and attaches a marked snapshot', async ({
  page,
}, testInfo) => {
  const { errors } = await fixture(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await page.addInitScript(() => localStorage.setItem('mantine-color-scheme-value', 'auto'));
  await page.addInitScript(() => {
    const original = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (input !== '/api/v2/browser' || typeof init?.body !== 'string' || JSON.parse(init.body).op !== 'stream')
        return original(input, init);
      const canvas = document.createElement('canvas');
      canvas.width = 960;
      canvas.height = 640;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#f4f6fb';
      ctx.fillRect(0, 0, 960, 640);
      ctx.fillStyle = '#1b2441';
      ctx.font = 'bold 42px sans-serif';
      ctx.fillText('Product overview', 60, 118);
      ctx.font = '24px sans-serif';
      ctx.fillText('Review the product information and choose a plan.', 60, 175);
      ctx.fillStyle = '#2854ac';
      ctx.fillRect(60, 228, 235, 68);
      ctx.fillStyle = 'white';
      ctx.fillText('View plans', 110, 272);
      const image = canvas.toDataURL('image/jpeg').split(',')[1];
      return Promise.resolve(new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(JSON.stringify({
            url: 'https://example.com/overview',
            image,
          }) + '\n'));
          init.signal?.addEventListener('abort', () => controller.close(), { once: true });
        },
      })));
    };
  });
  const commands: { op: string; url?: string; x?: number; y?: number; delta?: number }[] = [];
  await page.route('**/api/v2/browser', (route) => {
    const command = route.request().postDataJSON();
    commands.push(command);
    return route.fulfill({
      json: command.op === 'start' ? { id: 'workbench-browser', revision: 1 } : { ok: true },
    });
  });
  let sentImage = false;
  await page.route(/\/api\/v2\/files$/, (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const payload = route.request().postDataBuffer();
    sentImage = !!payload?.includes('filename="workspace-annotation.jpg"') &&
      payload.includes(Buffer.from([0xff, 0xd8, 0xff]));
    return route.fulfill({ json: {
      id: 'snapshot', name: 'workspace-annotation.jpg', kind: 'image', mimeType: 'image/jpeg',
      size: payload?.byteLength ?? 0,
    } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open workspace' }).click();
  const panel = page.getByRole('complementary', { name: 'Files, web and plugins' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await panel.getByRole('tab', { name: 'Browser' }).click();
  const address = panel.getByRole('textbox', { name: 'Public HTTPS address' });
  await address.fill('http://example.com');
  await address.press('Enter');
  await expect(panel.getByRole('alert')).toContainText('valid public HTTPS');
  expect(commands).toHaveLength(0);
  await address.fill('example.com');
  await address.press('Enter');

  const screen = panel.getByRole('application', { name: 'Browser viewport' });
  await expect(screen).toBeVisible();
  await expect(address).toHaveValue('https://example.com/overview');
  expect(commands).toContainEqual({ op: 'start', url: 'https://example.com/' });
  await panel.getByRole('tab', { name: 'Files', exact: true }).click();
  await expect(screen).toBeHidden();
  await panel.getByRole('tab', { name: 'Browser' }).click();
  await expect(screen).toBeVisible();
  expect(commands.filter(({ op }) => op === 'start' || op === 'close')).toHaveLength(1);
  const { width, height } = (await screen.boundingBox())!;
  await screen.click({ position: { x: width / 4, y: height / 2 } });
  await expect.poll(() => commands.find(({ op }) => op === 'pointer')?.x).toBeCloseTo(240, -1);
  await screen.hover();
  await page.mouse.wheel(0, 240);
  await expect.poll(() => commands.find(({ op }) => op === 'scroll')?.delta).toBe(240);
  await page.screenshot({ path: testInfo.outputPath('workbench-browser.png'), animations: 'disabled' });

  await panel.getByRole('button', { name: 'Browser tools' }).click();
  const scrollDown = page.getByRole('button', { name: 'Scroll down', exact: true });
  await scrollDown.click();
  await expect.poll(() => commands.some(({ op, delta }) => op === 'scroll' && delta === 440)).toBe(true);
  await scrollDown.press('Escape');

  const markPage = panel.getByRole('button', { name: 'Annotate page' });
  await markPage.click();
  const annotation = panel.getByRole('region', { name: 'Annotate preview' });
  await annotation.getByRole('button', { name: 'Cancel annotation' }).press('Escape');
  await expect(annotation).toBeHidden();
  await expect(markPage).toBeFocused();
  await markPage.click();
  await expect(annotation).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Ask anything' })).toBeVisible();
  const canvas = annotation.getByLabel('Annotation canvas');
  await canvas.press('ArrowRight');
  await canvas.press('Enter');
  await annotation.getByRole('button', { name: 'Undo mark' }).click();
  await expect(annotation.getByRole('button', { name: 'Add to draft' })).toBeDisabled();
  const draw = annotation.getByRole('radio', { name: 'Draw' });
  await draw.click();
  await expect(draw).toBeChecked();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.19, box.y + box.height * 0.32);
  await page.mouse.down();
  for (let angle = 0; angle <= 360; angle += 15) {
    const radians = angle * Math.PI / 180;
    await page.mouse.move(
      box.x + box.width * (0.19 + 0.15 * Math.sin(radians)),
      box.y + box.height * (0.42 - 0.10 * Math.cos(radians)),
    );
  }
  await page.mouse.up();
  await annotation.getByRole('textbox', { name: 'Note (optional)' }).fill('Explain the marked action');
  await page.screenshot({ path: testInfo.outputPath('workbench-annotation.png'), animations: 'disabled' });
  await annotation.getByRole('button', { name: 'Add to draft' }).click();
  await expect(annotation).toBeHidden();
  const draft = page.getByRole('textbox', { name: 'Ask anything' });
  await expect(draft).toHaveValue(/https:\/\/example\.com\/overview[\s\S]*Explain the marked action/);
  await expect.poll(() => sentImage).toBe(true);
  expect(commands.filter(({ op }) => op === 'pointer')).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('workspace shortcuts open library tools and respect an active menu', async ({ page }) => {
  await fixture(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open workspace', exact: true }).click();
  const panel = page.locator('aside[aria-label="Files, web and plugins"]');
  for (const [name, href] of [
    ['Document', '/library?new=doc'],
    ['Slides', '/library?new=slides'],
    ['Checklist', '/library?new=checklist'],
    ['Open library', '/library'],
  ] as const) {
    await expect(panel.getByRole('link', { name, exact: true })).toHaveAttribute('href', href);
  }
  const search = panel.getByRole('searchbox');
  await search.fill('notes');
  await expect(panel.getByRole('link', { name: 'Slides' })).toHaveCount(0);
  await search.clear();
  await expect(panel.getByRole('link', { name: 'Slides' })).toBeVisible();
  const more = page.getByRole('button', { name: 'More', exact: true });
  await more.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Control+,');
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await page.keyboard.press('Control+,');
  await expect(page).toHaveURL(/\/settings/);
});

test('workbench expands continuously and restores the same draft with reduced motion', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fixture(page);
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: 'Ask anything' });
  await editor.fill('Keep this draft');
  await page.getByRole('button', { name: 'Open workspace', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Files, web and plugins' });
  const expand = panel.getByRole('button', { name: 'Expand workspace' });
  await expect(expand).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('split.png'), animations: 'disabled' });
  const split = (await panel.boundingBox())!.width;
  const frame = page.locator('[data-canvas]');
  await frame.evaluate((element) => {
    element.addEventListener('transitionrun', function pauseExpansion(event) {
      if (!(event instanceof TransitionEvent) || event.target !== element) return;
      if (event.propertyName !== 'grid-template-columns') return;
      element.removeEventListener('transitionrun', pauseExpansion);
      const animation = element.getAnimations().find((item) => item instanceof CSSTransition);
      if (animation) {
        animation.pause();
        animation.currentTime = Number(animation.effect!.getTiming().duration) / 4;
      }
    });
  });
  await expand.press('Enter');
  await expect.poll(() => frame.evaluate((element) =>
    element.getAnimations().some((animation) => animation.playState === 'paused'),
  )).toBe(true);
  const intermediate = (await panel.boundingBox())!.width;
  expect(intermediate).toBeGreaterThan(split);
  expect(intermediate).toBeLessThan((await frame.boundingBox())!.width);
  await page.screenshot({ path: testInfo.outputPath('expanding.png') });
  await frame.evaluate((element) => element.getAnimations().forEach((item) => item.finish()));
  await expect(editor).toBeHidden();
  await expect.poll(async () => (await panel.boundingBox())!.width).toBe((await frame.boundingBox())!.width);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(frame).toHaveCSS('transition-property', 'none');
  await panel.getByRole('button', { name: 'Restore workspace' }).press('Enter');
  await expect(editor).toHaveValue('Keep this draft');
  expect((await panel.boundingBox())!.width).toBe(split);
  expect(await frame.evaluate((element) => element.getAnimations().length)).toBe(0);
});

test('closing the desktop workbench returns keyboard focus to chat’s workspace button', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { errors } = await fixture(page);
  await page.goto('/');
  const toggle = page.getByRole('button', { name: 'Open workspace', exact: true });
  await toggle.press('Enter');
  const panel = page.getByRole('complementary', { name: 'Files, web and plugins' });
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: 'Close workspace', exact: true }).press('Enter');
  await expect(panel).toBeHidden();
  await expect(toggle).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(panel).toBeVisible();
  expect(errors).toEqual([]);
});

test('mobile dictation only sends through the explicit send action', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  const chat = await fixture(page);
  await seedMediumEffort(page);
  await page.route('**/api/v2/stt', (route) => route.fulfill({ json: { text: 'spoken' } }));
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext();
      const out = ctx.createMediaStreamDestination();
      const tone = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0.18, ctx.currentTime + 0.12);
      gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.3);
      tone.connect(gain).connect(out);
      tone.start();
      tone.stop(ctx.currentTime + 0.4);
      return out.stream;
    };
  });
  await page.goto('/');
  const input = page.getByRole('textbox', { name: 'Ask anything' });
  const form = page.locator('[data-composer-root]');
  const dictate = page.getByRole('button', { name: 'Dictate', exact: true });
  await expect(dictate).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dictate and send', exact: true })).toHaveCount(0);
  const recordShortcut = async () => {
    await dictate.click();
    await expect(input).toBeHidden();
    await expect(form.locator('canvas')).toBeVisible();
    await page.waitForFunction(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-composer-root] canvas');
      return (
        canvas &&
        canvas
          .getContext('2d')
          ?.getImageData(0, 0, canvas.width, canvas.height / 2 - 2)
          .data.some(Boolean)
      );
    });
  };
  await recordShortcut();
  await form.getByRole('button', { name: 'Stop and transcribe' }).click();
  await expect(input).toHaveValue('spoken');
  expect(chat.wasSent()).toBe(false);
  await input.fill('');
  await recordShortcut();
  await form.getByRole('button', { name: 'Transcribe and send' }).click();
  await expect.poll(() => chat.request()?.messages.at(-1)?.content).toBe('spoken');
  expect(chat.errors).toEqual([]);
});

test('voice strip separates cancel, draft transcription and send', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 784, height: 781 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  const chat = await fixture(page);
  await seedMediumEffort(page);
  let uploads = 0;
  await page.route('**/api/v2/stt', (route) => {
    if (route.request().method() === 'POST') uploads++;
    return route.fulfill({ json: { text: 'spoken' } });
  });
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext();
      const out = ctx.createMediaStreamDestination();
      const tone = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0.18, ctx.currentTime + 0.12);
      gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.3);
      tone.connect(gain).connect(out);
      tone.start();
      tone.stop(ctx.currentTime + 0.4);
      return out.stream;
    };
  });
  await page.goto('/');
  const input = page.getByRole('textbox', { name: 'Ask anything' });
  const form = page.locator('[data-composer-root]');
  await input.fill('draft');
  await input.selectText();
  await expect(form.getByRole('button', { name: 'Bold' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Dictate', exact: true })).toBeHidden();
  await input.clear();
  await expect(page.getByRole('button', { name: 'Dictate', exact: true })).toBeVisible();
  const record = async () => {
    await page.getByRole('button', { name: 'Dictate', exact: true }).click();
    await expect(input).toBeHidden();
    await expect(form.locator('canvas')).toBeVisible();
    await expect(form).toHaveCSS('height', '52px');
    await page.waitForFunction(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-composer-root] canvas');
      return (
        canvas &&
        canvas
          .getContext('2d')
          ?.getImageData(0, 0, canvas.width, canvas.height / 2 - 2)
          .data.some(Boolean)
      );
    });
    await form.screenshot({
      path: testInfo.outputPath('recording-' + page.viewportSize()?.width + '.png'),
    });
  };
  await record();
  await form.getByRole('button', { name: 'Cancel voice input' }).click();
  await expect(input).toHaveValue('');
  expect(uploads).toBe(0);
  await record();
  await form.getByRole('button', { name: 'Stop and transcribe' }).click();
  await expect(input).toHaveValue('spoken');
  expect(chat.wasSent()).toBe(false);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: 'Dictate', exact: true })).toBeHidden();
  await input.clear();
  await record();
  await form.getByRole('button', { name: 'Transcribe and send' }).click();
  await expect.poll(() => chat.request()?.messages.at(-1)?.content).toBe('spoken');
  expect(uploads).toBe(2);
  expect(chat.errors).toEqual([]);
});

test('browser speech service refusal does not lock out microphone retry', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const chat = await fixture(page);
  await page.route('**/api/v2/stt', (route) => route.fulfill({ status: 501 }));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'permissions', {
      value: { query: async () => ({ state: 'granted' }) },
    });
    let attempts = 0;
    class Recognition {
      onerror?: (event: { error: string }) => void;
      onresult?: (event: unknown) => void;
      onend?: () => void;

      start() {
        queueMicrotask(() => {
          if (++attempts === 1) {
            this.onerror?.({ error: 'not-allowed' });
            return;
          }
          this.onresult?.({ results: [{ isFinal: true, 0: { transcript: 'spoken' } }] });
          this.onend?.();
        });
      }
    }
    Object.assign(window, { SpeechRecognition: Recognition });
  });
  await page.goto('/');
  const input = page.getByRole('textbox', { name: 'Ask anything' });
  await input.fill('draft');
  const dictate = page.getByRole('button', { name: 'Dictate', exact: true });
  await expect(dictate).toBeHidden();
  await input.clear();
  await dictate.click();
  await expect(page.getByText(/Speech recognition is unavailable/)).toBeVisible();
  await expect(input).toHaveValue('');
  await dictate.click();
  await expect(input).toHaveValue('spoken');
  expect(chat.wasSent()).toBe(false);
  expect(chat.errors).toEqual([]);
});

test('answer reading tools navigate sections, wrap code and browse sources', async ({
  page,
}, testInfo) => {
  const { errors } = await fixture(page);
  await page.setViewportSize({ width: 320, height: 740 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const code = 'print("' + 'calculus '.repeat(16) + '")';
  const rawText = [
    '## Slope',
    'A local rate of change.',
    '## 切线与导数',
    '```python\n# A comment\n' + code + '\n```',
    '## Further reading',
    'Compare the following sources.',
  ].join('\n\n');
  await page.route('**/api/v2/sessions/' + richId + '*', (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Calculus',
        messages: [
          { id: 'question', role: 'user', rawText: 'Explain derivatives' },
          {
            id: 'answer',
            role: 'assistant',
            rawText,
            summary: 'Compared references.',
            toolCalls: [
              {
                id: 'search',
                name: 'web_search',
                input: { query: 'Calculus' },
                status: 'completed',
                results: Array.from({ length: 8 }, (_, i) => ({
                  url: 'https://source' + i + '.test/page',
                  title: 'Chapter ' + i,
                })),
              },
            ],
          },
        ],
      },
    }),
  );
  await page.goto('/chat/' + richId);
  const answer = page.locator('[data-author="assistant"]').last();
  await expect(answer.getByRole('button', { name: '8 sources' })).toBeVisible();
  await expect(answer.locator('[data-activity-id]')).toHaveCount(0);
  await expect(answer.getByText('Compared references.')).toHaveCount(0);
  await answer.getByRole('button', { name: 'Outline' }).click();
  await expect(page.getByRole('menuitem')).toHaveCount(3);
  await page.getByRole('menuitem', { name: /切线与导数/ }).click();
  await expect(answer.getByRole('heading', { name: '切线与导数' })).toBeFocused();
  const wrap = answer.getByRole('button', { name: 'Enable word wrap' });
  const sheet = answer.locator('pre');
  await expect(sheet).toContainText(code);
  await expect(sheet).toHaveCSS('white-space', 'pre');
  expect(await sheet.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
  await wrap.click();
  await expect(wrap).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet).toHaveCSS('white-space', 'pre-wrap');
  expect(await sheet.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('reading-code.png'), animations: 'disabled' });
  await expect(answer.getByRole('button', { name: 'Expand code' })).toHaveCount(0);
  await expect(answer.getByRole('button', { name: 'Run code' })).toBeDisabled();
  await wrap.click();
  await expect(wrap).toHaveAttribute('aria-pressed', 'false');
  await answer.getByRole('button', { name: '8 sources' }).click();
  const browser = page.getByRole('dialog', { name: '8 sources' });
  await expect(browser.getByRole('searchbox')).toHaveCount(0);
  await expect(browser.getByRole('link')).toHaveCount(8);
  await expect(browser.getByRole('link', { name: /Chapter 3/ })).toHaveAttribute(
    'href',
    'https://source3.test/page',
  );
  const scroll = browser.locator('[data-source-scroll]');
  expect(await scroll.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
    true,
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('inspecting figure source preserves the running inline document', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    try {
      localStorage.setItem('mantine-color-scheme-value', 'light');
    } catch {
      /* Sandboxed figure frames have no storage access. */
    }
  });
  const { errors, wasSent } = await fixture(page);
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Interactive figure',
        messages: [
          {
            id: 'figure-counter',
            role: 'assistant',
            rawText: [
              '~~~html',
              '<label>Reading <input type="number" value="2"></label>',
              '~~~',
              '',
              'Keep reading below the figure.',
            ].join('\n'),
          },
        ],
      },
    }),
  );
  await page.goto(`/chat/${richId}`);
  const figure = page.getByRole('region', { name: 'Visualization', exact: true });
  const stage = figure.getByRole('group', { name: 'Visualization', exact: true });
  const frame = figure.locator('iframe');
  await expect(frame).toBeVisible({ timeout: 15_000 });
  const original = await frame.elementHandle();
  const field = frame.contentFrame().getByRole('spinbutton', { name: 'Reading' });
  await field.fill('37');
  await expect(field).toHaveValue('37');
  const under = page.getByText('Keep reading below the figure.', { exact: true });
  await stage.focus();
  const before = await under.evaluate((node) => node.getBoundingClientRect().top);
  await stage.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Source', exact: true }).click();
  await expect(figure.getByRole('textbox', { name: 'Source' })).toBeVisible();
  await expect(frame).toBeHidden();
  await expect(figure.locator('[inert] iframe')).toHaveCount(1);
  await expect(stage).toBeFocused();
  const inSource = await under.evaluate((node) => node.getBoundingClientRect().top);
  await stage.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Preview', exact: true }).click();
  await expect(field).toHaveValue('37');
  expect(await original!.evaluate((node) => node.isConnected)).toBe(true);
  expect(Math.abs(before - inSource)).toBeLessThan(2);
  await expect(stage).toBeFocused();
  await stage.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Reload', exact: true }).click();
  await expect(field).toHaveValue('2');
  expect(wasSent()).toBe(false);
  expect(errors).toEqual([]);
});

test('learning dashboard shows focus topics, a mind map and exercises', async ({
  page,
}, testInfo) => {
  const { errors, wasSent, request } = await fixture(page);
  await seedMediumEffort(page);
  const items = ['Chain rule', 'Derivative', 'Tangent line'].map((nodeName, nodeIndex) => ({
    nodeName,
    nodeIndex,
    sessionId: 'calculus',
    sessionTitle: 'Calculus',
    status: nodeIndex === 2 ? 'internalized' : 'fuzzy',
    confidenceScore: [3, 1, 5][nodeIndex],
    definition: [
      'Differentiate a composition.',
      'Instantaneous rate of change.',
      'Local linear approximation.',
    ][nodeIndex],
    questions: 3,
    verifiedCount: 1,
    links: nodeName === 'Derivative'
      ? [{ target: 'Chain rule', relation: 'used in', why: 'Differentiates a composition.' }]
      : [],
    userNote: 'Check examples',
  }));
  await page.route('**/api/mistakes**', (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: 'm1',
            sessionId: 'calculus',
            nodeName: 'Derivative',
            questionContent: 'Differentiate 2x.',
            correctAnswer: '2',
            source: 'quiz',
            isResolved: false,
            isFavorite: false,
            collectedAt: '2026-12-01T10:00:00.000Z',
          },
        ],
        total: 1,
      },
    }),
  );
  await page.route('**/api/knowledge-boundary**', (route) =>
    route.fulfill({
      json: {
        items,
        summary: { total: 3, fuzzy: 2, internalized: 1, blank: 0 },
      },
    }),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/learning');
  await expect(page.getByRole('heading', { name: 'Learning', exact: true })).toBeVisible();
  await expect(
    page.getByText('1 topic · 1/3 concepts mastered · 1 exercise to review', { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('learning-dashboard-desktop.png'),
    animations: 'disabled',
  });

  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const overview = page.getByRole('region', { name: 'Learning overview' });
    for (const action of await overview.getByRole('button').all()) {
      expectTouchTarget(await action.boundingBox());
    }
    expect(await overview.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`learning-dashboard-${width}.png`),
      animations: 'disabled',
    });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const topics = page.getByRole('region', { name: 'Focus topics' });
  await expect(topics.getByRole('heading', { name: 'Calculus' })).toBeVisible();
  await expect(topics.getByRole('button')).toHaveCount(0);

  const map = page.getByRole('group', { name: 'Mind map for Calculus' });
  await expect(map).toBeVisible();
  const derivativeBranch = map.getByRole('button', { name: /Derivative/ });
  await expect(derivativeBranch).toBeVisible();
  await derivativeBranch.click();
  await expect(page.getByRole('heading', { name: 'Derivative', exact: true })).toBeVisible();
  await expect(
    page.getByText('Instantaneous rate of change.', { exact: true }).first(),
  ).toBeVisible();
  for (const action of [
    page.getByRole('button', { name: 'Practice with AI' }),
    page.getByRole('link', { name: 'Source chat' }),
    page.getByRole('radio', { name: 'Mind map' }),
  ]) {
    await expect(action).toHaveCSS('border-radius', '999px');
    expect((await action.boundingBox())?.height).toBeCloseTo(36, 0);
  }
  const relation = page.getByRole('list', { name: 'Concept relationships' }).getByRole('button');
  await relation.focus();
  await relation.press('Enter');
  const chainRuleBranch = map.getByRole('button', { name: /Chain rule/ });
  await expect(chainRuleBranch).toBeFocused();
  await expect(chainRuleBranch).toHaveAttribute('aria-current', 'true');
  await expect(page.getByRole('heading', { name: 'Chain rule', exact: true })).toBeVisible();
  await derivativeBranch.click();
  await page.screenshot({
    path: testInfo.outputPath('learning-dashboard-mind-map.png'),
    animations: 'disabled',
  });

  await page.keyboard.press('Tab');
  await derivativeBranch.focus();
  await expect(derivativeBranch).toHaveCSS('outline-style', 'solid');
  await expect(derivativeBranch).toHaveCSS('outline-width', '2px');
  await page.getByRole('radio', { name: 'Exercises 1' }).click();
  await expect(page).toHaveURL(/\/learning\/mistakes$/);
  const exercises = page.getByRole('region', { name: 'AI generated exercises' });
  await expect(exercises.getByText('Differentiate 2x.')).toBeVisible();
  await expect(exercises.getByText('Reference answer')).toHaveCount(0);
  await page.keyboard.press('Tab');
  for (const target of [exercises.getByRole('button', { name: 'Show answer' })]) {
    await target.focus();
    await expect(target).toHaveCSS('outline-style', 'solid');
    await expect(target).toHaveCSS('outline-width', '2px');
  }
  const answer = exercises.getByRole('button', { name: 'Show answer' });
  const triggerTop = (await answer.boundingBox())!.y;
  await answer.press('Enter');
  const hide = exercises.getByRole('button', { name: 'Hide answer' });
  await expect(hide).toBeFocused();
  await expect(hide).toHaveAttribute('aria-expanded', 'true');
  await expect(exercises.getByText('Reference answer')).toBeVisible();
  await expect(exercises.getByText('2', { exact: true })).toBeVisible();
  expect((await hide.boundingBox())!.y).toBeCloseTo(triggerTop, 0);

  await page.getByRole('radio', { name: 'Mind map' }).click();
  await expect(derivativeBranch).toHaveAttribute('aria-current', 'true');
  await expect(page.getByRole('heading', { name: 'Derivative', exact: true })).toBeVisible();
  await page.getByRole('radio', { name: 'Exercises 1' }).click();
  await expect(exercises.getByText('Reference answer')).toBeVisible();
  await hide.click();
  await expect(exercises.getByText('Reference answer')).toHaveCount(0);

  await page.getByRole('button', { name: 'More practice' }).click();
  const review = page.getByRole('menuitem', { name: 'Review with AI' });
  await expect(review).toBeVisible();
  await review.click();
  await expect.poll(wasSent).toBe(true);
  await expect(page).toHaveURL(`/chat/${newId}`);
  const body = request()!;
  expect(body.mode).toBe('tutor');
  const prompt = body.messages.at(-1)?.content ?? '';
  expect(prompt).toContain('focused review');
  expect(prompt).toContain('Derivative');
  expect(prompt).toContain('Chain rule');
  expect(prompt).not.toContain('Tangent line');
  await expect(page.getByText('The slope is')).toBeVisible();
  expect(errors).toEqual([]);
});

test('learning mistake redo starts a tutor retry with the mistake id', async ({
  page,
}, testInfo) => {
  const { errors, wasSent, request } = await fixture(page);
  await seedMediumEffort(page);
  await page.addInitScript(() => {
    localStorage.setItem('socrates-theme', 'light');
    localStorage.setItem(
      'socrates-web-preferences',
      JSON.stringify({ state: { language: 'zh' }, version: 0 }),
    );
  });
  const item = {
    id: 'q1',
    sessionId: 'calculus',
    nodeName: '导数与连续性',
    questionContent: '函数在某一点可导，能否推出它在该点连续？',
    correctAnswer: '可以。可导一定连续，反之不成立。',
    source: 'quiz',
    isResolved: false,
    isFavorite: false,
    collectedAt: '2026-01-02T08:00:00.000Z',
  };
  await page.route('**/api/mistakes**', (route) =>
    route.fulfill({ json: { items: [item], total: 1 } }),
  );
  await page.route('**/api/knowledge-boundary**', (route) =>
    route.fulfill({
      json: { items: [], summary: { total: 0, fuzzy: 0, internalized: 0, blank: 0 } },
    }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/learning/mistakes');
  await expect(page.getByRole('heading', { name: '学习中心', exact: true })).toBeVisible();
  const topic = page
    .getByRole('region', { name: '关注的主题' })
    .getByRole('heading', { name: '导数与连续性' });
  await expect(topic).toBeVisible();
  await expect(page.getByText(/0\/0/)).toHaveCount(0);
  await page.getByRole('radio', { name: '思维导图' }).click();
  await expect(page.getByRole('region', { name: '主题思维导图' })).toContainText(
    '「导数与连续性」还没有思维导图',
  );
  await page.getByRole('radio', { name: '习题 1' }).click();

  const exercises = page.getByRole('region', { name: 'AI 生成的习题' });
  await expect(exercises.getByText(item.questionContent)).toBeVisible();
  await expect(exercises.getByText('AI 测验 · 导数与连续性 · 待复习')).toBeVisible();
  await expect(exercises.getByText(item.correctAnswer)).toHaveCount(0);
  await exercises.getByRole('button', { name: '查看答案' }).click();
  await expect(exercises.getByText('参考答案', { exact: true })).toBeVisible();
  await expect(exercises.getByText(item.correctAnswer)).toBeVisible();
  await exercises.getByRole('button', { name: '收起答案' }).click();
  await expect(exercises.getByText(item.correctAnswer)).toHaveCount(0);
  await page.screenshot({
    path: testInfo.outputPath('learning-dashboard-zh-mobile.png'),
    animations: 'disabled',
  });

  const redo = exercises.getByRole('button', { name: '和 AI 重做' });
  await expect(redo).toBeVisible();
  await redo.click();
  await expect.poll(wasSent).toBe(true);
  await expect(page).toHaveURL(`/chat/${newId}`);
  const body = request()!;
  expect(body.mode).toBe('tutor');
  expect(body.redoMistakeId).toBe(item.id);
  const prompt = body.messages.at(-1)?.content ?? '';
  expect(prompt).toContain('重做');
  expect(prompt).not.toContain(item.correctAnswer);
  expect(prompt).not.toContain(item.questionContent);
  expect(errors).toEqual([]);
});

test('learning suggested mistake retry links the mistake when no weak concepts remain', async ({
  page,
}) => {
  const { errors, wasSent, request } = await fixture(page);
  await seedMediumEffort(page);
  const item = {
    id: 'q-open',
    sessionId: 'calculus',
    nodeName: 'Derivative',
    questionContent: 'Does differentiability imply continuity?',
    correctAnswer: 'Yes.',
    source: 'quiz',
    isResolved: false,
    isFavorite: false,
    collectedAt: '2026-01-02T08:00:00.000Z',
  };
  await page.route('**/api/mistakes**', (route) =>
    route.fulfill({ json: { items: [item], total: 1 } }),
  );
  await page.route('**/api/knowledge-boundary**', (route) =>
    route.fulfill({
      json: { items: [], summary: { total: 0, fuzzy: 0, internalized: 0, blank: 0 } },
    }),
  );
  await page.goto('/learning/mistakes');
  await page.getByRole('button', { name: 'Review with AI' }).click();
  await expect.poll(wasSent).toBe(true);
  const body = request()!;
  expect(body.mode).toBe('tutor');
  expect(body.redoMistakeId).toBe(item.id);
  expect(errors).toEqual([]);
});

test('incognito learning mistake retry embeds the selected exercise', async ({ page }) => {
  const { errors, wasSent, request } = await fixture(page, undefined, null);
  await seedMediumEffort(page);
  const item = {
    id: 'q-private',
    sessionId: 'calculus',
    nodeName: 'Derivative',
    questionContent: 'Does differentiability imply continuity?',
    correctAnswer: 'Yes.',
    source: 'quiz',
    isResolved: false,
    isFavorite: false,
    collectedAt: '2026-01-02T08:00:00.000Z',
  };
  await page.route('**/api/mistakes**', (route) =>
    route.fulfill({ json: { items: [item], total: 1 } }),
  );
  await page.route('**/api/knowledge-boundary**', (route) =>
    route.fulfill({
      json: { items: [], summary: { total: 0, fuzzy: 0, internalized: 0, blank: 0 } },
    }),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const temporary = page.getByRole('button', { name: 'Temporary chat' });
  await temporary.click();
  await expect(temporary).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('link', { name: 'Learning', exact: true }).click();
  await page.getByRole('button', { name: 'Review with AI' }).click();
  await expect.poll(wasSent).toBe(true);
  const body = request()!;
  expect(body.mode).toBe('tutor');
  expect(body.ephemeral).toBe(true);
  expect(body.sessionId).toBeUndefined();
  expect(body.redoMistakeId).toBeUndefined();
  const prompt = body.messages.at(-1)?.content ?? '';
  expect(prompt).toContain(item.questionContent);
  expect(prompt).not.toContain(item.correctAnswer);
  expect(errors).toEqual([]);
});

test('learning dashboard filters exercises by selected topic', async ({ page }, testInfo) => {
  const { errors } = await fixture(page);
  const nodes = [
    {
      nodeName: 'Derivative',
      nodeIndex: 0,
      sessionId: 'calculus',
      sessionTitle: 'Calculus',
      status: 'fuzzy',
      confidenceScore: 2,
      definition: 'Rate of change.',
      questions: 2,
      verifiedCount: 1,
      links: [],
    },
    {
      nodeName: 'Momentum',
      nodeIndex: 0,
      sessionId: 'physics',
      sessionTitle: 'Physics',
      status: 'fuzzy',
      confidenceScore: 3,
      definition: 'Mass times velocity.',
      questions: 1,
      verifiedCount: 0,
      links: [],
    },
  ];
  await page.route('**/api/knowledge-boundary**', (route) =>
    route.fulfill({
      json: { items: nodes, summary: { total: 2, fuzzy: 2, internalized: 0, blank: 0 } },
    }),
  );
  await page.route('**/api/mistakes**', (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: 'm-calc',
            sessionId: 'calculus',
            nodeName: 'Derivative',
            questionContent: 'Differentiate x squared.',
            correctAnswer: '2x',
            source: 'quiz',
            isResolved: false,
            isFavorite: false,
            collectedAt: '2026-12-03T10:00:00.000Z',
          },
          {
            id: 'm-phys',
            sessionId: 'physics',
            nodeName: 'Momentum',
            questionContent: 'What is the momentum of a 2 kg ball at 3 m/s?',
            correctAnswer: '6',
            source: 'practice',
            isResolved: false,
            isFavorite: false,
            collectedAt: '2026-12-02T10:00:00.000Z',
          },
        ],
        total: 2,
      },
    }),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/learning');
  const exercises = page.getByRole('region', { name: 'AI generated exercises' });
  await expect(page.getByRole('group', { name: 'Mind map for Calculus' })).toBeVisible();
  await page.getByRole('radio', { name: 'Exercises 1' }).click();
  await expect(exercises.getByText('Differentiate x squared.')).toBeVisible();
  await expect(exercises.getByText(/momentum of a 2 kg ball/)).toHaveCount(0);
  await page.getByRole('radio', { name: 'Mind map' }).click();

  const picker = page
    .getByRole('region', { name: 'Focus topics' })
    .getByRole('button', { name: /Change topic/ });
  await page.keyboard.press('Tab');
  await picker.focus();
  await expect(picker).toHaveCSS('outline-style', 'solid');
  await expect(picker).toHaveCSS('outline-width', '2px');
  await picker.press('Enter');
  const calculus = page.getByRole('menuitemradio', { name: /Calculus/ });
  await expect(calculus).toBeChecked();
  await expect(calculus).toContainText('0% mastered');
  await page.getByRole('menuitemradio', { name: /Physics/ }).click();
  await expect(page.getByRole('group', { name: 'Mind map for Physics' })).toBeVisible();
  await page.getByRole('radio', { name: 'Exercises 1' }).click();
  await expect(exercises.getByText(/momentum of a 2 kg ball/)).toBeVisible();
  await expect(exercises.getByText('Differentiate x squared.')).toHaveCount(0);
  await page.screenshot({
    path: testInfo.outputPath('learning-dashboard-topic-filter.png'),
    animations: 'disabled',
  });

  await page.setViewportSize({ width: 320, height: 844 });
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await picker.press('Enter');
  const physics = page.getByRole('menuitemradio', { name: /Physics/ });
  await expect(physics).toBeChecked();
  await expect(page.locator('[data-slot="dropdown-popover"]')).toHaveCSS('animation-name', 'none');
  const all = page.getByRole('menuitemradio', { name: 'All topics · 2' });
  await page.keyboard.press('Home');
  await expect(all).toBeFocused();
  await expect(all).toHaveCSS('outline-style', 'solid');
  await expect(all).toHaveCSS('outline-width', '2px');
  for (const option of [all, calculus, physics]) expectTouchTarget(await option.boundingBox());
  await all.press('Enter');
  await expect(picker).toBeFocused();
  await expect(picker).toContainText('All topics');
  await expect(page.getByRole('radio', { name: 'Exercises 2' })).toBeChecked();
  await expect(exercises.getByText('Differentiate x squared.')).toBeVisible();
  await expect(exercises.getByText(/momentum of a 2 kg ball/)).toBeVisible();
  await picker.press('Enter');
  await expect(all).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(picker).toBeFocused();
  await page.emulateMedia({ forcedColors: null, reducedMotion: null });
  await picker.click();
  await calculus.click();
  await expect(exercises.getByText(/momentum of a 2 kg ball/)).toHaveCount(0);
  await expect(exercises.getByText('Differentiate x squared.')).toBeInViewport();
  const actions = exercises.getByRole('article').first().getByRole('button');
  await expect(actions).toHaveCount(4);
  const boxes = await Promise.all((await actions.all()).map((action) => action.boundingBox()));
  for (const box of boxes) {
    expectTouchTarget(box);
    expect(box!.y).toBeCloseTo(boxes[0]!.y, 0);
  }
  expect(errors).toEqual([]);
});

test('surface walkthrough', async ({ page }, testInfo) => {
  const { errors } = await fixture(page);
  await page.route('**/api/v2/projects*', (route) => route.fulfill({ json: { projects: [] } }));
  await page.route('**/api/v2/files*', (route) => route.fulfill({ json: { files: [] } }));
  await page.route('**/api/v2/project-connectors', (route) =>
    route.fulfill({
      json: {
        configured: true,
        connectors: [
          {
            id: 'gmail',
            name: 'Gmail',
            description: 'Read and manage mail',
            connection: { status: 'connected' },
          },
          {
            id: 'googledrive',
            name: 'Google Drive',
            description: 'Find documents',
            connection: null,
          },
        ],
      },
    }),
  );
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    for (const path of [
      '',
      'projects',
      'plugins',
      'library',
      'scheduled',
      'more',
      'settings/general',
      'exam',
    ]) {
      await page.goto('/' + path);
      const ready = {
        '': page.locator('[data-composer-root] textarea'),
        projects: page.getByText(
          'Create a project to keep related chats, files, and instructions together',
        ),
        plugins: page.getByText(/· Connected/),
        library:
          width === 390
            ? page.getByRole('heading', { name: 'Library', exact: true })
            : page.getByText('Start from a template'),
        scheduled: page.getByText('Daily briefing'),
        more: page
          .getByRole('navigation', { name: 'More sections' })
          .getByRole('link', { name: /Settings/ }),
        'settings/general': page.getByText('Show math formulas'),
        exam: page.getByLabel('Instructions'),
      }[path];
      await expect(ready!).toBeVisible();
      const directoryTitles: Record<string, string> = {
        projects: 'Projects',
        plugins: 'Plugins',
        library: 'Library',
        scheduled: 'Scheduled tasks',
        more: 'More',
        exam: 'Create an exam',
      };
      const directoryTitle = directoryTitles[path];
      if (directoryTitle) {
        const heading = page.getByRole('main').getByRole('heading', {
          level: 1,
          name: directoryTitle,
          exact: true,
        });
        await expect(heading).toBeVisible();
        await expect(heading).toHaveCSS('font-size', '25px');
      }

      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      await page.screenshot({
        path: testInfo.outputPath((path.split('/')[0] || 'home') + width + '.png'),
        animations: 'disabled',
      });
      if (path === 'library') {
        if (width === 390) {
          await page.getByRole('button', { name: 'Search library', exact: true }).click();
        }
        const search = page.getByRole('searchbox', { name: 'Search library' });
        if (width === 390) await expect(search).toBeFocused();
        await search.fill('Calculus');
        await page.getByRole('button', { name: 'Clear search', exact: true }).click();
        await expect(search).toHaveValue('');
        await expect(search).toBeFocused();
      }
      if (path === 'settings/general' && width === 1440) {
        const input = page.getByLabel('Search settings');
        await input.fill('Display');
        await input.press('Enter');
        await expect(page).toHaveURL(/settings\/display$/);
      }
    }
  }
  expect(errors).toEqual([]);
});

test('active recall ranks due concepts and safely retries a self-rating', async ({ page }, testInfo) => {
  const { errors } = await fixture(page);
  const base = {
    sessionId: 'c43db431-8115-4481-ab73-9ba08ff89480', sessionTitle: 'Mechanics',
    definition: 'Resistance to a change in motion.', status: 'fuzzy', confidenceScore: 5,
    links: [], questions: 1, verifiedCount: 0,
  };
  const items = [
    { ...base, nodeIndex: 0, nodeName: 'Mass', lastReviewedAt: new Date().toISOString() },
    { ...base, nodeIndex: 1, nodeName: 'Inertia', lastReviewedAt: null },
  ];
  await page.route('**/api/knowledge-boundary**', (route) => route.fulfill({ json: { items } }));
  const attempts: string[] = [];
  const historyReads: string[] = [];
  await page.route('**/api/v2/knowledge-boundary/recall-history', (route) => {
    const body = route.request().postDataJSON();
    expect(body.sessionId).toBe(base.sessionId);
    historyReads.push(body.name);
    return route.fulfill({ json: { items: [{ grade: 3, reviewedAt: items[1].lastReviewedAt }] } });
  });
  await page.route('**/api/v2/knowledge-boundary/node', (route) => {
    const body = route.request().postDataJSON();
    expect(body).toMatchObject({ expectedName: 'Inertia', nodeIndex: 1, recallGrade: 3, recordReview: true });
    expect(body).not.toHaveProperty('confidenceScore');
    attempts.push(body.attemptId);
    if (attempts.length === 2) items[1].lastReviewedAt = new Date().toISOString();
    return route.fulfill({ status: attempts.length === 1 ? 503 : 200, json: {} });
  });
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.goto('/learning');
  await expect(page.getByText('1 concept due. Start with “Inertia”.')).toBeVisible();
  await page.getByRole('button', { name: 'Active recall' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Inertia')).toBeVisible();
  await expect(dialog.getByText(base.definition)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Show definition' }).press('Enter');
  await expect(dialog.getByText(base.definition)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('recall-desktop.png'), animations: 'disabled' });
  await page.setViewportSize({ width: 320, height: 740 });
  expectTouchTarget(await dialog.getByRole('button', { name: 'Close', exact: true }).boundingBox());
  await expect(dialog.getByRole('button', { name: /Partial/ })).toBeInViewport();
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('recall-phone.png'), animations: 'disabled' });
  await dialog.getByRole('button', { name: /Partial/ }).click();
  await dialog.getByRole('button', { name: 'Retry' }).click();
  await expect(dialog.getByText('Reviewed 1 of 1')).toBeVisible();
  expect(attempts).toHaveLength(2);
  expect(attempts[0]).toBeTruthy();
  expect(attempts[0]).toEqual(attempts[1]);
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(/Nothing due right now/)).toBeVisible();
  await page.getByRole('button', { name: /Inertia/ }).click();
  expect(historyReads).toEqual([]);
  await page.getByRole('button', { name: 'Recall history' }).press('Enter');
  await expect(page.getByText('3/5', { exact: true })).toBeVisible();
  expect(historyReads).toEqual(['Inertia']);
  await page.getByText('3/5', { exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('history-phone.png'), animations: 'disabled' });
  await page.getByRole('button', { name: /Mass/ }).click();
  await expect(page.getByText('3/5', { exact: true })).toBeHidden();
  expect(errors).toEqual([]);
});

test('learning AI action buttons start direct tutor prompts', async ({ page }, testInfo) => {
  const { errors, wasSent, request } = await fixture(page);
  await seedMediumEffort(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const node = {
    nodeName: 'Derivative',
    sessionId: 'calculus',
    sessionTitle: 'Calculus',
    nodeIndex: 0,
    confidenceScore: 5,
    status: 'internalized',
    links: [],
    questions: 3,
    verifiedCount: 2,
    definition: 'Instantaneous rate of change.',
  };
  await page.route('**/api/mistakes**', (route) =>
    route.fulfill({
      json: {
        items: [
          {
            ...node,
            id: 'q1',
            questionContent: 'Find the slope at x = 2.',
            correctAnswer: 'Secret reference',
            source: 'quiz',
            isResolved: false,
            collectedAt: '2026-10-01',
          },
        ],
        total: 1,
      },
    }),
  );
  await page.route('**/api/knowledge-boundary**', (route) =>
    route.fulfill({
      json: { items: [node], summary: { total: 1, internalized: 1, blank: 0, fuzzy: 0 } },
    }),
  );
  await page.goto('/learning');
  await expect(page.locator('main [data-composer-root]')).toHaveCount(0);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await page.getByRole('button', { name: 'More practice' }).click();
  await page.getByRole('menuitem', { name: /Blind spots/ }).click();
  await expect.poll(wasSent).toBe(true);
  await expect(page).toHaveURL(`/chat/${newId}`);
  expect(request()?.mode).toBe('tutor');
  const prompt = request()?.messages.at(-1)?.content ?? '';
  expect(prompt).toMatch(/blind spots/i);
  expect(prompt).toContain('Derivative');
  expect(prompt).not.toContain('Secret reference');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.goto('/learning');
  await page.getByRole('button', { name: 'More practice' }).click();
  await page.getByRole('menuitem', { name: 'Feynman challenge' }).click();
  await expect.poll(() => request()?.messages.at(-1)?.content ?? '').toMatch(/Feynman challenge/i);
  expect(request()?.mode).toBe('tutor');

  await page.goto('/learning');
  await page.getByRole('button', { name: 'More practice' }).click();
  await page.getByRole('menuitem', { name: 'New AI exercises' }).click();
  await expect
    .poll(() => request()?.messages.at(-1)?.content ?? '')
    .toMatch(/Generate a few progressive exercises/i);
  expect(request()?.mode).toBe('tutor');

  await page.goto('/learning/knowledge');
  await expect(page.getByRole('group', { name: 'Mind map for Calculus' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Derivative', exact: true })).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('learning-dashboard-mobile.png'),
    animations: 'disabled',
  });
  const practice = page.getByRole('button', { name: 'Practice with AI' });
  const source = page.getByRole('link', { name: 'Source chat' });
  expectTouchTarget(await practice.boundingBox());
  expectTouchTarget(await source.boundingBox());
  await practice.click();
  await expect
    .poll(() => request()?.messages.at(-1)?.content ?? '')
    .toMatch(/focused practice round.*Derivative/s);
  expect(request()?.mode).toBe('tutor');
  await expect(page).toHaveURL(`/chat/${newId}`);
  expect(errors).toEqual([]);
});

test('projects index aligns directory actions and starts project chats', async ({
  page,
}) => {
  const { sessionCreates } = await fixture(page);
  const updatedAt = new Date(Date.now() - 10 * 86_400_000).toISOString();
  await page.route('**/api/v2/projects*', (route) =>
    route.fulfill({
      json: {
        projects: [
          {
            id: 'research-project',
            name: 'Research',
            color: '#7c9cff',
            memoryMode: 'default',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt,
          },
        ],
      },
    }),
  );

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/projects');
  const search = page.getByRole('searchbox', { name: 'Search projects' });
  const create = page.getByRole('button', { name: 'Create project' });
  const row = page.locator('[data-project-row]').first();
  const start = page.getByRole('button', { name: 'Start new chat in Research' });
  await expect(search).toBeVisible();
  await expect(create).toBeVisible();
  await expect(row).toBeVisible();
  expect((await search.boundingBox())!.height).toBeCloseTo(36, 0);
  expect((await create.boundingBox())!.height).toBeCloseTo(36, 0);
  expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(70);
  await expect(page.getByText('1w', { exact: true })).toBeVisible();
  await expect(start).toHaveCSS('opacity', '0');
  await row.hover();
  await expect(start).toHaveCSS('opacity', '1');
  expect((await start.boundingBox())!.width).toBeCloseTo(32, 0);
  await start.click();
  await expect(page).toHaveURL(`/chat/${newId}`);
  expect(sessionCreates()).toBe(1);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/projects');
  await expect(page.getByRole('button', { name: 'Create project' })).toBeVisible();
  const mobileCreate = await page.getByRole('button', { name: 'Create project' }).boundingBox();
  expectTouchTarget(mobileCreate);
  expect(390 - mobileCreate!.x - mobileCreate!.width).toBeCloseTo(20, 0);
  await expect(page.getByText('1w', { exact: true })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Start new chat in Research' })).toBeHidden();
});

test('project creation from search keeps the entered name editable', async ({ page }) => {
  await fixture(page);
  await page.route('**/api/v2/projects*', (route) =>
    route.fulfill({
      json: { projects: [{ id: 'example', name: 'Calculus', updatedAt: '2026-10-01' }] },
    }),
  );
  await page.goto('/projects');
  await page.getByRole('searchbox').fill('Physics');
  await page.getByText('Create with this name').click();
  await expect(page.getByRole('dialog').getByLabel('Name', { exact: false }).first()).toHaveValue(
    'Physics',
  );
});

test('settings search shows one focus ring and keeps keyboard navigation', async ({ page }) => {
  const { errors } = await fixture(page);
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/settings');
    const search = page.getByRole('searchbox', { name: 'Search settings' });
    const group = search.locator('..');
    await search.hover();
    await search.focus();
    await expect(group).toHaveCSS('box-shadow', /0px 0px 0px 2px/);
    await expect(search).toHaveCSS('outline-style', 'none');
    await search.fill('Display');
    await page.getByRole('button', { name: 'Clear search', exact: true }).click();
    await expect(search).toBeFocused();
    await expect(search).toHaveValue('');
    await search.fill('Display');
    await search.press('Enter');
    await expect(page).toHaveURL(/settings\/display$/);
  }
  expect(errors).toEqual([]);
});

test('review surfaces keep selections scoped and locate actual settings', async ({
  page,
}, testInfo) => {
  const { errors } = await fixture(page);
  await page.addInitScript(() => localStorage.setItem('mantine-color-scheme-value', 'auto'));
  await page.addInitScript(() =>
    localStorage.setItem(
      'socrates-web-preferences',
      JSON.stringify({ state: { language: 'zh' }, version: 0 }),
    ),
  );
  await page.route('**/api/mistakes**', (route) =>
    route.fulfill({ json: { items: [], total: 0 } }),
  );
  await page.route('**/api/knowledge-boundary**', (route) =>
    route.fulfill({
      json: { items: [], summary: { total: 0, fuzzy: 0, blank: 0, internalized: 0 } },
    }),
  );
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    for (const path of ['library', 'learning/mistakes', 'settings', '']) {
      await page.goto('/' + path);
      if (path === 'settings') {
        const search = page.getByLabel('搜索设置');
        await search.fill('回答语言');
        await search.press('Enter');
        await expect(page.locator('[data-setting="回答语言"]')).toBeInViewport();
        await expect(page.locator('[data-setting="回答语言"] :focus')).toHaveCount(1);
        if (width === 390) {
          const languageTrigger = page.getByRole('button', { name: /回答语言/ });
          expectTouchTarget(await languageTrigger.boundingBox());
        }
      } else if (!path) {
        await page.getByRole('button', { name: '工具与附件' }).click();
        await expect(page.getByRole('menu', { name: '工具与附件' })).toBeVisible();
      } else if (path === 'library') {
        await expect(page.getByRole('button', { name: '上传文件' })).toBeInViewport();
      } else
        await expect(page.getByRole('heading', { name: '学习中心', exact: true })).toBeVisible();
      for (const colorScheme of ['dark', 'light'] as const) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator('html')).toHaveAttribute(
          'data-theme',
          colorScheme,
        );
        await page.evaluate(() => document.fonts.ready);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        ).toBeTruthy();
        await page.screenshot({
          path: testInfo.outputPath(
            [path.split('/')[0] || 'tools', width, colorScheme].join('-') + '.png',
          ),
          animations: 'disabled',
        });
      }
    }
  }
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 667 });
    await page.goto('/library');
    const [picker] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: '上传', exact: true }).click(),
    ]);
    expect(picker.isMultiple()).toBe(true);
    await expect(page.getByRole('button', { name: '上传文件', exact: true })).toBeInViewport({
      ratio: 1,
    });
    await page.screenshot({
      path: testInfo.outputPath('short-' + width + '.png'),
      animations: 'disabled',
    });
  }
  await page.route('**/api/v2/files?*', (route) =>
    route.fulfill({
      json: {
        files: [
          { id: 'notes', name: 'notes.pdf', mimeType: 'application/pdf', size: 12 },
          { id: 'image', name: 'image.png', mimeType: 'image/png', size: 12 },
        ],
      },
    }),
  );
  await page.goto('/library');
  await page.getByLabel('选择 notes.pdf').locator('xpath=ancestor::label').click();
  await expect(page.getByText('已选 1 项')).toBeVisible();
  await page.getByRole('button', { name: '筛选资料空间' }).click();
  await page.getByRole('menuitemradio', { name: '图像', exact: true }).click();
  await expect(page.getByText('已选 1 项')).toHaveCount(0);
  await page.getByRole('button', { name: '图像', exact: true }).click();
  await expect(page.getByLabel('选择 notes.pdf')).not.toBeChecked();
  expect(errors).toEqual([]);
});

test('phone generating composer keeps the compact shell', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  let finishResponse = () => {};
  const holdResponse = new Promise<void>((resolve) => {
    finishResponse = resolve;
  });
  const { errors } = await fixture(page, holdResponse);
  await seedMediumEffort(page);
  await page.goto('/');
  const input = page.getByRole('textbox', { name: 'Ask anything' });
  await input.fill('Explain derivatives.');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByRole('button', { name: 'Stop generating' })).toBeVisible();
  const composer = page.locator('[data-composer-root]');
  await expect.poll(async () => (await composer.boundingBox())?.height ?? 0).toBeGreaterThan(0);
  const generatingHeight = (await composer.boundingBox())!.height;
  expect(generatingHeight).toBeGreaterThanOrEqual(84);
  expect(generatingHeight).toBeLessThanOrEqual(116);
  await expect(composer).toHaveCSS('border-radius', '28px');
  const followUp = page.getByRole('textbox', { name: 'Follow up' });
  await expect(followUp).toBeVisible();
  await followUp.focus();
  await expect
    .poll(async () => (await composer.boundingBox())?.height ?? 0)
    .toBeGreaterThanOrEqual(84);
  expect((await composer.boundingBox())!.height).toBeLessThanOrEqual(116);
  await expect(page.getByRole('button', { name: /Reasoning effort:/ })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 844 });
  await expect
    .poll(async () => (await composer.boundingBox())?.height ?? 0)
    .toBeGreaterThanOrEqual(84);
  expect((await composer.boundingBox())!.height).toBeLessThanOrEqual(140);
  await page.screenshot({
    path: testInfo.outputPath('mobile-generating.png'),
    animations: 'disabled',
  });
  finishResponse();
  expect(errors).toEqual([]);
});

test('local UI stays interactive from the first streamed control through commit', async ({
  page,
}, testInfo) => {
  const { errors } = await fixture(page);
  await page.route('**/api/v2/intelligent-ui/image?*', (route) =>
    route.fulfill({ contentType: 'image/png', body: readFileSync('public/logo.png') }),
  );
  await page.addInitScript(() => {
    const original = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (!String(input).endsWith('/api/v2/chat/stream')) return original(input, init);
      return Promise.resolve(
        new Response(
          new ReadableStream({
            start(controller) {
              const emit = (name: string, data: unknown) =>
                controller.enqueue(
                  new TextEncoder().encode(
                    'event: ' + name + '\ndata: ' + JSON.stringify(data) + '\n\n',
                  ),
                );
              let seq = 0;
              const call = { id: 'recipe', name: 'render_intelligent_ui' };
              const turn = (type: string, fields: object) =>
                emit('turn_event', {
                  version: 1,
                  turnId: 'recipe-turn',
                  at: 1,
                  seq: ++seq,
                  type,
                  surfaceId: call.id,
                  ...fields,
                });
              const nodes = [
                { id: 'jsx_0', type: 'panel', title: '配方 Recipe', state: { n: 3 } },
                {
                  id: 'jsx_1',
                  type: 'slider',
                  parent: 'jsx_0',
                  label: 'Servings',
                  bind: 'n',
                  min: 1,
                  max: 12,
                },
                {
                  id: 'jsx_2',
                  type: 'text',
                  parent: 'jsx_0',
                  text: {
                    op: 'concat',
                    args: ['Flour ', { op: 'mul', args: [{ state: 'n' }, 75] }, ' g'],
                  },
                },
                {
                  id: 'vm',
                  type: 'ui-program',
                  parent: 'jsx_0',
                  source:
                    'const [n,setN]=useSharedState("batch",1); if([typeof fetch,typeof document,typeof postMessage,typeof localStorage,typeof process,typeof require,typeof importScripts,typeof WebSocket,typeof XMLHttpRequest].some(x=>x!=="undefined")) throw Error(); render(h("text",null,"Total ",[1,2,3].reduce((a,b)=>a+b)*n));render(h("button",{onClick:()=>setN(v=>v+1)},"Double batch"));',
                },
                {
                  id: 'photo',
                  type: 'image-gallery',
                  parent: 'jsx_0',
                  photoQuery: 'bagels',
                  images: [],
                  photoDone: false,
                },
                {
                  id: 'hit',
                  type: 'image-gallery',
                  photoQuery: 'logo',
                  images: [] as unknown[],
                  photoDone: false,
                  parent: 'jsx_0',
                },
                {
                  id: 'mirror',
                  type: 'ui-program',
                  parent: 'jsx_0',
                  source: `
                  const [n,setN]=useSharedState("batch",1);
                  const [reverse,swap]=useState(false);
                  const [visible,toggle]=useState(true);
                  function Item({name}) {
                    const [checked,set]=useState(false);
                    return h("checkbox",{label:name,checked,onChange:set});
                  }
                  const names=reverse?["Salt","Flour"]:["Flour","Salt"];
                  render(h("stack",null,h("badge",null,"Batches "+n),
                    h("grid",{columns:2},names.filter(name=>visible||name!=="Flour").map(name=>h(Item,{key:name,name}))),
                    h("button",{onClick:()=>swap(!reverse)},"Reverse ingredients"),
                    h("button",{onClick:()=>toggle(!visible)},visible?"Hide flour":"Show flour"),
                    h("button",{onClick:()=>setN(n+1)},"Add batch")));
                `,
                },
                { id: 'loop', type: 'ui-program', parent: 'jsx_0', source: 'while(true){}' },
              ];
              emit('tool_call_delta', { ...call, arguments: '{"nodes":[' });
              turn('ui.begin', { toolCallId: call.id, textOffset: 0 });
              for (const node of nodes.slice(0, 2)) turn('ui.add', { node });
              window.addEventListener(
                'recipe-ready',
                () => {
                  for (const node of nodes.slice(2, 6)) turn('ui.add', { node });
                },
                { once: true },
              );
              window.addEventListener(
                'photo-ready',
                () => {
                  const hit = {
                    photoDone: true,
                    images: [
                      {
                        src: '/api/v2/intelligent-ui/image?url=fixture',
                        alt: 'Sample logo',
                        sourceUrl: 'https://example.org/logo',
                      },
                    ],
                  };
                  turn('ui.add', { node: nodes[6] });
                  Object.assign(nodes[5], hit);
                  turn('ui.patch', { nodeId: 'hit', props: hit });
                  nodes[4].photoDone = true;
                  turn('ui.patch', { nodeId: 'photo', props: { photoDone: true } });
                },
                { once: true },
              );
              window.addEventListener(
                'recipe-commit',
                () => {
                  emit('tool_use', [{ ...call, input: { nodes } }]);
                  turn('ui.commit', { nodes });
                  emit('tool_result', { ...call, ok: true, status: 'completed' });
                  controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
                  controller.close();
                },
                { once: true },
              );
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
      );
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Temporary chat', exact: true }).click();
  const composer = page.getByRole('textbox', { name: 'Ask anything' });
  await composer.fill('Scale my recipe');
  await composer.press('Enter');
  const slider = page.getByRole('slider', { name: /Servings/ });
  await slider.press('ArrowRight', { timeout: 6000 });
  await page.evaluate(() => window.dispatchEvent(new Event('recipe-ready')));
  await expect(page.getByText('Flour 300 g')).toBeVisible();
  await expect(page.getByText('Finding images…')).toHaveCount(2);
  await page.getByRole('button', { name: 'Double batch' }).click({ timeout: 8000 });
  await expect(page.getByText('Total 12')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('photo-ready')));
  await expect(page.getByText('Image unavailable.')).toBeVisible();
  await expect(page.getByText('Batches 2')).toBeVisible();
  const flour = page.getByRole('switch', { name: 'Flour' });
  await flour.press('Space', { timeout: 4000 });
  await expect(flour).toBeChecked();
  await page.getByRole('button', { name: 'Reverse ingredients' }).click();
  await expect(page.getByRole('switch').first()).toHaveAccessibleName('Salt');
  await expect(flour).toBeChecked();
  await expect(page.getByRole('img', { name: 'Sample logo' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Image source' })).toHaveAttribute(
    'href',
    'https://example.org/logo',
  );
  await page.evaluate(() => window.dispatchEvent(new Event('recipe-commit')));
  await expect(page.getByText('Interactive view stopped.')).toBeVisible();
  await expect(page.getByText('Total 12')).toBeVisible();
  await expect(flour).toBeChecked();
  await page.getByRole('button', { name: 'Add batch' }).click();
  await expect(page.getByText('Total 18')).toBeVisible();
  await page.getByRole('button', { name: 'Hide flour' }).click();
  await expect(flour).toHaveCount(0);
  await page.getByRole('button', { name: 'Show flour' }).click();
  await expect(flour).toBeVisible();
  await expect(flour).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Stop generating' })).toHaveCount(0);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(page.getByText('Flour 300 g')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('recipe-' + width + '.png') });
  }
  await slider.press('ArrowRight');
  await expect(page.getByText('Flour 375 g')).toBeVisible();
  expect(errors).toEqual([]);
});

test('inline exploration keeps controls, focus and live chart through commit', async ({
  page,
}, testInfo) => {
  const { errors } = await fixture(page);
  const source = INLINE_UI_EXAMPLES.find((example) => example.id === 'bounce-height')!.source.replace(
    '</panel>',
    '<button when={h>10} followUp="推导反弹高度公式">推导反弹高度公式</button>\n</panel>',
  );
  const h = { state: 'h' };
  const r = { state: 'r' };
  const height = (i: number) => ({
    op: 'mul',
    args: [h, { op: 'pow', args: [r, i] }],
  });
  const nodes = [
    {
      type: 'panel',
      title: '弹球的反弹高度',
      state: { h: 10, r: 0.75 },
      description: '每次反弹都回到上一次高度的固定比例。',
    },
    {
      type: 'choice',
      label: '反弹比例',
      bind: 'r',
      options: [50, 75, 90].map((percent) => ({ label: percent + '%', value: percent / 100 })),
    },
    { type: 'slider', label: '起始高度', min: 1, max: 20, step: 0.5, bind: 'h', unit: 'm' },
    { type: 'metric', label: '第 5 次反弹', value: height(5), unit: 'm', highlight: true },
    { type: 'metric', label: '累计下降', value: { op: 'sub', args: [h, height(5)] }, unit: 'm' },
    {
      type: 'chart',
      title: '每次反弹的最高点（米）',
      kind: 'line',
      points: Array.from({ length: 6 }, (_, i) => ({
        label: i ? String(i) : '起点',
        value: height(i),
      })),
    },
    {
      type: 'button',
      label: '推导反弹高度公式',
      when: { op: 'gt', args: [h, 10] },
      action: { type: 'follow_up', text: '推导反弹高度公式' },
    },
  ].map((node, i) => ({ ...node, id: 'jsx_' + i, ...(i ? { parent: 'jsx_0' } : {}) }));
  await page.setViewportSize({ width: 1280, height: 920 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(
    ({ source, nodes }) => {
      localStorage.setItem(
        'socrates-web-preferences',
        JSON.stringify({ state: { language: 'zh' }, version: 0 }),
      );
      localStorage.setItem('mantine-color-scheme-value', 'auto');
      const original = window.fetch.bind(window);
      window.fetch = (input, init) => {
        if (!String(input).endsWith('/api/v2/chat/stream')) return original(input, init);
        return Promise.resolve(
          new Response(
            new ReadableStream({
              start(controller) {
                let seq = 0;
                const encoder = new TextEncoder();
                const send = (data: unknown, name?: string) =>
                  controller.enqueue(
                    encoder.encode(
                      (name ? 'event: ' + name + '\n' : '') +
                        'data: ' +
                        JSON.stringify(data) +
                        '\n\n',
                    ),
                  );
                const surfaceId = 'inline-bounce-1';
                const turn = (type: string, fields: object) =>
                  send(
                    { version: 1, turnId: 'bounce', at: 1, seq: ++seq, type, surfaceId, ...fields },
                    'turn_event',
                  );
                const split = source.indexOf('<metric');
                send({ delta: '```sui\n' + source.slice(0, split) });
                turn('ui.begin', { toolCallId: surfaceId, origin: 'inline', textOffset: 0 });
                for (const node of nodes.slice(0, 3)) turn('ui.add', { node });
                window.addEventListener(
                  'add-plot',
                  () => {
                    send({ delta: source.slice(split) });
                    for (const node of nodes.slice(3)) turn('ui.add', { node });
                  },
                  { once: true },
                );
                window.addEventListener(
                  'commit-plot',
                  () => {
                    send({ delta: '\n```\n' });
                    turn('ui.commit', { nodes });
                    send({ delta: '固定起始高度，试试把反弹比例从 50% 调到 90%。' });
                    controller.enqueue(encoder.encode('data: [DONE]\n\n'));
                    controller.close();
                  },
                  { once: true },
                );
              },
            }),
            { headers: { 'content-type': 'text/event-stream' } },
          ),
        );
      };
    },
    { source, nodes },
  );
  await page.goto('/');
  await expect(page).toHaveTitle(/Socrates/i);
  await page.getByRole('button', { name: '临时对话', exact: true }).click();
  const composer = page.getByRole('textbox', { name: '有什么想问的？' });
  await composer.fill('小球反弹 5 次后有多高？让我试试不同的反弹比例。');
  await composer.press('Enter');
  const surface = page.locator('[data-surface]');
  const slider = surface.getByRole('slider', { name: '起始高度' });
  const exact = surface.getByRole('textbox', { name: '起始高度精确值' });
  const followUp = surface.getByRole('button', { name: '推导反弹高度公式' });
  await expect(surface).toHaveCount(1);
  await slider.press('ArrowRight');
  await page.evaluate(() => window.dispatchEvent(new Event('add-plot')));
  await expect(surface.getByText('第 5 次反弹')).toBeVisible();
  await expect(followUp).toHaveCount(0);
  await expect(slider).toBeFocused();
  await expect(exact).toHaveValue('10.5');
  await exact.fill('26');
  await exact.press('Enter');
  await expect(surface.getByRole('alert')).toContainText('1 到 20');
  await exact.press('Escape');
  await expect(exact).toHaveValue('10.5');
  await exact.fill('12.6');
  await exact.press('Enter');
  await expect(exact).toHaveValue('12.5');
  const plot = surface.locator('[role="img"] svg');
  await expect(plot).toContainText('2.97');
  const original = await plot.elementHandle();
  await surface.screenshot({
    path: testInfo.outputPath('bounce-preview.png'),
    animations: 'disabled',
  });
  await page.evaluate(() => window.dispatchEvent(new Event('commit-plot')));
  await expect(followUp).toBeVisible();
  await expect(exact).toBeFocused();
  await expect(exact).toHaveValue('12.5');
  await expect(surface).toHaveCount(1);
  await expect(page.getByText('弹球的反弹高度', { exact: true })).toHaveCount(1);
  await expect(page.locator('[data-author="assistant"]')).not.toContainText('useState');
  await expect(page.getByText('已生成交互视图')).toHaveCount(0);
  const chart = surface.getByRole('img', { name: '每次反弹的最高点（米）' });
  await chart.press('ArrowRight');
  await expect(surface.locator('[aria-live="polite"]')).toContainText('12.5');
  await chart.press('Escape');
  await surface.getByRole('radio', { name: '50%' }).click();
  await expect(surface).toContainText('0.39');
  await surface.getByRole('radio', { name: '数据', exact: true }).click();
  const data = surface.getByRole('region', { name: '图形数据' });
  await expect(data).toContainText('6.25');
  await surface.getByRole('radio', { name: '90%' }).click();
  await expect(data).toContainText('11.25');
  await surface.screenshot({
    path: testInfo.outputPath('bounce-data.png'),
    animations: 'disabled',
  });
  await surface.getByRole('radio', { name: '图表', exact: true }).click();
  await expect(plot).toBeVisible();
  expect(await plot.evaluate((element, prev) => element === prev, original)).toBe(true);
  await surface.getByRole('button', { name: '重置交互结果' }).click();
  await expect(followUp).toHaveCount(0);
  await expect(exact).toHaveValue('10');
  await expect(plot).toContainText('2.37');
  const track = surface.locator('[data-slot="slider-track"]');
  const thumb = surface.locator('[data-slot="slider-thumb"]');
  const handle = (await thumb.boundingBox())!;
  const rail = (await track.boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(rail.x + rail.width, rail.y + rail.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(exact).toHaveValue('20');
  await expect(plot).toContainText('4.75');
  await surface.getByRole('button', { name: '重置交互结果' }).click();
  await expect(plot).toContainText('2.37');
  await surface.getByRole('button', { name: '展开交互结果' }).click();
  await expect(surface.getByRole('button', { name: '收起交互结果' })).toBeVisible();
  await surface.getByRole('button', { name: '收起交互结果' }).click();
  expect(await plot.evaluate((element, prev) => element === prev, original)).toBe(true);
  await page.mouse.move(0, 0);
  for (const width of [1280, 390, 320]) {
    if (width !== 1280) {
      await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
      await page.setViewportSize({ width, height: 844 });
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      expectTouchTarget(await exact.boundingBox());
      expectTouchTarget(await surface.getByRole('radio', { name: '75%' }).boundingBox());
    }
    const selected = surface.getByRole('radio', { name: '75%' });
    await expect(selected).toBeChecked();
    const fill = await selected.evaluate((element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return {
        height:
          rect.height - parseFloat(style.borderTopWidth) - parseFloat(style.borderBottomWidth),
        width: rect.width - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth),
      };
    });
    expect(fill.height).toBeLessThanOrEqual(28);
    expect(fill.width).toBeLessThan(50);
    const readout = await exact.evaluate((input) => {
      const style = getComputedStyle(input);
      const rect = input.getBoundingClientRect();
      return {
        height:
          rect.height - parseFloat(style.borderTopWidth) - parseFloat(style.borderBottomWidth),
        width: rect.width,
      };
    });
    expect(readout.height).toBeLessThanOrEqual(28);
    expect(readout.width).toBeLessThanOrEqual(58);
    await surface.evaluate((element) =>
      element.scrollIntoView({ block: 'start', behavior: 'instant' }),
    );
    await expect
      .poll(() => surface.evaluate((element) => element.scrollWidth - element.clientWidth))
      .toBeLessThanOrEqual(1);
    await surface.screenshot({
      path: testInfo.outputPath('bounce-' + width + '.png'),
      animations: 'disabled',
    });
    await page.screenshot({
      path: testInfo.outputPath('thread-' + width + '.png'),
      animations: 'disabled',
    });
  }
  await page.emulateMedia({ forcedColors: 'active' });
  const selectedFill = await surface
    .getByRole('radio', { name: '75%' })
    .evaluate((button) => getComputedStyle(button).backgroundColor);
  await expect(surface.getByRole('radio', { name: '50%' })).not.toHaveCSS(
    'background-color',
    selectedFill,
  );
  await slider.press('ArrowLeft');
  await expect(exact).toHaveValue('9.5');
  await expect(plot).toContainText('2.25');
  await surface.screenshot({
    path: testInfo.outputPath('bounce-contrast.png'),
    animations: 'disabled',
  });
  expect(errors).toEqual([]);
});

test('reply overflow offers one regenerate action and invokes the current turn', async ({ page }) => {
  const { errors } = await fixture(page);
  let requests = 0;
  await page.route('**/api/v2/chat/stream', (route) => {
    requests += 1;
    return route.fulfill({
      contentType: 'text/event-stream',
      body: 'data: {"delta":"A freshly generated explanation."}\n\ndata: [DONE]\n\n',
    });
  });
  await page.goto(`/chat/${richId}`);
  const more = page.locator('[data-author="assistant"]').last().getByRole('button', { name: 'More actions' });
  await more.click();
  const menu = page.getByRole('menu', { name: 'More actions' });
  const regenerate = menu.getByRole('menuitem', { name: 'Regenerate', exact: true });
  await expect(regenerate).toHaveCount(1);
  await regenerate.click();
  await expect.poll(() => requests).toBe(1);
  expect(errors).toEqual([]);
});

test.describe('phone header touch targets', () => {
  test.use({ hasTouch: true });
  test('phone header icon actions keep reachable edges without overlapping', async ({ page }, testInfo) => {
    await fixture(page);
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      for (const route of ['/', '/chat/' + richId]) {
        await page.goto(route);
        const header = page.locator('header[data-chat-header]:visible');
        const nav = header.getByRole('button', { name: 'Open navigation' });
        await expect(nav).toBeVisible();
        await expect(page.locator('[data-composer-root]')).toBeVisible();
        const actions = header.getByRole('button');
        for (const action of await actions.all()) {
          const name = await action.getAttribute('aria-label');
          const rect = await action.boundingBox();
          expectTouchTarget(rect);
          const reached = await action.evaluate((node) => {
            const { x, y, width, height } = node.getBoundingClientRect();
            const cx = x + width / 2;
            const cy = y + height / 2;
            return [[cx - 21, cy], [cx + 21, cy], [cx, cy - 21], [cx, cy + 21]].every(
              ([px, py]) => node.contains(document.elementFromPoint(px!, py!)),
            );
          });
          expect(reached, name ?? 'header action').toBe(true);
        }
        if (width === 320) {
          await header.screenshot({
            path: testInfo.outputPath(route === '/' ? 'home-320.png' : 'thread-320.png'),
            animations: 'disabled',
          });
        }
        const box = (await nav.boundingBox())!;
        await page.touchscreen.tap(box.x + box.width / 2 - 21, box.y + box.height / 2);
        const drawer = page.getByRole('dialog', { name: 'Navigation' });
        await expect(drawer).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(drawer).toBeHidden();
      }
    }
  });
});
test('recover a recorded voice clip when the server changes availability', async ({ page }) => {
  await page.setViewportSize({width:390,height:844});
  const chat = await fixture(page);
  await seedMediumEffort(page);
  let uploads = 0;
  const recorded: Buffer[] = [];
  await page.route('**/api/v2/stt', async route => {
    if(route.request().method()==='GET') return route.fulfill({json:{ok:true}});
    uploads++;
    const request = route.request();
    const form = await new Response(new Uint8Array(request.postDataBuffer()!), { headers: { 'content-type': request.headers()['content-type'] } }).formData();
    recorded.push(Buffer.from(await (form.get('audio') as Blob).arrayBuffer()));
    return uploads===1 ? route.fulfill({status:501,json:{error:'stt_unavailable'}})
      : route.fulfill({json:{text:'Recovered spoken draft'}});
  });
  await page.addInitScript(()=>{
    Object.defineProperty(window,'SpeechRecognition',{value:undefined,configurable:true});
    Object.defineProperty(window,'webkitSpeechRecognition',{value:undefined,configurable:true});
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx=new AudioContext();
      const out=ctx.createMediaStreamDestination();
      const tone=ctx.createOscillator();
      tone.connect(out);
      tone.start();
      tone.stop(ctx.currentTime+0.4);
      return out.stream;
    };
  });
  await page.goto('/');
  const input=page.getByRole('textbox',{name:'Ask anything'});
  const form=page.locator('[data-composer-root]');
  await page.getByRole('button',{name:'Dictate',exact:true}).click();
  await expect(form.locator('canvas')).toBeVisible();
  await page.waitForFunction(()=>{
    const canvas=document.querySelector<HTMLCanvasElement>('[data-composer-root] canvas');
    return canvas?.getContext('2d')?.getImageData(0,0,canvas.width,canvas.height/2-2).data.some(Boolean);
  });
  await form.getByRole('button',{name:'Transcribe and send'}).click();
  await expect.poll(()=>uploads).toBe(1);
  await expect(form.getByRole('button',{name:'Transcribe recording'})).toBeVisible();
  await expect(form.getByRole('status')).toHaveText('Could not transcribe. Retry or cancel.');
  await form.getByRole('button',{name:'Transcribe recording'}).click();
  await expect(input).toHaveValue('Recovered spoken draft');
  expect(uploads).toBe(2);
  expect(recorded[0].byteLength).toBeGreaterThan(256);
  expect(recorded[1]).toEqual(recorded[0]);
  expect(chat.wasSent()).toBe(false);
});

test('ungraded practice reveals accessible feedback and retries without grading', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fixture(page, undefined, richId);
  const surface = {
    version: 1,
    nodes: [
      {
        id: 'recorded-question',
        type: 'learning',
        kind: 'quiz',
        graded: false,
        q: 'Which learning method would you choose?',
        options: [
          {
            letter: 'A',
            text: 'Practice first',
            explanation: 'Practice gives immediate feedback.',
          },
          { letter: 'B', text: 'Review first', explanation: 'Review connects concepts.' },
        ],
        explanation: 'Both methods can help you learn.',
      },
    ],
  };
  await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
    route.fulfill({
      json: {
        id: richId,
        title: 'Learning practice',
        messages: [
          { id: 'recorded-user', role: 'user', rawText: 'Give me practice.' },
          {
            id: 'recorded-reply',
            role: 'assistant',
            rawText: '```sui\n' + JSON.stringify(surface) + '\n```',
          },
        ],
      },
    }),
  );
  let mistakes = 0;
  await page.route('**/api/mistakes', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    mistakes += 1;
    return route.fulfill({ json: { id: 'unexpected' } });
  });
  await page.goto(`/chat/${richId}`);
  const quiz = page.locator('[data-learn-kind="quiz"]');
  const a = quiz.getByRole('button', { name: /Practice first/ });
  const feedback = quiz.getByRole('group', { name: 'Answer feedback' });
  const retry = feedback.getByRole('button', { name: 'Try again' });
  await expect(quiz.getByRole('button', { name: 'Check answer' })).toHaveCount(0);
  for (const [key, description] of [
    ['Enter', 'Practice gives immediate feedback.'],
    ['b', 'Review connects concepts.'],
  ] as const) {
    await a.press(key);
    await expect(feedback).toBeFocused();
    await expect(feedback).toHaveAccessibleDescription(description);
    await expect(feedback.locator('output')).toHaveCount(1);
    await expect(feedback.getByText('Answer selected (not graded)')).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(retry).toBeFocused();
    await retry.press('Enter');
    await expect(feedback).toHaveCount(0);
    await expect(a).toBeFocused();
  }
  await a.click();
  await expect(feedback).toBeVisible();
  await expect(a).toBeFocused();
  expect(mistakes).toBe(0);
});

for (const width of [390, 1280]) {
  test(`recovery preserves a committed surface and citation through older snapshots at ${width}px`, async ({page}, testInfo) => {
    await page.setViewportSize({width, height: 844});
    const { errors } = await fixture(page);
    const messageId = 'recover-answer';
    const prefix = 'The measured value is 42.';
    const source = { id: 'source-1', url: 'https://example.test/measurement', title: 'Measurements', snippet: 'Value 42' };
    const base = { version: 1, turnId, lifecycle: 'live', generation: 'streaming', seq: 1, activities: [], uiSurfaces: [] };
    const saved = {
      ...base, seq: 5, sources: [source],
      citations: [{ id: 'cite-1', sourceId: source.id }],
      claims: [{ id: 'claim-1', start: 0, end: prefix.length, quote: prefix, citationIds: ['cite-1'] }],
      uiSurfaces: [{
        id: 'measurement', toolCallId: 'measurement', textOffset: prefix.length,
        phase: 'committed', revision: 0, nodes: [{ id: 'value', type: 'text', text: 'Measured result: 42' }],
      }],
    };
    await page.addInitScript(({sessionId, turnId, messageId}) => {
      sessionStorage.setItem('socrates-next-turn:' + sessionId, JSON.stringify({turnId, assistantId: messageId}));
      const timer = window.setTimeout;
      window.setTimeout = ((handler: TimerHandler, delay?: number, ...args: unknown[]) => timer(handler, delay === 800 ? 1 : delay, ...args)) as typeof timer;
    }, {sessionId: richId, turnId, messageId});
    await page.route(`**/api/v2/sessions/${richId}?*`, (route) =>
      route.fulfill({json: {id: richId, title: 'Recovered measurement', messages: [
        {id: 'recover-question', role: 'user', rawText: 'Show the measured value.'},
        {id: messageId, role: 'assistant', rawText: prefix, turnRuntime: saved},
      ]}}));
    let recovered = false;
    let reads = 0;
    let posts = 0;
    await page.route('**/api/v2/chat/stream', (route) => { posts += 1; return route.abort(); });
    await page.route(`**/api/v2/chat-turns/${turnId}**`, (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/events')) return route.fulfill({status: 503, json: {message:'Offline'}});
      reads += 1;
      if (recovered) return route.fulfill({json: {turn: {
        status: 'completed', fullText: prefix + ' Verified.',
        turnRuntime: {...saved, seq: 6, lifecycle: 'done', generation: 'done',
          uiSurfaces: [{...saved.uiSurfaces[0], revision: 1, nodes: [{id: 'value', type: 'text', text: 'Measured result: 43'}]}]},
      }}});
      // The first replay is behind the session's persisted runtime.
      if (reads === 1) return route.fulfill({json: {turn: {status: 'running', fullText: prefix, turnRuntime: base}}});
      return route.fulfill({status: 503, json: {message: 'Offline'}});
    });
    await page.goto('/chat/' + richId);
    const button = page.getByRole('button', {name: 'Reconnect', exact: true});
    await expect(button).toBeVisible({timeout: 20000});
    await expect(page.getByText('Measured result: 42', {exact: true})).toBeVisible();
    await expect(page.getByText(prefix, {exact: false}).first()).toBeVisible();
    await expect(page.getByRole('button', {name: /Measurements/})).toBeVisible();
    expect(await page.evaluate((id) => sessionStorage.getItem('socrates-next-turn:' + id), richId)).toBeTruthy();
    await page.screenshot({path: testInfo.outputPath('pending-' + width + '.png')});
    recovered = true;
    await button.click();
    await expect(page.getByText('Measured result: 43', {exact: true})).toBeVisible();
    await expect(page.getByText('Verified.', {exact: false}).first()).toBeVisible();
    await expect(page.getByRole('button', {name: /Measurements/})).toBeVisible();
    await expect.poll(() => page.evaluate((id) => sessionStorage.getItem('socrates-next-turn:' + id), richId)).toBeNull();
    expect(posts).toBe(0);
    expect(errors).toEqual([]);
    await page.screenshot({path: testInfo.outputPath('recovered-' + width + '.png')});
  });
}

for (const { mode, pageNumber, errorCode, heading, answer } of [
  { mode: 'live', pageNumber: 21, errorCode: 'pdf_text_unavailable',
    heading: 'PDF text unavailable', answer: 'I could not read that page. Please provide a page image.' },
  { mode: 'saved', pageNumber: 21, errorCode: 'pdf_text_unavailable',
    heading: 'PDF text unavailable', answer: 'I could not read that page. Please provide a page image.' },
  { mode: 'saved', pageNumber: 23, errorCode: 'pdf_page_out_of_range',
    heading: 'Page not in PDF', answer: 'The PDF has 22 pages. Which page did you mean?' },
  { mode: 'saved', pageNumber: 301, errorCode: 'pdf_page_not_parsed',
    heading: 'PDF page beyond reading limit', answer: 'Please provide a smaller PDF containing page 301.' },
]) {
  test(`unavailable PDF text is not reported as read (${mode}, ${errorCode})`, async ({ page }, testInfo) => {
    const { errors } = await fixture(page);
    await page.setViewportSize({ width: mode === 'live' ? 390 : 1280, height: 844 });
    const outcome = {
      ok: false, status: 'failed', errorCode, retryable: false,
      userMessage: '未能提取所请求的 PDF 文本', returnedChars: 0, output: '',
    };
    const call = { id: 'pdf-read', name: 'read_attachment',
      input: { fileId: '218eb329-47b2-456f-8bc1-726bf43563be', question: 'Read page ' + pageNumber } };
    if (mode === 'live') {
      await page.addInitScript(({ call, outcome, answer }) => {
        const fetch = window.fetch.bind(window);
        window.fetch = (input, init) => {
          if (!String(input).endsWith('/api/v2/chat/stream')) return fetch(input, init);
          const encoder = new TextEncoder();
          return Promise.resolve(new Response(new ReadableStream({
            start(controller) {
              const emit = (name: string, value: unknown) => controller.enqueue(
                encoder.encode('event: ' + name + '\ndata: ' + JSON.stringify(value) + '\n\n'));
              emit('tool_use', [call]);
              window.addEventListener('fixture-read-unavailable', () => {
                emit('tool_result', { id: call.id, ...outcome });
                controller.enqueue(encoder.encode('data: ' + JSON.stringify({ delta: answer }) + '\n\ndata: [DONE]\n\n'));
                controller.close();
              }, { once: true });
            },
          }), { headers: { 'Content-Type': 'text/event-stream' } }));
        };
      }, { call, outcome, answer });
      await page.goto('/');
      await page.getByRole('button', { name: 'Temporary chat' }).click();
      await page.getByRole('textbox', { name: 'Ask anything' }).fill('Read page ' + pageNumber);
      await page.getByRole('button', { name: 'Send message' }).click();
      await expect(page.locator('[data-author="assistant"]').last()).toContainText('Reading file');
      await page.evaluate(() => window.dispatchEvent(new Event('fixture-read-unavailable')));
    } else {
      // Saved records keep status and the error code, not the provider's private detail.
      await page.route(`**/api/v2/sessions/${richId}?*`, route => route.fulfill({ json: {
        id: richId, title: 'PDF read',
        messages: [
          { id: 'pdf-question', role: 'user', rawText: 'Read page ' + pageNumber },
          { id: 'pdf-answer', role: 'assistant', rawText: answer, toolCalls: [
            { ...call, status: outcome.status, isError: !outcome.ok,
              errorCode: outcome.errorCode, retryable: outcome.retryable,
              output: '[file: "scanned.pdf"]\nInternal PDF diagnostics not for display.' },
          ] },
        ],
      }}));
      await page.goto('/chat/' + richId);
    }
    const reply = page.locator('[data-author="assistant"]').last();
    await expect(reply.getByText(answer, { exact: true })).toBeVisible();
    const trace = reply.locator('[data-tool-run-trace]');
    await expect(trace).toContainText(heading);
    await expect(trace).not.toContainText('Read a file');
    await expect(reply).not.toContainText(errorCode);
    await expect(reply).not.toContainText('Internal PDF diagnostics not for display.');
    await expect(reply).not.toContainText('Some tool steps could not finish.');
    await expect(reply.getByRole('button', { name: 'Retry reply' })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath(`pdf-unavailable-${mode}-${pageNumber}.png`) });
    expect(errors).toEqual([]);
  });
}


test('library refreshes after the last file in a partially failed batch finishes', async ({ page }) => {
  const { errors } = await fixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  let releaseFailure!: () => void;
  const failedUpload = new Promise<void>((resolve) => { releaseFailure = resolve; });
  let releaseSlow!: () => void;
  const slowUpload = new Promise<void>((resolve) => { releaseSlow = resolve; });
  const file = { id: 'late-upload', name: 'late.txt', mimeType: 'text/plain', size: 4, kind: 'file' };
  let stored = false;
  let rejected = false;
  let started = false;
  await page.route('**/api/v2/files?*', (route) =>
    route.fulfill({ json: { files: stored ? [file] : [] } }),
  );
  await page.route('**/api/v2/files', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    if (route.request().postData()?.includes('filename="failed.txt"')) {
      await route.fulfill({ status: 413, json: { message: 'File too large' } });
      rejected = true;
      releaseFailure();
      return;
    }
    started = true;
    await failedUpload;
    // Model a slower sibling transfer after the server has rejected the first.
    await Promise.all([slowUpload, new Promise((resolve) => setTimeout(resolve, 750))]);
    stored = true;
    await route.fulfill({ json: file });
  });
  await page.goto('/library');
  const upload = page.getByRole('button', { name: 'Upload files' });
  await expect(upload).toBeVisible();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), upload.click()]);
  try {
    await chooser.setFiles([
      { name: 'failed.txt', mimeType: 'text/plain', buffer: Buffer.from('fail') },
      { name: 'late.txt', mimeType: 'text/plain', buffer: Buffer.from('done') },
    ]);
    await expect.poll(() => rejected && started).toBe(true);
    await expect(upload).toHaveAttribute('data-pending', 'true');
    await expect(page.getByRole('alert')).toHaveCount(0);
  } finally {
    releaseSlow();
  }
  await expect(page.getByText('Upload failed', { exact: true })).toBeVisible();
  await expect(page.getByText('File too large', { exact: true })).toBeVisible();
  await expect(page.getByText('late.txt', { exact: true })).toBeVisible();
  await expect(page.getByText('failed.txt', { exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});
