import { test, expect } from './_state-fixture.mjs';
import { prepareChatWorkbench } from './_chat-workbench.mjs';

// Playwright's role locator does not model inherited inert in its synthetic
// ARIA walk. Verify Chromium's own accessibility tree, not that approximation.
async function mainLandmarks(client) {
  const { nodes } = await client.send('Accessibility.getFullAXTree');
  return nodes.filter((node) => !node.ignored && node.role?.value === 'main').length;
}

for (const [width, height] of [
  [320, 500],
  [390, 640],
]) {
  test(`phone account menu follows the row and returns to visible navigation at ${width}px`, async ({
    page,
  }, info) => {
    await prepareChatWorkbench(page, { viewport: { width, height } });
    const client = await page.context().newCDPSession(page);
    await client.send('Accessibility.enable');
    const opener = page.locator('#sidebarOpenBtn');
    const drawer = page.locator('#sidebar');
    const account = drawer.locator('.sidebar-account-trigger');
    const menu = page.getByRole('menu', { name: 'Account', exact: true });

    await opener.click();
    await expect(drawer.locator('#sidebarCloseBtn')).toBeFocused();
    await expect.poll(() => mainLandmarks(client)).toBe(0);
    // A Tab trap alone doesn't stop programmatic focus or virtual-cursor
    // navigation into the transcript masked by the drawer. Call native focus:
    // Playwright's contenteditable helper explicitly blurs the current button first.
    await page.locator('#composerRoot .rich-composer-editor').evaluate((editor) => editor.focus());
    await expect(drawer.locator('#sidebarCloseBtn')).toBeFocused();

    await account.click();
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    await menu.evaluate((el) => Promise.allSettled(el.getAnimations().map((a) => a.finished)));
    const [popup, row] = await Promise.all([menu.boundingBox(), account.boundingBox()]);
    expect(Math.abs(popup.x - row.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(popup.x + popup.width - row.x - row.width)).toBeLessThanOrEqual(1);
    expect(popup.y + popup.height).toBeLessThan(row.y);
    await info.attach('drawer-account', {
      body: await page.screenshot(),
      contentType: 'image/png',
    });

    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(account).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    await menu.getByRole('menuitem', { name: 'Settings', exact: true }).click();
    await expect(drawer).toHaveAttribute('inert');
    await expect.poll(() => mainLandmarks(client)).toBe(1);
    await page.locator('#settingsCloseBtn').click();
    await expect(opener).toBeFocused();
    await expect(drawer).toHaveAttribute('inert');
    await client.detach();
  });
}

test('desktop resize and explicit dismissal release only the phone drawer isolation', async ({
  page,
}) => {
  await prepareChatWorkbench(page, { viewport: { width: 390, height: 640 } });
  const opener = page.locator('#sidebarOpenBtn');
  const main = page.locator('#appShell > main');
  const editor = main.locator('#composerRoot .rich-composer-editor');
  await opener.click();
  await expect(main).toHaveAttribute('inert');
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
  await expect(main).not.toHaveAttribute('inert');

  await opener.click();
  await expect(main).toHaveAttribute('inert');
  await page.setViewportSize({ width: 1024, height: 640 });
  await expect(main).not.toHaveAttribute('inert');
  await editor.focus();
  await expect(editor).toBeFocused();
});
