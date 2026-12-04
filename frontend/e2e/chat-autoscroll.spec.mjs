// e2e/chat-autoscroll.spec.mjs — chat-experience-revamp, Task 10.2
//
// Playwright spec for smooth auto-scroll and scroll-off (Requirements
// 2.3, 2.4, 5.3). It exercises the pinned-reader / scroll-away contract
// wired through legacy/scroll.ts + legacy/scrollPill.ts (shouldAutoScroll,
// showNewReplyPill/hideNewReplyPill, state._userScrolledAway):
//
//   1. While content streams and the reader is pinned to the bottom,
//      the view keeps the newest content in view (distance-from-bottom
//      stays small).
//   2. After an upward gesture, auto-scroll stops (the reader is no
//      longer tracked to the bottom) and the "↓ new response" pill
//      (#newReplyPill) becomes visible.
//   3. Clicking the pill clears state._userScrolledAway and glides back
//      to the bottom (re-pins).
//
// Boot pattern and stream mocking mirror streaming-render.spec.mjs /
// thinking-panel.spec.mjs. Timing assertions use expect.poll with
// generous slack to stay stable on CI.

import { test } from './_lib.mjs';
import { expect } from '@playwright/test';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

/* Install a controllable SSE stream so the test drives when each delta
   lands. window.__pushDelta(text) enqueues one assistant content delta;
   window.__finishStream() emits [DONE] and closes. Only /chat/stream is
   intercepted; every other request falls through to mockAuthedApp. */
function installControllableStream(page) {
  return page.addInitScript(() => {
    const nativeFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      if (!/\/api\/(?:v2\/)?chat\/stream/.test(url)) return nativeFetch(input, init);
      const encoder = new TextEncoder();
      let controllerRef;
      const body = new ReadableStream({
        start(controller) {
          controllerRef = controller;
        },
      });
      window.__pushDelta = (text) => {
        const payload = { choices: [{ delta: { content: text } }] };
        controllerRef.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };
      window.__finishStream = () => {
        controllerRef.enqueue(encoder.encode('data: [DONE]\n\n'));
        controllerRef.close();
      };
      return Promise.resolve(
        new Response(body, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        }),
      );
    };
  });
}

/* Boot into the chat shell with a tall transcript so the scroller
   overflows, pin the reader to the bottom, and start a streaming turn.
   Mirrors prepareDelayedStream() in streaming-render.spec.mjs. */
async function bootStreamingChat(page) {
  await page.evaluate(async () => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__socratesTestState.patch({
      session: { currentSessionId: '88888888-8888-4888-8888-888888888888' },
    });
    window.__testActivateMainView('chatView');

    /* A tall transcript so the scroller overflows. These go through
       state.messages rather than appendChild: #msgList is React-owned, so a
       foreign node is not something the renderer promises to keep. */
    const earlier = [];
    for (let i = 0; i < 24; i += 1) {
      const text = `Earlier message ${i}: ${'context '.repeat(12)}`;
      earlier.push({
        clientId: 'pre-' + i,
        role: 'assistant',
        rawText: text,
        html: `<p>${text}</p>`,
        type: null,
      });
    }
    /* The submitted prompt belongs after its history. Putting it first leaves
       it outside the initial tail window, so no send-time anchor can mount. */
    window.__socratesTestState.patch({
      session: {
        messages: [
          ...earlier,
          { clientId: 'user-scroll', role: 'user', rawText: 'Scroll smoothly', html: null },
        ],
      },
    });
    /* The renderer re-reads state.messages when the turn publishes its first
       event, so start the stream, then wait for the list to actually overflow
       before pinning — "at the bottom" is meaningless while nothing scrolls. */
    window.__streamPromise = window.askChatTurn('Scroll smoothly');
    const list = document.getElementById('msgList');
    await new Promise((resolve) => {
      const wait = () => {
        if (
          list.querySelector('.msg.assistant[data-viewport-anchor]') &&
          list.scrollHeight > list.clientHeight + 80
        )
          return resolve();
        requestAnimationFrame(wait);
      };
      wait();
    });
    /* A send owns the scroll for a bounded moment: scheduleActiveTurnToTop
       holds the submitted prompt at the top of the viewport while the composer
       settles, so pinning during that window measures a position the app is
       deliberately not at yet. Wait it out, then pin like a reader who scrolled
       down to follow the answer. */
    await new Promise((resolve) => setTimeout(resolve, 600));
    list.scrollTop = list.scrollHeight;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    window.__socratesTestState.patch({ ui: { _userScrolledAway: false } });
  });
}

