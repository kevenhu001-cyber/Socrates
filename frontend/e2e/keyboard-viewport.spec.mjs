import { test, expect } from './_state-fixture.mjs';
import { gotoAndSettle } from './_lib.mjs';
import {
  getKeyboardInset,
  isTrackedInputFocused,
  measureKeyboard,
} from '../src/composer/keyboardGeometry.ts';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

test('normalizes virtual-keyboard measurements without double-counting layout resize', () => {
  // Overlay keyboard (Chrome, Safari): the layout viewport stays full height.
  expect(getKeyboardInset(844, 510, 0)).toBe(334);
  // Resizing keyboard mode (Firefox/Android): CSS dvh already moved the app.
  expect(getKeyboardInset(510, 510, 0)).toBe(0);
  // Panned Visual Viewport: offsetTop must reduce the calculated inset.
  expect(getKeyboardInset(844, 560, 24)).toBe(260);
  expect(getKeyboardInset(844, undefined)).toBe(0);
});

test('measures against the app shell bottom so every keyboard mode gets the exact height', () => {
  // Overlay mode (iOS Safari, Chrome/Edge Android 108+): the shell stays
  // at full height while the visual viewport shrinks under the keyboard.
  expect(measureKeyboard(844, { height: 510, offsetTop: 0 }, 844).inset).toBe(334);
  // Resize mode (Firefox Android, Capacitor Keyboard.resize:"native"):
  // 100dvh already shrank the shell — the inset must NOT be added again.
  expect(measureKeyboard(510, { height: 510, offsetTop: 0 }, 510).inset).toBe(0);
  // Panned visual viewport: offsetTop reduces the obscured region.
  expect(measureKeyboard(844, { height: 560, offsetTop: 24 }, 844).inset).toBe(260);
  // Legacy WebView without VisualViewport: a stuck-100vh shell paired with
  // a shrunken innerHeight still yields the true keyboard height…
  expect(measureKeyboard(844, null, 510).inset).toBe(334);
  // …while an overlay keyboard is invisible there and degrades to 0.
  expect(measureKeyboard(844, null, 844).inset).toBe(0);
});

test('recognizes focus inside the nested rich-composer editor', () => {
  const nestedEditor = {};
  const composerRoot = {
    contains(node) {
      return node === nestedEditor;
    },
    matches() {
      return false;
    },
  };
  expect(isTrackedInputFocused([composerRoot], nestedEditor)).toBe(true);
  expect(isTrackedInputFocused([composerRoot], {})).toBe(false);
});

