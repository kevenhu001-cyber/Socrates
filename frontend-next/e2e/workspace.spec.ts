import { expect, test, type Page } from '@playwright/test';

const chatId = 'dafff464-9e4e-4dd8-b9fd-7f5f17ce764d';
const newId = '0a1bfc9d-6511-452d-abee-b7327f45ed7a';
const turnId = 'baf06ba5-4565-4c3f-b486-fda26e9dd80a';
const answer = 'The slope is **2**. The derivative is $2x$.';
const cursor = { id: chatId, createdAt: '2026-12-08T00:00:00.000Z' };

function history(start: number, size: number) {
  return Array.from({ length: size }, (_, index) => {
    const num = index + start;
    return { id: `m-${num}`, role: num % 2 ? 'assistant' : 'user', rawText: `History entry ${num}` };
  });
}

async function fixture(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  let nextPage = 0;
  let userText = '';
  let sent = false;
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
          expect(request.headers()['x-csrf-token']).toBe('fixture-token');
          return route.fulfill({ json: { id: newId }, status: 201 });
        }
        return route.fulfill({ json: { sessions: [{ id: chatId, title: 'Long conversation' }] } });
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
        expect(body.sessionId).toBe(newId);
        expect(body.providerId).toBe('beagle-built-in');
        expect(body.reasoning_effort).toBe('medium');
        expect(body.messages.at(-1).role).toBe('user');
        userText = body.messages.at(-1).content;
        sent = true;
        return route.fulfill({
          status: 200,
          contentType: 'text/event-stream',
          body: [
            `event: turn_bound\ndata: ${JSON.stringify({ turnId })}`,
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
      default:
        return route.fulfill({ status: 404, json: { message: 'Unknown fixture endpoint' } });
    }
  });
  return { errors, wasSent: () => sent };
}

test('desktop uses an API-backed chat and restores the generated conversation', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { errors, wasSent } = await fixture(page);
  await page.goto('/');
  await expect(page).toHaveTitle('Socrates');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What would you like to learn, Student?');
  await page.getByRole('button', { name: 'Reasoning effort' }).click();
  await page.getByRole('menuitem', { name: 'Medium' }).click();
  await page.getByRole('textbox', { name: 'Ask anything' }).fill('How do I differentiate x²?');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page).toHaveURL(`/chat/${newId}`);
  await expect(page.getByText('The slope is')).toBeVisible();
  await page.getByText('Thoughts', { exact: true }).click();
  await expect(page.getByText('Applied the power rule.')).toBeVisible();
  expect(wasSent()).toBe(true);
  await page.reload();
  await expect(page.getByText('The slope is')).toBeVisible();
  expect(errors).toEqual([]);
});

test('mobile dark mode keeps composer in view and opens the attachment and navigation menus', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const { errors } = await fixture(page);
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'dark');
  await expect(page.getByRole('textbox', { name: 'Ask anything' })).toBeInViewport();
  const composer = await page.getByRole('textbox', { name: 'Ask anything' }).boundingBox();
  expect(composer?.y).toBeGreaterThan(620);
  await page.getByRole('button', { name: 'Tools and attachments' }).click();
  await page.getByRole('menuitem', { name: 'Add from library' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByText('No files found')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('link', { name: 'Scheduled tasks' }).click();
  await expect(page).toHaveURL('/scheduled');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const overflows = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflows).toBe(false);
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