/* distance-from-bottom of the chat scroller, rounded to px. Small
   values mean the reader is pinned to the newest content. */
function distanceFromBottom(page) {
  return page.evaluate(() => {
    const list = document.getElementById('msgList');
    return Math.round(list.scrollHeight - list.scrollTop - list.clientHeight);
  });
}

test.beforeEach(async ({ page }) => {
  await mockAuthedApp(page);
  await installControllableStream(page);
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);
});

test('pinned reader stays at the bottom while content streams', async ({ page }) => {
  await bootStreamingChat(page);

  // Push the first delta so the live tail (.tool-run-prose.is-live — the
  // re-parsed block of the declarative turn) mounts, then bind the bubble.
  await page.evaluate(() => window.__pushDelta('The answer begins and keeps growing. '));
  const bubble = page
    .locator('.msg.assistant')
    .filter({ has: page.locator('.tool-run-prose.is-live') });
  await expect(bubble).toHaveCount(1);

  // A pinned reader should keep the newest content in view —
  // distance-from-bottom stays within the pin slack. (The live tail
  // renders with a typewriter cadence, so assert on its leading text
  // rather than a specific trailing word.)
  await expect(bubble.locator('.tool-run-prose.is-live')).toContainText('The answer begins');
  await expect.poll(() => distanceFromBottom(page)).toBeLessThanOrEqual(4);

  // Push a large delta that forces the scroller to grow well past one
  // viewport; the pinned reader is followed to the new bottom.
  await page.evaluate(() =>
    window.__pushDelta(
      'It adds several more lines of streamed content to force the scroller to grow well past a single viewport height while the reader remains pinned. '.repeat(
        6,
      ),
    ),
  );
  await expect.poll(() => distanceFromBottom(page)).toBeLessThanOrEqual(4);

  // The scroll-away flag must remain clear for a pinned reader.
  expect(await page.evaluate(() => window.__socratesTestState.ui()._userScrolledAway)).toBe(false);
  const hiddenPill = page.locator('#newReplyPill');
  await expect(hiddenPill).not.toHaveClass(/visible/);
  // Hidden means hidden to the keyboard too: opacity:0 alone used to leave
  // this role=button tabindex=0 pill as an invisible focus stop.
  await expect(hiddenPill).toBeHidden();
  expect(
    await hiddenPill.evaluate((el) => {
      el.focus();
      return document.activeElement === el;
    }),
  ).toBe(false);

  await page.evaluate(() => window.__finishStream());
  await page.evaluate(() => window.__streamPromise);
});

test('a pinned reader follows repeated stream growth without losing the newest content', async ({
  page,
}) => {
  await bootStreamingChat(page);
  const initialHeight = await page.evaluate(() => {
    window.__scrollSampleActive = true;
    window.__scrollTopSamples = [];
    const list = document.getElementById('msgList');
    const sample = () => {
      if (!window.__scrollSampleActive) return;
      if (list.dataset.turnViewportOwner !== 'turn') {
        window.__scrollTopSamples.push(list.scrollTop);
      }
      requestAnimationFrame(sample);
    };
    sample();
    return list.scrollHeight;
  });

  for (let i = 0; i < 8; i += 1) {
    await page.evaluate((index) => {
      window.__pushDelta(
        `Growth packet ${index}: the answer continues with enough text to wrap and extend the transcript. `.repeat(
          6,
        ) + '\n\n',
      );
    }, i);
    await page.waitForTimeout(70);
  }
  /* Two clocks bound this measurement: the playback clock reveals the
     burst at 140–800 cps (packages/core/src/streamPlayer.ts), and the
     turn's viewport anchor reserves the prompt's on-screen space with a
     min-height, so text can grow inside that reserve without moving the
     scroller at all. Sample until the transcript actually outgrows the
     reserve, then judge following from those samples. */
  await expect
    .poll(() => page.evaluate(() => document.getElementById('msgList').scrollHeight), {
      timeout: 20000,
    })
    .toBeGreaterThan(initialHeight + 40);
  await expect.poll(() => distanceFromBottom(page)).toBeLessThanOrEqual(4);
  const tops = await page.evaluate(() => {
    window.__scrollSampleActive = false;
    return window.__scrollTopSamples;
  });
  expect(tops.length).toBeGreaterThan(12);
  for (let i = 1; i < tops.length; i += 1) {
    const movement = tops[i] - tops[i - 1];
    expect(movement, `frame ${i} moved away from the newest content`).toBeGreaterThanOrEqual(-1);
    expect(movement, `frame ${i} jumped toward the newest content`).toBeLessThanOrEqual(19);
  }
  expect(Math.max(...tops) - Math.min(...tops)).toBeGreaterThan(24);

  await page.evaluate(() => window.__finishStream());
  await page.evaluate(() => window.__streamPromise);
});