test('in-flow composer and transcript follow the normalized keyboard inset on mobile', async ({
  page,
}) => {
  await mockAuthedApp(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);
  await expect(page.locator('#agentModeBtn')).toHaveCount(0);

  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__testActivateMainView('chatView');
  });

  const composer = page.locator('#chatInputBar');
  const messages = page.locator('#msgList');
  const before = await composer.boundingBox();
  expect(before).not.toBeNull();

  await page.evaluate(() => {
    for (let index = 0; index < 16; index += 1) {
      window.addMessage(
        index % 2 ? 'assistant' : 'user',
        `Keyboard inset history ${index + 1}: enough content to keep the mobile transcript scrollable.`,
      );
    }
  });
  await expect(page.locator('#msgList .msg')).toHaveCount(16);
  await page.evaluate(() => {
    const list = document.getElementById('msgList');
    list.scrollTop = list.scrollHeight;
    window.__socratesTestState.patch({ ui: { _userScrolledAway: false } });
    document.documentElement.style.setProperty('--keyboard-inset', '0px');
  });
  await page.waitForTimeout(350);
  const settledBefore = await composer.boundingBox();
  expect(settledBefore).not.toBeNull();

  await page.evaluate(() => {
    document.documentElement.style.setProperty('--keyboard-inset', '300px');
  });
  await page.waitForTimeout(450);

  const after = await composer.boundingBox();
  expect(after).not.toBeNull();
  /* Strictly linear lift: the resting safe-area/margin spacing stays
     constant through the motion, so the bar's top edge rises by exactly
     the inset — no gap consumption, no first-frame snap. */
  expect(Math.round(settledBefore.y - after.y)).toBe(300);
  const geometry = await page.evaluate(() => {
    const list = document.getElementById('msgList');
    const bar = document.getElementById('chatInputBar');
    const listRect = list.getBoundingClientRect();
    const barRect = bar.getBoundingClientRect();
    return {
      paddingBottom: Number.parseFloat(getComputedStyle(list).paddingBottom),
      listBottom: Math.round(listRect.bottom),
      barTop: Math.round(barRect.top),
      barPosition: getComputedStyle(bar).position,
      appVh: document.documentElement.style.getPropertyValue('--app-vh'),
      measuredBarHeight: getComputedStyle(document.getElementById('chatView')).getPropertyValue(
        '--chat-input-bar-height',
      ),
      distanceFromBottom: Math.round(list.scrollHeight - list.scrollTop - list.clientHeight),
    };
  });
  /* The 36px is the constant reading-column breathing margin from
     components/chat.css, not a keyboard reserve — the exact 300px linear
     lift above proves the inset pipeline never consumes it. */
  expect(geometry.paddingBottom).toBe(36);
  expect(geometry.barPosition).toBe('relative');
  expect(geometry.appVh).toBe('');
  expect(geometry.measuredBarHeight).toBe('');
  expect(geometry.listBottom).toBeLessThanOrEqual(geometry.barTop);
  expect(geometry.distanceFromBottom).toBeLessThanOrEqual(2);
  expect(after.y + after.height).toBeLessThanOrEqual(544);

  await page.evaluate(() => {
    window.addMessage('assistant', 'The final answer line must remain fully above the composer.');
  });
  await expect(messages).toContainText(
    'The final answer line must remain fully above the composer.',
  );
  await page.evaluate(() => {
    const list = document.getElementById('msgList');
    list.scrollTop = list.scrollHeight;
  });
  await page.waitForTimeout(100);

  const clearance = await page.evaluate(() => {
    const list = document.getElementById('msgList');
    const lastBody = list.querySelector('.msg.assistant:last-child .msg-body');
    const bar = document.getElementById('chatInputBar');
    return Math.round(bar.getBoundingClientRect().top - lastBody.getBoundingClientRect().bottom);
  });
  expect(clearance).toBeGreaterThanOrEqual(8);
});

test('mobile composer follows a keyboard inset continuously without a position flash', async ({
  page,
}) => {
  await mockAuthedApp(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__testActivateMainView('chatView');
    document.documentElement.style.setProperty('--keyboard-inset', '0px');
  });
  await page.waitForTimeout(350);
  const start = await page.locator('#chatInputBar').boundingBox();
  expect(start).not.toBeNull();

  await page.evaluate(() => {
    document.documentElement.style.setProperty('--keyboard-inset', '260px');
  });
  const samples = [];
  for (const delay of [35, 70, 120, 190, 300, 390]) {
    await page.waitForTimeout(delay);
    const box = await page.locator('#chatInputBar').boundingBox();
    expect(box).not.toBeNull();
    samples.push(box.y);
  }

  expect(samples[0]).toBeLessThan(start.y);
  for (let index = 1; index < samples.length; index += 1) {
    expect(samples[index]).toBeLessThanOrEqual(samples[index - 1] + 1);
  }
  /* Strictly linear: resting spacing is constant, so the settled lift
     equals the inset exactly (260). */
  expect(Math.round(start.y - samples[samples.length - 1])).toBe(260);
});

