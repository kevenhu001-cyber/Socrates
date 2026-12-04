import { test, expect } from './_state-fixture.mjs';
import { prepareChatWorkbench, WORKBENCH_VIEWPORTS } from './_chat-workbench.mjs';
import { publishChatRuntime, setLang } from './_lib.mjs';

for (const [name, viewport] of Object.entries(WORKBENCH_VIEWPORTS)) {
  test(`public reasoning stays inline before and after the answer (${name})`, async ({ page }) => {
    await prepareChatWorkbench(page, {
      viewport,
      messages: [
        {
          clientId: 'summary-fixture',
          role: 'assistant',
          type: 'streaming',
          rawText: '<think>private scratch work</think>',
          reasoningDurationSec: 6,
          turnRuntime: {
            activities: [
              { id: 'reasoning', kind: 'reasoning', phase: 'running', startedAt: Date.now() - 5000 },
            ],
            uiSurfaces: [],
          },
          _activity: {
            type: 'public_reasoning_summary',
            text: '**Comparison**\n\nChecking both assumptions.',
          },
          _streamSettled: false,
        },
      ],
    });
    const message = page.locator('[data-client-id="summary-fixture"]');
    const summary = message.getByTestId('turn-public-summary');
    await expect(message.getByTestId('turn-activity-label')).toHaveText('Thinking…');
    await expect(summary).toHaveText(/Comparison\s*Checking both assumptions\./);
    await expect(summary).toBeVisible();
    await expect(summary).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(message.getByTestId('turn-activity-toggle')).toHaveCount(0);
    await expect(page.locator('#thoughtsPanel')).toBeHidden();
    await expect(message).not.toContainText('private scratch work');
    await summary.evaluate((node) => { node.dataset.testIdentity = 'original'; });
    await page.evaluate(() => {
      const messages = window.__socratesTestState.session().messages.map((message) => ({
        ...message,
        type: 'assistant',
        rawText: 'Here is the final comparison.',
        _activity: { type: 'done', durationMs: 6000 },
        turnRuntime: {
          activities: [{
            id: 'summary', kind: 'reasoning_summary', phase: 'done',
            startedAt: 1000, endedAt: 7000, text: 'Checked the relevant sources.',
          }],
          uiSurfaces: [],
        },
        _streamSettled: true,
      }));
      window.__socratesTestState.patch({ session: { messages } });
    });
    await publishChatRuntime(page, { type: 'state-synced', reason: 'summary-complete' });
    await expect(summary).toHaveText('Checked the relevant sources.');
    await expect(summary).toHaveAttribute('data-test-identity', 'original');
    const answer = message.getByText('Here is the final comparison.', { exact: true });
    await expect(answer).toBeVisible();
    expect((await summary.boundingBox()).y).toBeLessThan((await answer.boundingBox()).y);
    await expect(message.getByTestId('turn-activity-toggle')).toHaveCount(0);
    await expect(message.getByTestId('turn-activity-indicator')).toHaveCount(0);
    await setLang(page, 'zh');
    await expect(message.getByTestId('turn-activity-label')).toHaveText('思考了 6 秒');
    await page.screenshot({ path: `test-results/inline-thinking-summary-${encodeURIComponent(name)}.png`, animations: 'disabled' });
  });
}
