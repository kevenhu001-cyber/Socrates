import { test, expect } from './_state-fixture.mjs';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

test('mobile composer stays two-row on landing and in a conversation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await mockAuthedApp(page, { lang: 'zh' });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  const host = page.locator('#composerInputWrap');
  const frame = host.locator('[data-composer-frame]');
  const editor = host.locator('.rich-composer-editor');
  const tools = host.locator('#composerToolsBtn');
  const mic = host.locator('#composerMicBtn');
  const primary = host.locator('#composerPrimaryBtn');
  const originalEditor = await editor.elementHandle();

  const checkStacked = async () => {
    await expect(frame).toHaveAttribute('data-expanded', 'true');
    await expect(frame).toHaveCSS('height', '86px');
    await expect(frame).toHaveCSS('border-radius', '28px');
    const compact = await frame.boundingBox();
    const hostBox = await host.boundingBox();
    expect(compact.width).toBeLessThanOrEqual(hostBox.width + 1);
    expect(compact.x - hostBox.x).toBeCloseTo((hostBox.width - compact.width) / 2, 0);
    const editorBox = await editor.boundingBox();
    const [plus, action] = await Promise.all([tools.boundingBox(), primary.boundingBox()]);
    expect(editorBox.y + editorBox.height).toBeLessThan(plus.y);
    expect(plus.y).toBeCloseTo(action.y, 0);
    /* 2026-11-29 reference: the microphone stays beside the send disc on an
       empty draft (the 11-26 voice disc that hid it is retired). */
    await expect(mic).toBeVisible();
    return compact;
  };

  const compact = await checkStacked();
  await page.screenshot({ path: 'test-results/mobile-composer-idle.png' });
  const mid = await frame.evaluate(async (node) => {
    node.querySelector('.rich-composer-editor').focus();
    await new Promise(requestAnimationFrame);
    const body = node.querySelector('[data-composer-slot="body"]');
    const transitions = [...node.getAnimations(), ...body.getAnimations()];
    for (const animation of transitions) {
      animation.pause();
      animation.currentTime = animation.effect.getTiming().duration / 2;
    }
    const { width, height } = node.getBoundingClientRect();
    for (const animation of transitions) animation.play();
    return { width, height };
  });
  await expect(editor).toBeFocused();
  await expect(host.locator('[data-composer-control=effort]')).toBeVisible();
  await expect(frame).toHaveCSS('height', '86px');
  await expect(frame).toHaveCSS('border-radius', '28px');
  const expanded = await frame.boundingBox();
  expect(mid.width).toBeCloseTo(compact.width, 0);
  expect(expanded.width).toBeCloseTo(compact.width, 0);
  expect(mid.height).toBeCloseTo(compact.height, 0);
  expect(expanded.height).toBeCloseTo(compact.height, 0);
  const editorBox = await editor.boundingBox();
  const controls = await Promise.all([tools, primary].map((control) => control.boundingBox()));
  expect(editorBox.y + editorBox.height).toBeLessThan(controls[0].y);
  for (const control of controls) expect(control.y).toBeCloseTo(controls[0].y, 0);
  await page.screenshot({ path: 'test-results/mobile-composer-focused.png' });

  await editor.fill('草稿');
  await expect(primary).toBeEnabled();
  await expect(mic).toBeVisible();
  await editor.evaluate((node) => node.blur());
  await expect(editor).not.toBeFocused();
  await expect(editor).toHaveText('草稿');
  await expect(frame).toHaveAttribute('data-expanded', 'true');
  await editor.press('ControlOrMeta+a');
  await editor.press('Backspace');
  await expect(editor).toBeEmpty();
  /* 2026-11-29 reference: an empty draft shows the muted (disabled) send
     arrow beside the microphone; the 11-26 voice disc is retired. */
  await expect(primary).toHaveAttribute('data-voice', 'false');
  await expect(primary).toBeDisabled();
  await expect(mic).toBeVisible();
  await editor.evaluate((node) => node.blur());
  await checkStacked();

  await page.evaluate(() => {
    window.__testActivateMainView('chatView');
    document.body.dataset.conversationActive = 'true';
  });
  await expect(page.locator('#chatComposerSlot').locator(frame)).toBeVisible();
  const chatCompact = await checkStacked();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await editor.click();
  await expect(frame).toHaveCSS('height', '86px');
  const geometryTransitions = await frame.evaluate(
    (node) =>
      node.getAnimations().filter(({ transitionProperty }) => transitionProperty === 'max-width')
        .length,
  );
  expect(geometryTransitions).toBe(0);
  const chatExpanded = await frame.boundingBox();
  expect(chatExpanded.width).toBeCloseTo(chatCompact.width, 0);
  expect(chatExpanded.y + chatExpanded.height).toBeCloseTo(chatCompact.y + chatCompact.height, 0);
  expect(await editor.evaluate((current, original) => current === original, originalEditor)).toBe(
    true,
  );
  await editor.evaluate((node) => node.blur());
  await checkStacked();
});