/* P_native-resize — with interactive-widget=resizes-content the layout
   viewport itself shrinks above the keyboard (same approach as Open WebUI:
   h-screen max-h-[100dvh] + in-flow composer, zero JS motion). The
   controller measures against the LIVE shell, so it reads ~0 there and
   never adds an inset twice: the composer follows the native reflow, no
   shell freeze, no JS compensation write, no phase flip. Goes through the
   real focus path with a shrunken browser viewport standing in for the
   IME (the real keyboard changes innerHeight/visualViewport.height the
   same way). */
test('resize-mode keyboard follows the native layout reflow with no JS compensation', async ({
  page,
}) => {
  await mockAuthedApp(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__testActivateMainView('chatView');
    document.documentElement.style.setProperty('--keyboard-inset', '0px');
  });

  const editor = page.locator('#composerRoot .rich-composer-editor').first();
  await editor.focus();
  await page.waitForTimeout(420);
  const before = await page.evaluate(() => {
    const shell = document.getElementById('appShell');
    const bar = document.getElementById('chatInputBar');
    return {
      shellHeight: shell.getBoundingClientRect().height,
      barTop: bar.getBoundingClientRect().top,
      shellInlineHeight: shell.style.height,
    };
  });

  await page.setViewportSize({ width: 390, height: 584 });
  await page.waitForTimeout(450);
  const after = await page.evaluate(() => {
    const shell = document.getElementById('appShell');
    const bar = document.getElementById('chatInputBar');
    return {
      shellHeight: shell.getBoundingClientRect().height,
      barTop: bar.getBoundingClientRect().top,
      shellInlineHeight: shell.style.height,
      inset: document.documentElement.style.getPropertyValue('--keyboard-inset'),
      open: document.documentElement.dataset.keyboardOpen,
      phase: document.documentElement.dataset.keyboardPhase,
    };
  });

  /* The 100dvh shell tracks the shrunken layout viewport natively… */
  expect(after.shellHeight).toBeCloseTo(before.shellHeight - 260, 0);
  /* …the composer rides that reflow 1:1 (260px, no margin absorption left
     to hide behind — the inset is 0 so the resting margins stay put)… */
  expect(Math.round(before.barTop - after.barTop)).toBeGreaterThanOrEqual(258);
  expect(Math.round(before.barTop - after.barTop)).toBeLessThanOrEqual(262);
  /* …and the controller stays out of the way: no frozen inline height, no
     inset write, still closed. */
  expect(after.shellInlineHeight).toBe('');
  expect(Number.parseFloat(after.inset) || 0).toBe(0);
  expect(after.open).toBe('false');
  expect(after.phase).toBe('closed');
});

test('resize-mode keyboard restores exactly with no stuck inset or height', async ({ page }) => {
  await mockAuthedApp(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__testActivateMainView('chatView');
  });

  const editor = page.locator('#composerRoot .rich-composer-editor').first();
  await editor.focus();
  await page.waitForTimeout(420);
  const before = await page.evaluate(() => ({
    barTop: document.getElementById('chatInputBar').getBoundingClientRect().top,
    shellHeight: document.getElementById('appShell').getBoundingClientRect().height,
  }));

  await page.setViewportSize({ width: 390, height: 584 });
  await page.waitForTimeout(400);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);

  const restored = await page.evaluate(() => ({
    barTop: document.getElementById('chatInputBar').getBoundingClientRect().top,
    shellHeight: document.getElementById('appShell').getBoundingClientRect().height,
    shellInlineHeight: document.getElementById('appShell').style.height,
    inset: document.documentElement.style.getPropertyValue('--keyboard-inset'),
    phase: document.documentElement.dataset.keyboardPhase,
  }));
  expect(Math.round(restored.barTop)).toBe(Math.round(before.barTop));
  expect(Math.round(restored.shellHeight)).toBe(Math.round(before.shellHeight));
  expect(restored.shellInlineHeight).toBe('');
  expect(Number.parseFloat(restored.inset) || 0).toBe(0);
  expect(restored.phase).toBe('closed');
});