test('upward gesture stops auto-scroll and shows the new-reply pill; clicking it re-pins', async ({
  page,
}) => {
  await bootStreamingChat(page);

  // Prime the stream so the streaming surface mounts, then confirm the
  // reader starts pinned.
  await page.evaluate(() =>
    window.__pushDelta(
      'The answer begins and keeps growing with enough content to overflow the scroller. '.repeat(
        3,
      ),
    ),
  );
  const bubble = page
    .locator('.msg.assistant')
    .filter({ has: page.locator('.tool-run-prose.is-live') });
  await expect(bubble).toHaveCount(1);
  await expect(bubble.locator('.tool-run-prose.is-live')).toContainText('The answer begins');
  await expect.poll(() => distanceFromBottom(page)).toBeLessThanOrEqual(4);

  // Upward gesture: an upward wheel flick is the user intent that
  // scrollPill.js turns into state._userScrolledAway (releasePin()).
  // Dispatch it on the scroller and move the viewport up so the reader
  // is genuinely off the bottom.
  await page.evaluate(() => {
    const list = document.getElementById('msgList');
    list.dispatchEvent(new WheelEvent('wheel', { deltaY: -400, bubbles: true }));
    list.scrollTop = 0;
    list.dispatchEvent(new Event('scroll', { bubbles: true }));
  });

  // Auto-scroll must stop: the flag flips and the reader stays off the
  // bottom even as more content streams in.
  await expect
    .poll(() => page.evaluate(() => window.__socratesTestState.ui()._userScrolledAway))
    .toBe(true);
  const distanceAfterGesture = await distanceFromBottom(page);
  expect(distanceAfterGesture).toBeGreaterThan(64);

  await page.evaluate(() =>
    window.__pushDelta(
      'More streamed content arrives while the reader has scrolled away and should not be dragged back down. '.repeat(
        3,
      ),
    ),
  );
  // The reader was NOT re-pinned by the new delta (auto-scroll stopped).
  await expect.poll(() => distanceFromBottom(page)).toBeGreaterThan(64);

  // The "↓ new response" pill becomes visible while scrolled away.
  const visiblePill = page.locator('#newReplyPill');
  await expect(visiblePill).toHaveClass(/visible/);
  await expect(visiblePill).toBeVisible();

  // Observe the actual intermediate positions from the click until arrival.
  // A direct scrollTop snap would contain no frame between start and end.
  await page.evaluate(() => {
    const list = document.getElementById('msgList');
    document.getElementById('newReplyPill').addEventListener(
      'click',
      () => {
        const start = list.scrollTop;
        window.__returnGlide = new Promise((resolve) => {
          const positions = [];
          const until = performance.now() + 550;
          const sample = () => {
            positions.push(list.scrollTop);
            if (performance.now() < until) requestAnimationFrame(sample);
            else resolve({ start, positions });
          };
          requestAnimationFrame(sample);
        });
      },
      { once: true },
    );
  });
  await visiblePill.click();
  const motion = await page.evaluate(() => window.__returnGlide);
  const end = Math.max(...motion.positions);
  expect(motion.positions.some((top) => top > motion.start + 1 && top < end - 1)).toBe(true);
  await expect
    .poll(() => page.evaluate(() => window.__socratesTestState.ui()._userScrolledAway))
    .toBe(false);
  await expect.poll(() => distanceFromBottom(page)).toBeLessThanOrEqual(4);
  await expect(page.locator('#newReplyPill')).not.toHaveClass(/visible/);
  await expect(page.locator('#newReplyPill')).toBeHidden();

  await page.evaluate(() => window.__finishStream());
  await page.evaluate(() => window.__streamPromise);
});

/* Boot a transcript tall enough to scroll, pinned to the bottom, then send
   through the real composer pipeline so the send-time turn anchor runs. */