/* This visual regression deliberately uses mockAuthedApp: browser coverage
   must exercise the post-login shell without depending on a real account. */
test('mobile composer keeps model selector and reference controls discoverable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockAuthedApp(page, {
    lang: 'zh',
    apiKeys: {
      providers: [
        {
          id: 'luna',
          label: '5.6 Luna',
          model: 'luna-1',
          url: 'https://models.example.test/v1',
          isMultimodal: false,
          hasKey: true,
          isActive: true,
        },
      ],
      activeId: 'luna',
    },
  });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__socratesTestState.patch({ session: { topic: 'Mobile reference check' } });
    window.__socratesTestState.patch({
      session: { currentSessionId: '66666666-6666-4666-8666-666666666666' },
    });
    window.__testActivateMainView('chatView');
    document.body.dataset.conversationActive = 'true';
  });
  await page.waitForTimeout(250);

  const composer = page.locator('#composerInputWrap');
  const editor = page.locator('#composerRoot .rich-composer-editor');
  const effort = composer.locator('#effortTrigger');
  await expect(page.locator('#mobileMode')).toHaveCount(0);
  await expect(page.locator('#topModeSwitch')).toBeHidden();
  await expect(composer.locator('#composerMicBtn')).toBeVisible();
  /* 2026-11-29 reference: the empty primary is the muted send arrow; voice
     input is the microphone beside it. */
  await expect(composer.locator('#composerPrimaryBtn')).toHaveAttribute('aria-label', '发送');
  await expect(composer.locator('#composerPrimaryBtn')).toBeDisabled();
  await expect(composer.locator('#composerPrimaryBtn [data-ui-icon=waveform]')).toHaveCount(0);
  await expect(composer.locator('#composerMicBtn')).toHaveAttribute('aria-label', '语音输入');
  await editor.click();
  await expect(composer).toHaveClass(/composer-focused/);
  await expect(composer.locator('[data-composer-control=effort]')).toBeVisible();

  await expect(effort).toContainText('中');
  await effort.click();
  const pop = page.locator('.chat-config-pop');
  await expect(pop).toBeVisible();
  await expect(page.locator('#topModelSwitcher')).toBeHidden();
  await expect(pop.getByRole('option', { name: /5.6 Luna/ })).toBeVisible();
  await pop.getByRole('button', { name: /^模型设置$/ }).click();
  await pop.getByRole('button', { name: /^思考强度/ }).click();
  await expect(effort).toContainText('思考强度');
  await expect(pop.locator('.chat-config-effort-header')).toContainText('中');
  const slider = pop.getByRole('slider', { name: '思考强度' });
  await expect(slider).toHaveAttribute('aria-valuetext', '中');

  const popBox = await pop.boundingBox();
  const triggerBox = await effort.boundingBox();
  expect(popBox.y + popBox.height).toBeLessThan(triggerBox.y);
  await page.screenshot({ path: 'test-results/socrates-mobile-composer-reference.png' });
  await pop.getByRole('button', { name: /返回模型设置/ }).click();
  await pop.getByRole('button', { name: /返回模型列表/ }).click();
  await expect(pop.getByRole('option', { name: /5.6 Luna/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(pop).toBeHidden();
  await expect(editor).toBeFocused();
});

test('desktop configuration reuses the same content in an anchored popover', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await mockAuthedApp(page, { lang: 'zh' });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  const trigger = page.locator('#topModelSwitcher');
  await trigger.click();
  const pop = page.locator('.chat-config-pop');
  await expect(pop).toBeVisible();
  const geometry = await pop.boundingBox();
  expect(geometry?.width).toBeLessThanOrEqual(304);
  /* Desktop configuration is anchored below the top-bar model switcher. */
  const triggerBox = await trigger.boundingBox();
  expect(geometry?.y ?? 0).toBeGreaterThanOrEqual((triggerBox?.y ?? 0) + (triggerBox?.height ?? 0));

  await pop.getByRole('button', { name: /^模型设置$/ }).click();
  await pop.getByRole('button', { name: /^速度/ }).click();
  await expect(pop.getByRole('option', { name: /快速/ })).toBeVisible();
  await pop.getByRole('option', { name: /快速/ }).click();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('socrates-response-speed')))
    .toBe('fast');

  await pop.getByRole('button', { name: /思考强度/ }).click();
  const slider = pop.locator('input[type="range"]');
  await expect(slider).toBeVisible();
  /* React-controlled input: set through the native setter so the synthetic
     onChange sees a real value transition. */
  await slider.evaluate((node) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(node, '3');
    node.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('socrates-reasoning-effort')))
    .toBe('high');

  /* Escape returns through model settings and the list before dismissing. */
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(pop).toBeHidden();
});

