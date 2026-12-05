import { test, expect } from './_state-fixture.mjs';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';
import { prepareChatWorkbench } from './_chat-workbench.mjs';

async function seedTranscript(page) {
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.evaluate(() => {
    window.__testActivateMainView('chatView');
    window.__socratesTestState.patch({
      session: {
        phase: 'chat',
        currentSessionId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        messages: [],
      },
    });
    window.addMessage('user', 'First question.');
    window.addMessage('assistant', 'First answer.');
    window.addMessage('user', 'Second question.');
    window.addMessage('assistant', 'Second answer.');
  });
  await expect(page.locator('#msgList .msg')).toHaveCount(4);
}

for (const touch of [false, true]) {
  test.describe(touch ? 'touch transcript actions' : 'desktop transcript actions', () => {
    test.use(
      touch
        ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
        : { viewport: { width: 1280, height: 800 } },
    );

    test('only the latest message of each role has a toolbar; history opens a menu', async ({
      page,
    }) => {
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await seedTranscript(page);
      /* The glyph lives inside the SDK Button's `ButtonInner` span, so the
         control box is the closest <button>, not the svg's parent. */
      const icons = page.locator('.msg.assistant').last().locator('.msg-toolbar button svg');
      await expect(icons).toHaveCount(6);
      const geometry = await icons.evaluateAll((nodes) =>
        nodes.map((svg) => {
          const icon = svg.getBoundingClientRect();
          const hit = svg.closest('button').getBoundingClientRect();
          const ink = svg.getBBox();
          return {
            width: icon.width,
            height: icon.height,
            hitWidth: hit.width,
            hitHeight: hit.height,
            centerY: icon.y + icon.height / 2,
            offsetX: icon.x + icon.width / 2 - hit.x - hit.width / 2,
            offsetY: icon.y + icon.height / 2 - hit.y - hit.height / 2,
            inkOffsetY: ((ink.y + ink.height / 2 - 12) * icon.height) / 24,
            source: svg.dataset.iconSource,
            stroke: svg.getAttribute('stroke'),
            strokeWidth: svg.getAttribute('stroke-width'),
          };
        }),
      );
      for (const icon of geometry) {
        if (icon.source === 'openai-apps-sdk') {
          expect(icon.stroke).toBe('none'); // The More glyph remains filled.
        } else {
          expect(icon.stroke).toBe('currentColor');
          expect(icon.strokeWidth).toBe('1.5');
        }
        expect(icon.width).toBeCloseTo(18, 1);
        expect(icon.height).toBeCloseTo(18, 1);
        /* Phones take the 44px touch rung; the desktop rail stays 32. */
        expect(icon.hitWidth).toBeCloseTo(touch ? 44 : 32, 0);
        expect(icon.hitHeight).toBeCloseTo(touch ? 44 : 32, 0);
        expect(Math.abs(icon.offsetX)).toBeLessThan(0.5);
        expect(Math.abs(icon.offsetY)).toBeLessThan(0.5);
        expect(Math.abs(icon.centerY - geometry[0].centerY)).toBeLessThan(0.5);
        expect(Math.abs(icon.inkOffsetY)).toBeLessThan(1.5);
      }
      for (const role of ['user', 'assistant']) {
        const rows = page.locator(`#msgList .msg.${role}`);
        await expect(rows.first().locator('.msg-toolbar')).toHaveCount(touch ? 0 : 1);
        await expect(rows.last().locator('.msg-toolbar')).toHaveCount(1);
        if (touch) {
          await expect(rows.first().getByRole('button')).not.toBeVisible();
        } else {
          await expect(rows.first().locator('.msg-toolbar')).toHaveCSS('opacity', '0');
        }
        const body = rows.first().locator('.msg-body');
        if (touch) {
          await body.dispatchEvent('pointerdown', {
            pointerType: 'touch',
            clientX: 100,
            clientY: 100,
          });
          await expect(page.locator('.msg-action-menu')).toBeVisible();
          await body.dispatchEvent('pointerup', { pointerType: 'touch' });
        } else await body.click({ button: 'right' });
        const menu = page.locator('.msg-action-menu');
        await expect(menu.getByRole('menuitem', { name: 'Copy', exact: true })).toBeVisible();
        await expect(
          menu.getByRole('menuitem', { name: 'Delete message', exact: true }),
        ).toBeVisible();
        await expect(menu.getByRole('menuitem').last()).toHaveAccessibleName('Delete message');
        await expect(menu.getByRole('separator')).toHaveCount(1);
        await expect(
          menu.getByRole('menuitem', { name: 'Branch from here', exact: true }),
        ).toBeVisible();
        if (role === 'assistant')
          await page.screenshot({
            path: `test-results/message-menu-${encodeURIComponent(touch ? 'mobile' : 'desktop')}.png`,
          });
        await page.keyboard.press('Escape');
        await expect(menu).not.toBeVisible();
      }
      const olderAnswer = page.locator('#msgList .msg.assistant').first();
      await olderAnswer.locator('.msg-body').dispatchEvent('contextmenu');
      await page
        .locator('.msg-action-menu')
        .getByRole('menuitem', { name: 'Delete message', exact: true })
        .click();
      await expect(page.locator('#msgList .msg')).toHaveCount(3);
      await expect(page.locator('#msgList .msg.assistant')).toContainText('Second answer.');
      expect(errors).toEqual([]);
      await page.screenshot({
        path: `test-results/message-actions-${encodeURIComponent(touch ? 'mobile' : 'desktop')}.png`,
      });
    });

    test('movement cancels a long press', async ({ page }) => {
      await seedTranscript(page);
      const body = page.locator('#msgList .msg').first().locator('.msg-body');
      await body.dispatchEvent('pointerdown', { pointerType: 'touch', clientX: 100, clientY: 100 });
      await body.dispatchEvent('pointermove', { pointerType: 'touch', clientX: 100, clientY: 130 });
      await page.waitForTimeout(650);
      await expect(page.locator('.msg-action-menu')).not.toBeVisible();
    });
  });
}