async function bootSendableChat(page) {
  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__socratesTestState.patch({
      session: { currentSessionId: '99999999-9999-4999-8999-999999999999' },
    });
    window.__testActivateMainView('chatView');
    for (let i = 0; i < 30; i += 1) {
      window.addMessage(
        i % 2 ? 'assistant' : 'user',
        `Anchor history ${i + 1}: ${'context '.repeat(12)}`,
      );
    }
  });
  /* History is progressively mounted, not eagerly rendered in full. Read
     upward through the real scroll surface before requiring all 30 rows.
     This also guards against the 13–60-row expansion regression. */
  await page.locator('#msgList .msg').last().scrollIntoViewIfNeeded();
  await page.locator('#msgList').hover();
  await expect
    .poll(async () => {
      const count = await page.locator('#msgList .msg').count();
      if (count !== 30) await page.mouse.wheel(0, -2000);
      return count;
    })
    .toBe(30);
  await expect(page.locator('#msgList .msg')).toHaveCount(30);
  await page.evaluate(() => {
    const list = document.getElementById('msgList');
    list.scrollTop = list.scrollHeight;
    window.__socratesTestState.patch({ ui: { _userScrolledAway: false } });
  });
  await page.waitForTimeout(250);
}

test('send glides the prompt to the top instead of teleporting', async ({ page }) => {
  await bootSendableChat(page);
  const startTop = await page.evaluate(() =>
    Math.round(document.getElementById('msgList').scrollTop),
  );

  /* Sample the scroller for the whole anchor window: the settling flag is
     set when the glide starts and cleared when it converges. */
  const motionPromise = page.evaluate(
    () =>
      new Promise((resolve) => {
        const list = document.getElementById('msgList');
        const values = [];
        let sawSettling = false;
        const deadline = performance.now() + 1800;
        const tick = () => {
          values.push(Math.round(list.scrollTop));
          if (list.dataset.turnAnchorSettling === 'true') sawSettling = true;
          if (
            (sawSettling && list.dataset.turnAnchorSettling !== 'true') ||
            performance.now() > deadline
          ) {
            resolve(values);
            return;
          }
          requestAnimationFrame(tick);
        };
        tick();
      }),
  );

  await page.evaluate(() => window.submitChatMessage('Glide the prompt to the top'));
  const values = await motionPromise;

  /* More than one frame of distinct positions proves the transition was
     animated; the final position is past the starting bottom. */
  const finalTop = values[values.length - 1];
  const distinct = new Set(values).size;
  expect(distinct, JSON.stringify(values)).toBeGreaterThan(2);
  expect(values.some((value) => value > startTop && value < finalTop)).toBe(true);

  const settled = await page.evaluate(() => {
    const list = document.getElementById('msgList');
    const users = list.querySelectorAll('.msg-user, .msg.user');
    const latest = users[users.length - 1];
    const listRect = list.getBoundingClientRect();
    return {
      userOffset: Math.round(latest.getBoundingClientRect().top - listRect.top),
      settling: list.dataset.turnAnchorSettling === 'true',
      away: window.__socratesTestState.ui()._userScrolledAway,
    };
  });
  expect(settled.settling).toBe(false);
  expect(settled.away).toBe(false);
  expect(settled.userOffset).toBeGreaterThanOrEqual(-2);
  expect(settled.userOffset).toBeLessThanOrEqual(26);

  await page.evaluate(() => window.__finishStream());
  await page.waitForTimeout(200);
});

