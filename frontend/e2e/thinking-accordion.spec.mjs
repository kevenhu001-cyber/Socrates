import { test, expect } from './_state-fixture.mjs';
import { prepareChatWorkbench, WORKBENCH_VIEWPORTS } from './_chat-workbench.mjs';

for (const [name, viewport] of Object.entries(WORKBENCH_VIEWPORTS)) {
  test(`reasoning summary and tool execution expand inside the answer (${name})`, async ({
    page,
  }) => {
    const summaryText = 'Checked the dates against the official sources.';
    const answerText = 'The final date is June 12.';
    const now = Date.now();
    await prepareChatWorkbench(page, {
      viewport,
      messages: [
        { role: 'user', clientId: 'question', rawText: 'What was the final date?' },
        {
          clientId: 'summary-fixture',
          role: 'assistant',
          rawText: `<think>private scratch work</think>${answerText}`,
          turnRuntime: {
            activities: [
              {
                id: 'private',
                kind: 'reasoning',
                phase: 'done',
                startedAt: now - 6000,
                endedAt: now - 1000,
                text: 'private runtime data',
              },
              {
                id: 'public',
                kind: 'reasoning_summary',
                phase: 'done',
                startedAt: now - 1000,
                endedAt: now - 1000,
                text: summaryText,
              },
            ],
            uiSurfaces: [],
          },
          toolCalls: [
            {
              id: 'search',
              name: 'web_search',
              status: 'completed',
              input: { query: 'official release date' },
            },
          ],
        },
      ],
    });
    const message = page.locator('[data-client-id="summary-fixture"]');
    const activity = message.getByTestId('turn-activity-toggle');
    const body = message.getByTestId('turn-activity-body');
    const answer = message.getByText(answerText, { exact: true });
    await expect(answer).toBeVisible();
    const before = await answer.boundingBox();
    await expect(activity).toHaveAttribute('aria-expanded', 'false');
    await expect(activity).not.toHaveAttribute('aria-haspopup', /.*/);
    await expect(body).toBeHidden();
    await expect(body.getByText(summaryText)).toHaveCount(0);
    await expect(body.locator('[data-tcid="search"]')).toHaveCount(0);
    expect(await activity.getAttribute('aria-controls')).toBe(await body.getAttribute('id'));

    await activity.focus();
    await page.keyboard.press('Enter');
    await expect(activity).toHaveAttribute('aria-expanded', 'true');
    await expect(body.getByText(summaryText, { exact: true })).toBeVisible();
    await expect(body.locator('[data-tcid="search"]')).toBeVisible();
    await expect(answer).toBeVisible();
    await expect(message).not.toContainText('private scratch work');
    await expect(message).not.toContainText('private runtime data');
    await expect(page.locator('#thoughtsPanel, #thoughtsBackdrop')).toHaveCount(0);
    const opened = await answer.boundingBox();
    expect(opened.width).toBe(before.width);
    expect((await body.boundingBox()).y).toBeLessThan(opened.y);
    await activity.blur();
    await page.screenshot({
      path: `test-results/answer-folded-activity-${encodeURIComponent(name)}.png`,
      animations: 'disabled',
    });

    await activity.focus();
    await page.keyboard.press('Escape');
    await expect(activity).toBeFocused();
    await expect(activity).toHaveAttribute('aria-expanded', 'false');
    await expect(body).toBeHidden();
    await expect(answer).toBeVisible();
  });
}