for (const width of [320, 360, 430]) {
  test(`phone composer keeps a stable two-row layout at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await mockAuthedApp(page, { lang: 'en' });
    await gotoAndSettle(page, '/');
    await waitForAppShell(page);
    const host = page.locator('#composerInputWrap');
    const frame = host.locator('[data-composer-frame]');
    const editor = host.locator('.rich-composer-editor');
    await expect(frame).toHaveCSS('height', '86px');
    await expect(frame).toHaveCSS('border-radius', '28px');
    const idle = await frame.boundingBox();
    await editor.click();
    await expect(frame).toHaveCSS('height', '86px');
    const focused = await frame.boundingBox();
    expect(focused.width).toBeCloseTo(idle.width, 0);
    expect(focused.height).toBeCloseTo(idle.height, 0);
    expect(focused.x).toBeGreaterThanOrEqual(0);
    expect(focused.x + focused.width).toBeLessThanOrEqual(width + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width + 1,
    );
  });
}

test('phone long drafts stay scrollable above a keyboard without remounting the editor', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  const frame = page.locator('#composerInputWrap [data-composer-frame]');
  const editor = frame.locator('.rich-composer-editor');
  const primary = frame.locator('#composerPrimaryBtn');
  await expect(editor).toHaveAttribute('role', 'textbox');
  await expect(editor).toHaveAttribute('aria-multiline', 'true');
  await expect
    .poll(() => primary.evaluate((node) => node.title === node.getAttribute('aria-label')))
    .toBe(true);
  const handle = await editor.elementHandle();
  await editor.fill(Array.from({ length: 20 }, (_, i) => 'Draft line ' + i).join('\n'));
  await expect(primary).toHaveAttribute('data-ready', 'true');
  await expect.poll(() => editor.evaluate((node) => node.clientHeight)).toBeLessThanOrEqual(220);
  // A local inherited inset models overlay IME geometry without racing the
  // real keyboard controller's document-level writes.
  await frame.evaluate((node) => node.style.setProperty('--keyboard-inset', '500px'));
  await expect.poll(() => editor.evaluate((node) => node.clientHeight)).toBeLessThanOrEqual(138);
  expect(await editor.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
  expect(await editor.evaluate((node, original) => node === original, handle)).toBe(true);
  await expect(primary).toBeEnabled();
  await frame.evaluate((node) => node.style.removeProperty('--keyboard-inset'));
  await editor.fill('Short draft');
  await expect(frame).toHaveCSS('height', '86px');
});
