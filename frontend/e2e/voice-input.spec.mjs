import { test, expect } from './_state-fixture.mjs';
import { gotoAndSettle, rgbChannels } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

async function installVoiceMocks(page, options) {
  await page.addInitScript((options) => {
    window.__voiceCaptureRequests = 0;
    window.__voicePermissionQueries = 0;

    class FakeRecognition {
      constructor() {
        window.__voiceRecognition = this;
        this.active = false;
      }

      start() {
        window.__voiceStartedWithGesture = navigator.userActivation?.isActive;
        if (options.throwName) throw new DOMException('Cannot start', options.throwName);
        if (options.error) {
          // An embedded browser may provide no end event after refusing to start.
          setTimeout(() => this.onerror?.({ error: options.error }), 0);
          return;
        }
        this.active = true;
        setTimeout(() => {
          this.onstart?.();
          this.onspeechstart?.();
        }, 0);
      }

      stop() {
        if (!this.active) return;
        this.active = false;
        /* A short flush window lets the spec observe the transcribing state
           before the final result lands. */
        setTimeout(() => {
          this.onresult?.({
            resultIndex: 0,
            results: [{ isFinal: true, 0: { transcript: 'voice test' } }],
          });
          this.onend?.();
        }, 200);
      }

      abort() {
        if (!this.active) return;
        this.active = false;
        setTimeout(() => this.onend?.(), 200);
      }
    }

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        async getUserMedia() {
          window.__voiceCaptureRequests += 1;
          throw new DOMException('The separate capture may not start', 'NotFoundError');
        },
      },
    });
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: {
        async query() {
          window.__voicePermissionQueries += 1;
          if (options.permission === 'unsupported') throw new TypeError('Unknown permission name');
          return { state: options.permission || 'granted' };
        },
      },
    });
    window.SpeechRecognition = FakeRecognition;
  }, options);
}

async function bootVoiceFixture(page, viewport, options = {}) {
  await page.setViewportSize(viewport);
  await mockAuthedApp(page);
  await installVoiceMocks(page, options);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
}

async function enterChat(page) {
  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__socratesTestState.patch({ session: { topic: 'Voice input check' } });
    window.__socratesTestState.patch({
      session: { currentSessionId: '55555555-5555-4555-8555-555555555555' },
    });
    window.__testActivateMainView('chatView');
    document.body.dataset.conversationActive = 'true';
  });
  await page.waitForTimeout(300);
}

test('phone home header carries the incognito toggle; new-chat stays out of it', async ({
  page,
}) => {
  await bootVoiceFixture(page, { width: 390, height: 844 });
  /* 2026-11-26 reference: the home header keeps the drawer button and the
     mode pill, with the temporary-chat (glasses) toggle on the right.
     New-chat is hidden here. The 更多 menu keeps its incognito item too. */
  const newChat = page.locator('#mobileNewChatBtn');
  const incognito = page.locator('#homeIncognitoBtn');
  await expect(newChat).toBeHidden();
  await expect(incognito).toBeVisible();
  await expect(incognito).toHaveAttribute('aria-label', 'Incognito chat');
  await expect(incognito).toHaveAttribute('aria-pressed', 'false');
  const [pill, glasses] = await Promise.all([
    page.locator('.top-mode-switch').boundingBox(),
    incognito.boundingBox(),
  ]);
  expect(glasses.x).toBeGreaterThan(pill.x + pill.width);
  expect(glasses.x + glasses.width).toBeLessThanOrEqual(390);
  await incognito.click();
  await expect(page.locator('body')).toHaveAttribute('data-incognito', 'true');
  await expect(incognito).toHaveAttribute('aria-pressed', 'true');

  await page.locator('#sidebarOpenBtn').click();
  await expect(page.locator('#sidebar')).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Primary navigation' })
    .getByRole('button', { name: 'More', exact: true })
    .click();
  const popover = page.locator('#moreNavPopover');
  await expect(popover).toBeVisible();
  const incognitoItem = popover.getByRole('menuitemcheckbox', { name: 'Incognito chat' });
  await expect(incognitoItem).toBeVisible();
  await expect(incognitoItem).toHaveAttribute('aria-checked', 'true');
  await incognitoItem.click();
  await expect(page.locator('body')).toHaveAttribute('data-incognito', 'false');
  await expect(incognito).toHaveAttribute('aria-pressed', 'false');

  await enterChat(page);

  /* New-chat becomes available in the active conversation header;
     the incognito toggle yields its slot to the conversation actions. */
  await expect(newChat).toBeVisible();
  await expect(incognito).toBeHidden();
});

