import { test, expect } from '@playwright/test';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

const id = '45454545-4545-4545-8454-454545454545';
const paragraph =
  '设 $f(t)=e^{-3t}u(t)$。右移两秒后，$g(t)=e^{-3(t-2)}u(t-2)$，所以 $G(s)=e^{-2s}/(s+3)$。';

test('a Chinese answer does not strand its final full stop after inline math on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  const session = { id, topic: '时延与移频怎么区分', mode: 'chat' };
  await mockAuthedApp(page, { lang: 'zh', sessions: { sessions: [session] } });
  await page.route(new RegExp('/api/(?:v2/)?sessions/' + id + '(?:\\?.*)?$'), (route) =>
    route.fulfill({
      json: {
        ...session,
        domain: 'math',
        kind: 'chat',
        phase: 'chat',
        messages: [
          { id: 'u1', role: 'user', rawText: '讲讲拉普拉斯变换的时延性质。' },
          {
            id: 'a1',
            role: 'assistant',
            rawText: paragraph + '\n\n[参考资料](https://example.org/)和 `G(s)`。',
          },
        ],
        kbNodes: [],
        mistakes: [],
      },
    }),
  );
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.evaluate((sid) => window.__socratesLegacy.sessions.loadSession(sid), id);
  const answer = page.locator('#msgList .msg.assistant');
  const line = answer.locator('p').filter({ hasText: '右移两秒后' });
  await expect(line.locator('.katex')).toHaveCount(3);
  await page.evaluate(() => document.fonts.ready);
  const punctuationAndFormulaShareLine = () =>
    line.evaluate((p) => {
      const punctuation = p.lastChild;
      if (punctuation?.textContent !== '。' || punctuation.nodeType !== Node.TEXT_NODE)
        return false;
      const range = document.createRange();
      range.selectNodeContents(punctuation);
      const mark = range.getBoundingClientRect();
      const lastAtom = p.querySelectorAll('.katex-html > .base:last-child');
      const end = lastAtom[lastAtom.length - 1].getBoundingClientRect();
      return (
        Math.min(mark.bottom, end.bottom) > Math.max(mark.top, end.top) &&
        p.scrollWidth <= p.clientWidth + 1
      );
    });
  await expect.poll(punctuationAndFormulaShareLine).toBe(true);
  await expect(line.locator('.katex-mathml math').last()).toContainText('G(s)=e^{-2s}/(s+3)');
  await expect(answer.getByRole('link', { name: '参考资料' })).toHaveAttribute(
    'href',
    'https://example.org/',
  );
  // Source mode is separate, selectable text, not typography tricks inserted in the formula.
  await page.locator('html').evaluate((el) => {
    el.dataset.mathPresentation = 'source';
  });
  await expect(line.locator('.katex').last()).toBeHidden();
  await expect(line.locator('.chat-math-source').last()).toBeVisible();
  await expect(line.locator('.chat-math-source').last()).toHaveText('G(s)=e^{-2s}/(s+3)');
  await expect(answer.locator('p code').filter({ hasText: /^G\(s\)$/ })).toHaveText('G(s)');
});
