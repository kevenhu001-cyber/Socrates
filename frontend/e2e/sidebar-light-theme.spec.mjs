import { test, expect } from '@playwright/test';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

const SESSIONS = [
  '锂电池压力测量报告',
  '储能技术评测选题',
  '分析二通道直线问题',
  '解题干涉问题',
  '解答薄膜干涉题',
].map((title, i) => ({
  id: `s${i}`,
  title,
  topic: title,
  mode: 'chat',
  phase: 'chat',
  kind: 'chat',
  messageCount: 4,
  updatedAt: new Date(Date.now() - i * 3600e3).toISOString(),
  createdAt: new Date().toISOString(),
  pinned: false,
  archivedAt: null,
  tags: [],
}));

test('capture light mode sidebar screenshots', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    localStorage.setItem('socrates-theme', 'light');
    localStorage.setItem('socrates-sb', '1');
  });
  await mockAuthedApp(page, { lang: 'zh' });
  await page.route(/\/api\/(?:v2\/)?sessions(?:\?|$)/, (r) =>
    r.request().method() === 'GET'
      ? r.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ sessions: SESSIONS, nextCursor: null }),
        })
      : r.fallback(),
  );
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  // The boot preflight and the React session list settle after the shell is
  // visible. Read colours only after a real row has rendered.
  await expect(page.locator('#recentsList .recent-item-text').first()).toBeVisible();

  // Read computed styles of sidebar elements in desktop light mode
  const styles = await page.evaluate(() => {
    const navItem = document.querySelector('#sidebarNav .sidebar-nav-btn');
    const navText = navItem
      ? navItem.querySelector('[data-i18n-key]') || navItem.querySelector('span')
      : null;
    const navSvg = navItem ? navItem.querySelector('svg') : null;
    const recentItem = document.querySelector('.recent-item');
    const recentText = document.querySelector('.recent-item-text');
    const recentOverflow = document.querySelector('.recent-item-overflow');
    const searchInput = document.querySelector('#sidebarSearch');
    const searchWrap = document.querySelector('.sidebar-search');
    const searchSvg = searchWrap ? searchWrap.querySelector('svg') : null;
    const sidebar = document.getElementById('sidebar');

    const cs = (el) => (el ? getComputedStyle(el) : null);
    return {
      sidebarBg: cs(sidebar)?.backgroundColor,
      navColor: cs(navItem)?.color,
      navTextColor: cs(navText)?.color,
      navSvgColor: cs(navSvg)?.color,
      recentColor: cs(recentItem)?.color,
      recentTextColor: cs(recentText)?.color,
      recentOverflowColor: cs(recentOverflow)?.color,
      searchInputColor: cs(searchInput)?.color,
      searchSvgColor: cs(searchSvg)?.color,
    };
  });
  console.log('DESKTOP LIGHT STYLES:', JSON.stringify(styles, null, 2));

  // Assert desktop light styles. Light --ui-text-primary is ChatGPT's measured
  // body text rgb(13, 13, 13) (#0d0d0d, DESIGN.md §3), not pure black.
  expect(styles.navTextColor).toBe('rgb(13, 13, 13)');
  expect(styles.recentTextColor).toBe('rgb(13, 13, 13)');

  await page.screenshot({ path: 'test-results/sidebar-desktop-light.png' });

  // Mobile drawer
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#sidebarOpenBtn').click();
  await page.waitForTimeout(300);

  const mobileStyles = await page.evaluate(() => {
    const navItem = document.querySelector('#sidebarNav .sidebar-nav-btn');
    const navText = navItem
      ? navItem.querySelector('[data-i18n-key]') || navItem.querySelector('span')
      : null;
    const recentItem = document.querySelector('.recent-item');
    const recentText = document.querySelector('.recent-item-text');
    const cs = (el) => (el ? getComputedStyle(el) : null);
    return {
      navColor: cs(navItem)?.color,
      navTextColor: cs(navText)?.color,
      recentColor: cs(recentItem)?.color,
      recentTextColor: cs(recentText)?.color,
    };
  });
  console.log('MOBILE LIGHT STYLES:', JSON.stringify(mobileStyles, null, 2));

  // Assert mobile light styles
  // Desktop and phone share the same primary monochrome ink.
  expect(mobileStyles.navTextColor).toBe('rgb(13, 13, 13)');
  expect(mobileStyles.recentTextColor).toBe('rgb(13, 13, 13)');

  await page.screenshot({ path: 'test-results/sidebar-mobile-light.png' });
});