test('the phone starts native dictation from the click and shows detected speech', async ({ page }) => {
  const consoleErrors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  await bootVoiceFixture(page, { width: 390, height: 844 });
  expect(new URL(page.url()).pathname).toBe('/');
  expect(await page.title()).not.toBe('');
  await expect(page.locator('#appShell')).toBeVisible();
  await expect(
    page.locator('vite-error-overlay, nextjs-portal, #webpack-dev-server-client-overlay'),
  ).toHaveCount(0);
  expect(await page.evaluate(() => typeof window.stopSpeechInput)).toBe('undefined');

  const wrap = page.locator('#composerInputWrap');
  const primary = page.locator('#composerPrimaryBtn');
  const editor = page.locator('#composerRoot .rich-composer-editor');
  const mic = wrap.locator('#composerMicBtn');
  /* 2026-11-29 reference: dictation lives on the always-visible microphone;
     the empty primary is the muted (disabled) send arrow, not a voice disc. */
  await expect(mic).toBeVisible();
  await expect(wrap.getByRole('button', { name: 'Voice input', exact: true })).toHaveCount(1);
  await expect(mic).toHaveAttribute('aria-label', 'Voice input');
  await expect(primary).toHaveAttribute('aria-label', 'Send');
  await expect(editor).toHaveCSS('text-align', 'left');
  await expect(primary.locator('[data-ui-icon=waveform]')).toHaveCount(0);
  await expect(primary).toHaveAttribute('data-voice', 'false');
  await expect(primary).toBeDisabled();

  await editor.click();
  const emptyCaret = await editor.evaluate((node) => {
    const paragraph = node.querySelector('p');
    const editorRect = node.getBoundingClientRect();
    const paragraphRect = paragraph?.getBoundingClientRect();
    const placeholder = paragraph ? getComputedStyle(paragraph, '::before') : null;
    const selection = window.getSelection();
    return {
      anchorOffset: selection?.anchorOffset ?? -1,
      editorLeft: editorRect.left,
      paragraphLeft: paragraphRect?.left ?? -1,
      paddingLeft: Number.parseFloat(getComputedStyle(node).paddingLeft),
      placeholderPosition: placeholder?.position ?? '',
      placeholderFloat: placeholder?.cssFloat ?? '',
    };
  });
  expect(emptyCaret.anchorOffset).toBe(0);
  expect(emptyCaret.paragraphLeft).toBeLessThanOrEqual(
    emptyCaret.editorLeft + emptyCaret.paddingLeft + 1,
  );
  expect(emptyCaret.placeholderPosition).toBe('absolute');
  expect(emptyCaret.placeholderFloat).toBe('none');
  await page.screenshot({
    path: 'test-results/socrates-composer-empty-focused.png',
    fullPage: true,
  });

  await editor.pressSequentially('typed');
  await expect(primary).toHaveAttribute('data-ready', 'true');
  await expect(mic).toHaveAttribute('aria-label', 'Voice input');
  await expect(primary).toHaveAccessibleName('Send');
  await expect(primary).toBeEnabled();
  await page.screenshot({ path: 'test-results/socrates-composer-with-text.png', fullPage: true });
  await editor.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
  await editor.press('Backspace');
  expect(await primary.evaluate((button) => button.dataset.ready === 'true')).toBe(false);
  await expect(primary).toHaveAttribute('data-voice', 'false');
  await expect(primary).toBeDisabled();

  await mic.press('Enter');
  await expect(mic).toHaveAttribute('data-voice-phase', 'recording');
  await expect(mic).toBeFocused();
  await expect(mic).toHaveAttribute('aria-pressed', 'true');
  await expect(mic).toHaveAttribute('aria-label', 'Stop voice input');
  await expect(wrap).toHaveClass(/voice-recording-active/);
  const spectrum = wrap.locator('.composer-voice-spectrum');
  await expect(spectrum).toBeVisible();
  await expect(spectrum).toHaveAttribute('data-speaking', 'true');
  expect(await page.evaluate(() => window.__voiceStartedWithGesture)).toBe(true);
  expect(await page.evaluate(() => window.__voicePermissionQueries)).toBe(0);
  await expect(spectrum.locator('span')).not.toHaveCount(0);
  await expect(editor).toBeHidden();
  await expect(primary).toBeDisabled();
  /* Phones hide the timer, as the reference does. */
  await expect(wrap.locator('[data-composer-voice-timer]')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/voice-input-mobile.png', fullPage: true });

  await mic.click();
  await expect(mic).toHaveAttribute('data-voice-phase', 'transcribing');
  await expect(mic).toHaveAttribute('aria-label', 'Cancel voice input');
  await expect(wrap).not.toHaveClass(/voice-recording-active/);
  await expect(editor).toContainText('voice test');
  expect(await page.evaluate(() => window.__voiceCaptureRequests)).toBe(0);
  await expect(mic).toHaveAttribute('aria-pressed', 'false');
  await expect(primary).toHaveAttribute('aria-label', 'Send');
  expect(consoleErrors).toEqual([]);
});

test('desktop dictation keeps the editor and shows the recording timer', async ({ page }) => {
  await bootVoiceFixture(page, { width: 1280, height: 900 });
  const wrap = page.locator('#composerInputWrap');
  const editor = page.locator('#composerRoot .rich-composer-editor');
  const mic = wrap.locator('#composerMicBtn');

  await mic.click();
  await expect(mic).toHaveAttribute('data-voice-phase', 'recording');
  await expect(mic).toHaveAttribute('aria-label', 'Stop voice input');
  const timer = wrap.locator('[data-composer-voice-timer]');
  await expect(timer).toBeVisible();
  await expect(timer).toContainText(/Recording \d+s/);
  /* The spectrum is the phone replacement for the editor; desktop keeps
     the draft visible while it records. */
  await expect(wrap.locator('.composer-voice-spectrum')).toHaveCount(0);
  await expect(editor).toBeVisible();
  await page.screenshot({ path: 'test-results/voice-input-desktop.png', fullPage: true });

  await mic.click();
  await expect(wrap).not.toHaveClass(/voice-recording-active/);
  await expect(editor).toContainText('voice test');
  await expect(mic).toHaveAttribute('aria-pressed', 'false');
});

test('the chat mic uses the same inline recording state', async ({ page }) => {
  await bootVoiceFixture(page, { width: 390, height: 844 });
  await enterChat(page);

  const wrap = page.locator('#composerInputWrap');
  const primary = page.locator('#composerPrimaryBtn');
  const editor = page.locator('#composerRoot .rich-composer-editor');
  await expect(wrap).toBeVisible();
  const mic = wrap.locator('#composerMicBtn');
  /* 2026-11-29 reference: dictation lives on the always-visible microphone;
     the empty primary is the muted (disabled) send arrow, not a voice disc. */
  await expect(mic).toBeVisible();
  await expect(wrap.getByRole('button', { name: 'Voice input', exact: true })).toHaveCount(1);
  await expect(mic).toHaveAttribute('aria-label', 'Voice input');
  await expect(primary).toHaveAttribute('aria-label', 'Send');
  await expect(editor).toHaveCSS('text-align', 'left');
  await expect(primary.locator('[data-ui-icon=waveform]')).toHaveCount(0);
  await expect(primary).toHaveAttribute('data-voice', 'false');
  await expect(primary).toBeDisabled();

  await mic.click();
  await expect(mic).toHaveAttribute('data-voice-phase', 'recording');
  await expect(wrap).toHaveClass(/voice-recording-active/);
  await expect(wrap.locator('.composer-voice-spectrum')).toBeVisible();
  await expect(wrap.locator('.composer-editor-root')).toBeVisible();

  await mic.click();
  await expect(mic).toHaveAttribute('data-voice-phase', 'transcribing');
  await expect(wrap).not.toHaveClass(/voice-recording-active/);
  await expect(editor).toContainText('voice test');
  await expect(primary).toHaveAttribute('aria-label', 'Send');
});

test('canceling while transcribing discards the transcript and releases the mic', async ({
  page,
}) => {
  await bootVoiceFixture(page, { width: 390, height: 844 });
  const wrap = page.locator('#composerInputWrap');
  const editor = page.locator('#composerRoot .rich-composer-editor');
  const mic = wrap.locator('#composerMicBtn');

  await mic.click();
  await expect(mic).toHaveAttribute('data-voice-phase', 'recording');
  await expect(mic).toHaveAttribute('aria-pressed', 'true');

  /* First click stops the recognizer; the second click is the cancel
     affordance while its final result is still in flight. */
  await mic.click();
  await expect(mic).toHaveAttribute('data-voice-phase', 'transcribing');
  await mic.click();

  await expect(wrap).not.toHaveClass(/voice-recording-active/);
  await expect(editor).toHaveText('');
  expect(await page.evaluate(() => window.__voiceCaptureRequests)).toBe(0);
  /* The microphone keeps focus; the empty landing hides disabled send. */
  await expect(mic).toHaveAttribute('aria-label', 'Voice input');
  await expect(mic).toBeFocused();
  await expect(wrap.locator('#composerPrimaryBtn')).toBeHidden();
  await expect(wrap.locator('#composerPrimaryBtn')).toBeDisabled();
});

for (const { error, permission, expected } of [
  { error: 'not-allowed', permission: 'granted', expected: 'Speech recognition is unavailable.' },
  { error: 'not-allowed', permission: 'unsupported', expected: 'Speech recognition is unavailable.' },
  { error: 'not-allowed', permission: 'denied', expected: 'Allow microphone access for this site' },
  { error: 'service-not-allowed', permission: 'unsupported', expected: 'Speech recognition is unavailable.' },
  { error: 'audio-capture', permission: 'granted', expected: 'No microphone audio is available.' },
  { error: 'network', permission: 'granted', expected: 'Could not reach the browser’s speech service.' },
]) {
  test(`phone voice failure is reported accurately: ${error} / ${permission}`, async ({ page }) => {
    await bootVoiceFixture(page, { width: 390, height: 844 }, { error, permission });
    const mic = page.locator('#composerMicBtn');
    await mic.click();
    await expect(page.getByText(expected, { exact: false })).toBeVisible();
    await expect(mic).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => window.__voiceCaptureRequests)).toBe(0);
    expect(await page.evaluate(() => window.__voicePermissionQueries)).toBe(error === 'not-allowed' ? 1 : 0);
  });
}

test('a missing input device is not reported as a permission refusal', async ({ page }) => {
  await bootVoiceFixture(page, { width: 390, height: 844 }, { throwName: 'NotFoundError' });
  const mic = page.locator('#composerMicBtn');
  await mic.click();
  await expect(page.getByText('No microphone audio is available.', { exact: false })).toBeVisible();
  await expect(mic).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => window.__voicePermissionQueries)).toBe(0);
});