test('a second input line expands the mobile composer and keeps the latest message unobscured', async ({
  page,
}) => {
  await mockAuthedApp(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__testActivateMainView('chatView');
    for (let index = 0; index < 18; index += 1) {
      window.addMessage(
        'assistant',
        `Pinned reply ${index + 1}: the complete line must stay above the expanding composer.`,
      );
    }
  });
  await expect(page.locator('#msgList')).toContainText('Pinned reply 18');

  const before = await page.evaluate(() => {
    const list = document.getElementById('msgList');
    const bar = document.getElementById('chatInputBar');
    list.scrollTop = list.scrollHeight;
    window.__socratesTestState.patch({ ui: { _userScrolledAway: false } });
    return {
      barHeight: bar.getBoundingClientRect().height,
      paddingBottom: Number.parseFloat(getComputedStyle(list).paddingBottom),
    };
  });

  const editor = page.locator('#composerRoot .rich-composer-editor').first();
  await editor.focus();
  await editor.fill('First line');
  await page.waitForTimeout(80);
  const focusedSingleLine = await page
    .locator('#chatInputBar')
    .evaluate((node) => node.getBoundingClientRect().height);
  expect(Math.abs(focusedSingleLine - before.barHeight)).toBeLessThanOrEqual(2);
  await editor.press('Shift+Enter');
  await editor.type('Second line');
  await expect(page.locator('#composerInputWrap')).toHaveClass(/composer-multiline/);
  await page.waitForTimeout(450);

  const after = await page.evaluate(() => {
    const list = document.getElementById('msgList');
    const bar = document.getElementById('chatInputBar');
    const lastBody = list.querySelector('.msg.assistant:last-child .msg-body');
    return {
      barHeight: bar.getBoundingClientRect().height,
      paddingBottom: Number.parseFloat(getComputedStyle(list).paddingBottom),
      distanceFromBottom: Math.round(list.scrollHeight - list.scrollTop - list.clientHeight),
      clearance: Math.round(
        bar.getBoundingClientRect().top - lastBody.getBoundingClientRect().bottom,
      ),
      listBottom: Math.round(list.getBoundingClientRect().bottom),
      barTop: Math.round(bar.getBoundingClientRect().top),
    };
  });

  expect(after.barHeight).toBeGreaterThan(before.barHeight);
  // Multiline typing resizes the real composer; it must not add transcript padding.
  expect(after.paddingBottom).toBe(before.paddingBottom);
  expect(after.listBottom).toBeLessThanOrEqual(after.barTop);
  expect(after.distanceFromBottom).toBeLessThanOrEqual(2);
  expect(after.clearance).toBeGreaterThanOrEqual(8);
});

test('desktop answer bottom remains above the composer', async ({ page }) => {
  await mockAuthedApp(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__testActivateMainView('chatView');
    window.addMessage(
      'assistant',
      Array.from(
        { length: 24 },
        (_, index) => `Answer paragraph ${index + 1}: content remains readable above the composer.`,
      ).join('\n\n'),
    );
  });
  await expect(page.locator('#msgList')).toContainText('Answer paragraph 24');
  await page.evaluate(() => {
    const list = document.getElementById('msgList');
    list.scrollTop = list.scrollHeight;
  });

  const geometry = await page.evaluate(() => {
    const list = document.getElementById('msgList');
    const lastBody = list.querySelector('.msg.assistant:last-child .msg-body');
    const bar = document.getElementById('chatInputBar');
    return {
      clearance: Math.round(
        bar.getBoundingClientRect().top - lastBody.getBoundingClientRect().bottom,
      ),
      paddingBottom: Number.parseFloat(getComputedStyle(list).paddingBottom),
      listBottom: Math.round(list.getBoundingClientRect().bottom),
      barTop: Math.round(bar.getBoundingClientRect().top),
    };
  });
  expect(geometry.paddingBottom).toBe(24);
  expect(geometry.listBottom).toBeLessThanOrEqual(geometry.barTop);
  expect(geometry.clearance).toBeGreaterThanOrEqual(8);
});

