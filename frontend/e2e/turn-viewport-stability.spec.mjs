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