// A version switcher and the action rail share the same control-size rung.
test('branch navigation fits the touch toolbar without clipping its controls', async ({ page }) => {
  await prepareChatWorkbench(page, {
    viewport: { width: 390, height: 844 },
    messages: [
      { clientId: 'branch-user', role: 'user', rawText: 'Try another version.' },
      {
        clientId: 'branch-answer',
        role: 'assistant',
        rawText: 'Second version.',
        branchInfo: {
          currentIndex: 1,
          variants: [
            { clientId: 'branch-first', role: 'assistant', rawText: 'First version.' },
            { clientId: 'branch-answer', role: 'assistant', rawText: 'Second version.' },
          ],
        },
      },
    ],
  });
  const toolbar = page.locator('.msg.assistant .msg-toolbar').last();
  const switcher = toolbar.getByRole('group', { name: 'Message versions' });
  await expect(switcher).toBeVisible();
  await expect(switcher.locator('.msg-branch-counter')).toHaveText('2 / 2');
  const geometry = await switcher.evaluate((group) => {
    const rail = group.closest('.msg-toolbar').getBoundingClientRect();
    const controls = [...group.querySelectorAll('button')].map((button) => {
      const rect = button.getBoundingClientRect();
      return { height: rect.height, top: rect.top - rail.top, bottom: rail.bottom - rect.bottom };
    });
    return { groupHeight: group.getBoundingClientRect().height, railHeight: rail.height, controls };
  });
  expect(geometry.groupHeight).toBeLessThanOrEqual(geometry.railHeight + 1);
  for (const button of geometry.controls) {
    expect(button.height).toBeCloseTo(44, 0);
    expect(button.top).toBeGreaterThanOrEqual(-1);
    expect(button.bottom).toBeGreaterThanOrEqual(-1);
  }
});
