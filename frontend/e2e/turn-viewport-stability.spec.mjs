// e2e/turn-viewport-stability.spec.mjs — the reader's paragraph must not move
// while content above it changes during a live turn.
//
// A live turn owns the transcript through the send anchor
// (`#msgList[data-turn-viewport-owner="turn"]`), which keeps the submitted
// prompt at its top offset. That ownership used to suppress the
// above-viewport compensation entirely, so an earlier row that grew (a tool
// row, an expanded step, a finished chart) pushed the paragraph under the
// reader down by its full height. This asserts the compensation still runs
// while the anchor owns the prompt.
import { test, expect } from './_state-fixture.mjs';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';
import { prepareChatWorkbench } from './_chat-workbench.mjs';

const FILLER = 'A settled answer paragraph with enough text to occupy the transcript. '.repeat(12);
const LATE_BLOCK_HEIGHT = 220;

async function bootConversation(page) {
  await mockAuthedApp(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.evaluate((filler) => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__testActivateMainView('chatView');
    window.addMessage('user', `Why does a gradient point uphill? ${filler}`);
    window.addMessage('assistant', `First, a short note about slopes. ${filler}`);
    window.addMessage('user', `Go on. ${filler}`);
    window.addMessage('assistant', `The paragraph the reader is following sits here. ${filler}`);
    window.addMessage('user', `More history below the paragraph. ${filler}`);
    window.addMessage('assistant', `The tail leaves room to scroll past the paragraph. ${filler}`);
  }, FILLER);
  const list = page.locator('#msgList');
  await expect(list.locator(':scope > .msg')).toHaveCount(6);
  return list;
}

for (const anchorOwned of [false, true]) {
  test(`a row growing above the reader does not move the paragraph (anchor ${anchorOwned ? 'held' : 'released'})`, async ({
    page,
  }) => {
    const list = await bootConversation(page);

    /* Release the send's bottom-pin first: a programmatic scrollTop does not
       count as reader intent, and while the sticky follow is armed it owns
       the transcript (that is the intended behaviour, not this regression). */
    await list.hover();
    await page.mouse.wheel(0, -160);
    await page.waitForTimeout(120);

    /* Put the tracked row 180px below the top, not at the end of history.
       The tail gives enough room to reach that offset without clamping. */
    const geometry = await list.evaluate(
      (host, owned) =>
        new Promise((resolve) => {
          if (owned) host.dataset.turnViewportOwner = 'turn';
          const rows = host.querySelectorAll(':scope > .msg');
          const source = rows[0];
          const target = rows[3];
          // Model a row with late measurable content: Chromium otherwise keeps
          // this offscreen fixture at its cached content-visibility height.
          source.style.contentVisibility = 'visible';
          const targetTop =
            target.getBoundingClientRect().top - host.getBoundingClientRect().top + host.scrollTop;
          host.scrollTop = targetTop - 180;
          requestAnimationFrame(() =>
            requestAnimationFrame(() =>
              resolve({
                before: target.getBoundingClientRect().top - host.getBoundingClientRect().top,
                sourceBottom:
                  source.getBoundingClientRect().bottom - host.getBoundingClientRect().top,
                sourceHeight: source.getBoundingClientRect().height,
                distanceFromBottom: host.scrollHeight - host.clientHeight - host.scrollTop,
                scrollable: host.scrollHeight - host.clientHeight,
                scrollTop: host.scrollTop,
              }),
            ),
          );
        }),
      anchorOwned,
    );

    expect(geometry.scrollable).toBeGreaterThan(600);
    expect(geometry.scrollTop).toBeGreaterThan(200);
    expect(Math.abs(geometry.before - 180)).toBeLessThanOrEqual(1);
    expect(geometry.sourceBottom).toBeLessThanOrEqual(0);
    expect(geometry.distanceFromBottom).toBeGreaterThan(64);

    /* A late-rendered asset in the offscreen row changes layout without a
       scroll gesture, just like a preview or diagram settling. */
    await list
      .locator(':scope > .msg')
      .first()
      .evaluate((row, height) => {
        const late = document.createElement('div');
        late.style.blockSize = `${height}px`;
        row.querySelector('.msg-body').appendChild(late);
      }, LATE_BLOCK_HEIGHT);
    await expect
      .poll(() =>
        list
          .locator(':scope > .msg')
          .first()
          .evaluate((row) => row.getBoundingClientRect().height),
      )
      .toBeGreaterThan(geometry.sourceHeight);

    const after = await list.evaluate(
      (host) =>
        new Promise((resolve) => {
          // Let the resize observer finish before measuring the painted position.
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              const target = host.querySelectorAll(':scope > .msg')[3];
              resolve(target.getBoundingClientRect().top - host.getBoundingClientRect().top);
            }),
          );
        }),
    );

    expect(Math.abs(after - geometry.before)).toBeLessThanOrEqual(1);
  });
}