test('conversation transcript remains independently scrollable', async ({ page }) => {
  await mockAuthedApp(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__testActivateMainView('chatView');
    window.addMessage('user', `Scrollable history 1: ${'conversation content '.repeat(8)}`);
  });
  // Establish an appended conversation before adding the remaining turns.
  // A single bulk replacement deliberately mounts only a bounded history tail.
  await expect(page.locator('#msgList .msg').first()).toContainText('Scrollable history 1:');
  await page.evaluate(() => {
    for (let index = 1; index < 32; index += 1) {
      window.addMessage(
        index % 2 ? 'assistant' : 'user',
        `Scrollable history ${index + 1}: ${'conversation content '.repeat(8)}`,
      );
    }
  });
  await expect(page.locator('#msgList .msg')).toHaveCount(32);

  const transcript = page.locator('#msgList');
  const geometry = await transcript.evaluate((list) => {
    list.scrollTop = list.scrollHeight;
    return {
      parentId: list.parentElement?.id,
      overflowY: getComputedStyle(list).overflowY,
      clientHeight: list.clientHeight,
      scrollHeight: list.scrollHeight,
      bottomScrollTop: list.scrollTop,
    };
  });

  /* #chatPage is the structural owner of the chat surface; it renders as
     display:contents so #msgList still sits in mainContent's flex column. */
  expect(geometry.parentId).toBe('chatPage');
  expect(geometry.overflowY).toBe('auto');
  expect(geometry.clientHeight).toBeGreaterThan(0);
  expect(geometry.scrollHeight).toBeGreaterThan(geometry.clientHeight);
  expect(geometry.bottomScrollTop).toBeGreaterThan(0);

  await transcript.hover();
  await page.mouse.wheel(0, -500);
  await expect
    .poll(() => transcript.evaluate((list) => list.scrollTop))
    .toBeLessThan(geometry.bottomScrollTop);
});

test('a growing composer keeps the latest message visible and the transcript pinned', async ({
  page,
}) => {
  await mockAuthedApp(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__testActivateMainView('chatView');
    window.addMessage(
      'user',
      'Composer resize history 1: enough content to keep the transcript scrollable.',
    );
  });
  await expect(page.locator('#msgList .msg').first()).toContainText('Composer resize history 1:');
  await page.evaluate(() => {
    for (let index = 1; index < 18; index += 1) {
      window.addMessage(
        index % 2 ? 'assistant' : 'user',
        `Composer resize history ${index + 1}: enough content to keep the transcript scrollable.`,
      );
    }
  });
  await expect(page.locator('#msgList .msg')).toHaveCount(18);
  await page.evaluate(() => {
    const list = document.getElementById('msgList');
    list.scrollTop = list.scrollHeight;
    window.__socratesTestState.patch({ ui: { _userScrolledAway: false } });
  });

  await page.evaluate(() => {
    document.getElementById('composerInputWrap').style.minHeight = '240px';
  });
  /* The composer→transcript re-pin runs through a ResizeObserver + rAF
     follow sequence in legacy/scroll.ts — poll for the settled state instead
     of racing a fixed delay on slower runners. */
  await expect
    .poll(() =>
      page.evaluate(() => {
        const list = document.getElementById('msgList');
        return Math.round(list.scrollHeight - list.scrollTop - list.clientHeight);
      }),
    )
    .toBeLessThanOrEqual(2);

  const geometry = await page.evaluate(() => {
    const list = document.getElementById('msgList');
    const lastBody = list.querySelector('.msg:last-child .msg-body');
    const bar = document.getElementById('chatInputBar');
    return {
      distanceFromBottom: Math.round(list.scrollHeight - list.scrollTop - list.clientHeight),
      clearance: Math.round(
        bar.getBoundingClientRect().top - lastBody.getBoundingClientRect().bottom,
      ),
      paddingBottom: Number.parseFloat(getComputedStyle(list).paddingBottom),
      barHeight: Math.round(bar.getBoundingClientRect().height),
      listBottom: Math.round(list.getBoundingClientRect().bottom),
      barTop: Math.round(bar.getBoundingClientRect().top),
    };
  });

  expect(geometry.paddingBottom).toBe(24);
  expect(geometry.listBottom).toBeLessThanOrEqual(geometry.barTop);
  expect(geometry.distanceFromBottom, JSON.stringify(geometry)).toBeLessThanOrEqual(2);
  expect(geometry.clearance, JSON.stringify(geometry)).toBeGreaterThanOrEqual(8);
});