test('sticky bottom resumes once the answer outgrows the prompt reserve', async ({ page }) => {
  await bootSendableChat(page);
  await page.evaluate(() => window.submitChatMessage('A long streamed answer follows this prompt'));

  /* The prompt is anchored near the top with reserved answer room below. */
  await expect
    .poll(() =>
      page.evaluate(() =>
        Boolean(document.querySelector('#msgList .msg.assistant.turn-viewport-anchor')),
      ),
    )
    .toBe(true);
  await expect
    .poll(() =>
      page.evaluate(() => document.getElementById('msgList').dataset.turnAnchorSettling === 'true'),
    )
    .toBe(false);
  const anchored = await page.evaluate(() => {
    const list = document.getElementById('msgList');
    const users = list.querySelectorAll('.msg-user, .msg.user');
    const latest = users[users.length - 1];
    return {
      userOffset: Math.round(latest.getBoundingClientRect().top - list.getBoundingClientRect().top),
      distance: Math.round(list.scrollHeight - list.scrollTop - list.clientHeight),
    };
  });
  expect(anchored.userOffset).toBeLessThanOrEqual(26);
  expect(anchored.distance).toBeGreaterThan(0);

  /* A delta far larger than the reserved room: the tail must stay visible
     (sticky bottom) even though the prompt-anchor row is still mounted. */
  await page.evaluate(() =>
    window.__pushDelta('Long streamed content keeps arriving. '.repeat(140)),
  );
  await expect.poll(() => distanceFromBottom(page)).toBeLessThanOrEqual(4);
  /* The playback clock can still have most of this delta buffered at the
     first bottom sample. Require the entire live answer to be visible, then
     check again: a transient pin must not hide a lost final resize delivery. */
  await expect(page.locator('#msgList .tool-run-prose.is-live')).toHaveText(
    'Long streamed content keeps arriving. '.repeat(140).trim(),
  );
  await expect
    .poll(() =>
      page.evaluate(() => {
        const row = document.querySelector('#msgList .msg.assistant.turn-viewport-anchor');
        return Boolean(
          row && row.getBoundingClientRect().height > parseFloat(row.style.minHeight) + 1,
        );
      }),
    )
    .toBe(true);
  await expect.poll(() => distanceFromBottom(page)).toBeLessThanOrEqual(4);
  expect(await page.evaluate(() => window.__socratesTestState.ui()._userScrolledAway)).toBe(false);
  const tailVisible = await page.evaluate(() => {
    const list = document.getElementById('msgList');
    const live = list.querySelector('.tool-run-prose.is-live');
    if (!live) return false;
    return live.getBoundingClientRect().bottom <= list.getBoundingClientRect().bottom + 1;
  });
  expect(tailVisible).toBe(true);

  await page.evaluate(() => window.__finishStream());
  await page.waitForTimeout(200);
});

test('superseding a still-thinking turn keeps the send visually stable', async ({ page }) => {
  await bootSendableChat(page);

  /* First turn stays in its empty "thinking" state (no deltas pushed). */
  await page.evaluate(() => window.submitChatMessage('First turn that stays in thinking'));
  await expect
    .poll(() =>
      page.evaluate(() =>
        Boolean(
          document.querySelector(
            '#msgList .msg.assistant.turn-viewport-anchor [data-testid="turn-activity-label"][role="status"]',
          ),
        ),
      ),
    )
    .toBe(true);
  await expect
    .poll(() =>
      page.evaluate(() => document.getElementById('msgList').dataset.turnAnchorSettling === 'true'),
    )
    .toBe(false);
  await page.waitForTimeout(200);

  const startTop = await page.evaluate(() =>
    Math.round(document.getElementById('msgList').scrollTop),
  );

  /* Sample the scroller while the second send supersedes the empty turn.
     Removing its reserve used to collapse the range and clamp scrollTop by
     the reserve height (the send "flash"); the invisible stub keeps the
     layout open until the new anchor glides past it. */
  const framesPromise = page.evaluate(
    () =>
      new Promise((resolve) => {
        const list = document.getElementById('msgList');
        const values = [];
        const deadline = performance.now() + 1200;
        const tick = () => {
          values.push(Math.round(list.scrollTop));
          if (performance.now() > deadline) {
            resolve(values);
            return;
          }
          requestAnimationFrame(tick);
        };
        tick();
      }),
  );
  await page.evaluate(() => window.submitChatMessage('Second turn supersedes the thinking one'));
  const values = await framesPromise;

  const minTop = Math.min(...values);
  expect(startTop - minTop, JSON.stringify(values.slice(0, 20))).toBeLessThanOrEqual(150);

  /* The new prompt lands at the viewport top and the spent stub is gone. */
  await expect
    .poll(() =>
      page.evaluate(() => {
        const list = document.getElementById('msgList');
        if (list.dataset.turnAnchorSettling === 'true') return 9999;
        const users = list.querySelectorAll('.msg.user');
        const latest = users[users.length - 1];
        if (!latest) return 9999;
        return Math.round(latest.getBoundingClientRect().top - list.getBoundingClientRect().top);
      }),
    )
    .toBeLessThanOrEqual(26);
  await expect
    .poll(() => page.evaluate(() => document.querySelectorAll('#msgList [data-turn-stub]').length))
    .toBe(0);

  await page.evaluate(() => window.__finishStream());
  await page.waitForTimeout(200);
});