for (const reducedMotion of ['no-preference', 'reduce']) {
  test(`a short phone transcript keeps the clicked activity in place (${reducedMotion})`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion });
    await prepareChatWorkbench(page, {
      viewport: { width: 390, height: 768 },
      lang: 'zh',
      messages: [
        {
          role: 'user',
          clientId: 'ask',
          rawText: '自由端为什么是波腹？',
          text: '自由端为什么是波腹？',
        },
        {
          role: 'assistant',
          clientId: 'public-summary',
          rawText: '## 固定端与自由端\n\n固定端的位移为零，自由端的斜率为零。',
          turnRuntime: {
            version: 1,
            turnId: 'public-summary',
            seq: 1,
            lifecycle: 'done',
            generation: 'done',
            uiSurfaces: [],
            activities: [
              {
                id: 'summary',
                kind: 'reasoning_summary',
                text: '先从端点的受力判断边界，再用最低阶振型作对照。\n\n比较固定端和自由端的条件。',
                phase: 'done',
                startedAt: 100,
                endedAt: 12100,
              },
            ],
          },
        },
      ],
    });
    const list = page.locator('#msgList');
    const toggle = page.getByTestId('turn-activity-toggle');
    await expect(toggle).toBeInViewport();
    await expect.poll(() => list.evaluate((host) => host.scrollHeight - host.clientHeight)).toBe(0);
    const triggerTop = async () => (await toggle.boundingBox()).y;
    const before = await triggerTop();

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const body = page.getByTestId('turn-activity-body');
    await expect(body).toBeVisible();
    const motion = body.locator(':scope > .ui-collapse-inner');
    await expect(motion).toHaveCSS(
      'transition-property',
      reducedMotion === 'reduce' ? 'all' : 'opacity',
    );
    await expect(motion).toHaveCSS('opacity', '1');
    await expect.poll(async () => Math.abs((await triggerTop()) - before)).toBeLessThanOrEqual(1);
    // Deliberately wait through the height tween: a measurement immediately
    // after clicking would also pass on the old, jumping implementation.
    await expect
      .poll(async () =>
        page
          .getByTestId('turn-activity-body')
          .evaluate((element) => element.getBoundingClientRect().height),
      )
      .toBeGreaterThan(70);
    await expect
      .poll(() => list.evaluate((host) => host.scrollHeight - host.clientHeight))
      .toBeGreaterThan(70);
    expect(Math.abs((await triggerTop()) - before)).toBeLessThanOrEqual(1);

    await toggle.press('Escape');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toBeFocused();
    await expect
      .poll(() =>
        list.evaluate((host) =>
          host.style.getPropertyValue('--transcript-disclosure-leading-space'),
        ),
      )
      .toBe('');
    expect(Math.abs((await triggerTop()) - before)).toBeLessThanOrEqual(1);

    if (reducedMotion === 'no-preference') {
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await page.mouse.wheel(0, 180);
      await expect.poll(() => list.evaluate((host) => host.scrollTop)).toBeGreaterThan(50);
      // The disclosure owner must not pull the reader back after the real wheel input.
      await page.waitForTimeout(400);
      expect(await list.evaluate((host) => host.scrollTop)).toBeGreaterThan(50);
    }
  });
}
