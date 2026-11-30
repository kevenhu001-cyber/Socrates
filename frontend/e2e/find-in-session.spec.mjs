// @ts-check
// P0.2 — In-session find (Ctrl-F). Verifies that opening the find bar,
// typing a query, highlights every literal match inside #msgList, that the
// counter + active highlight track navigation, and that closing the bar
// unwinds every <mark> cleanly.
//
import { test, expect } from './_state-fixture.mjs';
import { gotoAndSettle, publishChatRuntime } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

test('Ctrl-F find highlights matches, navigates, and clears on close', async ({ page }) => {
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => 'findNext' in window || 'findPrev' in window)).toBe(false);

  // Reveal the chat view and inject two messages containing the word
  // "photon" three times total so we have deterministic match counts.
  await page.evaluate(() => {
    const cv = document.getElementById('chatView');
    if (cv) cv.classList.remove('hidden');
    const list = document.getElementById('msgList');
    if (!list) throw new Error('msgList missing');
    list.innerHTML = [
      '<div class="msg user"><div class="msg-body">Tell me about the photon.</div></div>',
      '<div class="msg assistant"><div class="msg-body">' +
        'A <b>photon</b> is a quantum of light. Every photon is massless.' +
        '</div></div>',
    ].join('');
  });

  // Open through the same Ctrl-F shortcut users invoke.
  await page.keyboard.press('Control+f');
  const bar = page.locator('#findBar').first();
  await expect(bar).toBeVisible();

  const input = page.locator('#findInput');
  await input.fill('photon');
  // oninput fires on fill; give highlightMatches a tick.
  await page.waitForTimeout(100);

  // Three literal "photon" occurrences → three highlight marks.
  const marks = page.locator('#msgList mark.find-hl');
  await expect(marks).toHaveCount(3);

  // First match is active and the counter reads "1/3".
  await expect(page.locator('#msgList mark.find-hl.find-hl-active')).toHaveCount(1);
  await expect(page.locator('#findCount')).toHaveText('1/3');

  const previous = page.locator('#findBar .find-nav-btn').nth(0);
  const next = page.locator('#findBar .find-nav-btn').nth(1);

  // The next control advances the active highlight to 2/3.
  await next.click();
  await expect(page.locator('#findCount')).toHaveText('2/3');
  const activeText = await page.locator('#msgList mark.find-hl.find-hl-active').textContent();
  expect((activeText || '').toLowerCase()).toBe('photon');
  await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  await expect(page.locator('#findCount')).toHaveText('2/3');

  // Wrap-around: from 2/3 → next twice → back to 1/3.
  await next.click();
  await next.click();
  await expect(page.locator('#findCount')).toHaveText('1/3');

  // The previous control wraps to the last match.
  await previous.click();
  await expect(page.locator('#findCount')).toHaveText('3/3');

  // Closing removes the bar and every highlight, restoring the text.
  await page.keyboard.press('Escape');
  await expect(bar).toBeHidden();
  await expect(page.locator('#msgList mark.find-hl')).toHaveCount(0);
  await expect(page.locator('#msgList')).toContainText('A photon is a quantum of light.');
});

test('find shows a localized empty result and restores the toolbar trigger focus', async ({
  page,
}) => {
  await mockAuthedApp(page, { lang: 'zh' });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__testActivateMainView('chatView');
    window.__testShowConversationActions(true);
  });
  const trigger = page.locator('#findBtn');
  await trigger.click();
  await page.locator('#findInput').fill('无结果的关键词');
  const bar = page.locator('#findBar');
  await expect(bar.getByRole('status')).toHaveText('无匹配');
  await expect(bar.getByRole('button', { name: '下一处' })).toBeDisabled();
  await bar.locator('.find-close-btn').focus();
  await page.keyboard.press('Escape');
  await expect(bar).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('find bar sits above the top bar and keeps every typed character', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__testActivateMainView('chatView');
    window.addMessage('assistant', '导数描述函数的变化率。');
  });
  await expect(page.locator('#msgList .msg-body')).toContainText('导数描述函数的变化率。');
  await page.keyboard.press('Control+f');
  await expect(page.locator('#findInput')).toBeFocused();
  const hit = await page.evaluate(() => {
    const r = document.getElementById('findBar').getBoundingClientRect();
    const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!el && !!el.closest('#findBar');
  });
  expect(hit).toBe(true);
  await page.keyboard.type('导数描述');
  await expect(page.locator('#findInput')).toHaveValue('导数描述');
  await expect(page.locator('#findCount')).toHaveText('1/1');

  await page.evaluate(() => document.getElementById('chatView')?.classList.add('hidden'));
  await expect(page.locator('#findBar')).toBeHidden();
});

test('find flushes deferred history rows before searching the transcript', async ({ page }) => {
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.waitForTimeout(400);

  const messages = Array.from({ length: 30 }, (_, index) => ({
    clientId: `find-history-${index}`,
    role: 'assistant',
    rawText: `Deferred transcript marker ${index}`,
    html: `<p>Deferred transcript marker ${index}</p>`,
  }));
  await page.evaluate((history) => {
    Object.defineProperty(window, 'requestIdleCallback', {
      configurable: true,
      value: () => 1,
    });
    Object.defineProperty(window, 'cancelIdleCallback', {
      configurable: true,
      value: () => {},
    });
    window.__socratesTestState.dispatchSession({
      type: 'session/replace-messages',
      payload: history,
    });
    window.__testActivateMainView('chatView');
  }, messages);
  await publishChatRuntime(page, { type: 'state-synced', reason: 'find-deferred-test' });

  await expect(page.locator('#msgList .msg')).toHaveCount(12);
  await page.keyboard.press('Control+f');
  await page.locator('#findInput').fill('Deferred transcript marker 0');

  await expect(page.locator('#msgList .msg')).toHaveCount(30);
  await expect(page.locator('#msgList mark.find-hl')).toHaveCount(1);
});
