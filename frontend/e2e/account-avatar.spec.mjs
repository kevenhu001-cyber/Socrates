import { test, expect } from '@playwright/test';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

async function expectAvatar(avatar, initials, size) {
  await expect(avatar).toBeVisible();
  await expect(avatar).toHaveAttribute('role', 'presentation');
  await expect(avatar).toHaveAttribute('data-variant', 'soft');
  await expect(avatar).toHaveText(initials);
  await expect(avatar).toHaveCSS('width', `${size}px`);
  await expect(avatar).toHaveCSS('height', `${size}px`);
  await expect(avatar.locator('img, button')).toHaveCount(0);
}

test('account avatars keep their two-letter identity after a confirmed rename', async ({
  page,
}) => {
  await mockAuthedApp(page, { user: { displayName: 'Ada Hayes' } });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  const trigger = page.locator('#sidebarUserRow .sidebar-account-trigger');
  const sidebar = trigger.locator('.ui-avatar');
  await expectAvatar(sidebar, 'AH', 28);
  await expect(sidebar).toHaveAttribute('aria-hidden', 'true');
  await expect(trigger).toHaveAccessibleName(/^Ada Hayes · /);
  await trigger.click();
  await page.getByRole('menuitem', { name: 'Profile', exact: true }).click();

  const profile = page.locator('#profilePage .profile-avatar');
  await expectAvatar(profile, 'AH', 48);
  await expect(profile).toHaveAttribute('data-tone', 'neutral');
  const name = page.locator('#profileName');
  await name.fill('Lin Wei');
  await name.press('Enter');
  await expect(profile).toHaveText('LW');

  await page.locator('#profileBackBtn').click();
  await expectAvatar(sidebar, 'LW', 28);
  await expect(trigger).toHaveAccessibleName(/^Lin Wei · /);
  await expect(trigger).toBeFocused();
});

test('phone drawer and account settings keep their localized avatar sizes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await mockAuthedApp(page, { lang: 'zh', user: { displayName: '测试用户' } });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);

  await page.locator('#sidebarOpenBtn').click();
  const trigger = page.locator('#sidebarUserRow .sidebar-account-trigger');
  await expectAvatar(trigger.locator('.ui-avatar'), '测试', 32);
  await trigger.click();
  await page.getByRole('menuitem', { name: '设置', exact: true }).click();

  const settings = page.locator('#settingsPage');
  const accountRow = settings.locator('.settings-index-identity');
  await expectAvatar(accountRow.locator('.settings-identity-avatar'), '测试', 32);
  await expect(accountRow).toHaveAccessibleName('账户');
  await accountRow.click();
  await expectAvatar(settings.locator('.settings-account-avatar'), '测试', 44);
});