test('late growth in the latest answer follows pinned readers but preserves manual scroll', async ({
  page,
}) => {
  await mockAuthedApp(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);

  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__testActivateMainView('chatView');
    window.addMessage(
      'user',
      'Late layout history 1: async rich content may change this answer height.',
    );
  });
  await expect(page.locator('#msgList .msg').first()).toContainText('Late layout history 1:');
  await page.evaluate(() => {
    for (let index = 1; index < 20; index += 1) {
      window.addMessage(
        index % 2 ? 'assistant' : 'user',
        `Late layout history ${index + 1}: async rich content may change this answer height.`,
      );
    }
  });
  await expect(page.locator('#msgList .msg')).toHaveCount(20);
  // Fixture insertion may start its own glide. Let it finish before setting
  // the scroll position that the late-content observer should preserve.
  await expect(page.locator('#msgList')).not.toHaveAttribute('data-auto-scrolling', 'true');
  await page.evaluate(() => {
    const list = document.getElementById('msgList');
    list.scrollTop = list.scrollHeight;
    window.__socratesTestState.patch({ ui: { _userScrolledAway: false } });
  });
  await expect
    .poll(() =>
      page
        .locator('#msgList')
        .evaluate((list) => list.scrollHeight - list.scrollTop - list.clientHeight),
    )
    .toBeLessThanOrEqual(2);
  await page.evaluate(() => {
    const list = document.getElementById('msgList');
    const body = list.querySelector('.msg:last-child .msg-body');
    const lateContent = document.createElement('div');
    lateContent.dataset.testLateContent = '1';
    lateContent.style.height = '240px';
    body.appendChild(lateContent);
  });
  await page.waitForTimeout(150);

  const pinnedDistance = await page.evaluate(() => {
    const list = document.getElementById('msgList');
    return Math.round(list.scrollHeight - list.scrollTop - list.clientHeight);
  });
  expect(pinnedDistance).toBeLessThanOrEqual(2);

  const awayTop = await page.evaluate(() => {
    const list = document.getElementById('msgList');
    list.scrollTop = Math.max(0, list.scrollTop - 240);
    window.__socratesTestState.patch({ ui: { _userScrolledAway: true } });
    const top = list.scrollTop;
    const lateContent = list.querySelector('[data-test-late-content="1"]');
    lateContent.style.height = '420px';
    return top;
  });
  await page.waitForTimeout(150);

  const preservedTop = await page.locator('#msgList').evaluate((list) => list.scrollTop);
  expect(Math.round(preservedTop)).toBe(Math.round(awayTop));

  const finalGeometry = await page.locator('#msgList').evaluate((list) => {
    list.scrollTop = list.scrollHeight;
    const lastBody = list.querySelector('.msg:last-child .msg-body');
    const bar = document.getElementById('chatInputBar');
    return {
      distanceFromBottom: Math.round(list.scrollHeight - list.scrollTop - list.clientHeight),
      clearance: Math.round(
        bar.getBoundingClientRect().top - lastBody.getBoundingClientRect().bottom,
      ),
    };
  });
  expect(finalGeometry.distanceFromBottom).toBeLessThanOrEqual(2);
  expect(finalGeometry.clearance).toBeGreaterThanOrEqual(8);
});
