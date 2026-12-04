import { test, expect } from '@playwright/test';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference', forcedColors: 'none' });
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
});

test('interrupted menus reverse from their visible opacity instead of replaying endpoints', async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const node = document.createElement('div');
    node.className = 'anchored-menu';
    node.dataset.anchoredMenu = '';
    node.dataset.state = 'open';
    node.dataset.startingStyle = '';
    document.getElementById('appShell').append(node);
    getComputedStyle(node).opacity;
    delete node.dataset.startingStyle;
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    for (const animation of node.getAnimations()) {
      animation.pause();
      animation.currentTime = 50;
    }
    const before = Number(getComputedStyle(node).opacity);
    node.dataset.state = 'closing';
    node.dataset.endingStyle = '';
    const after = Number(getComputedStyle(node).opacity);
    const properties = getComputedStyle(node).transitionProperty;
    const frames = node.getAnimations().flatMap((animation) => animation.effect.getKeyframes());
    const animationName = getComputedStyle(node).animationName;
    node.remove();
    return {
      before,
      after,
      properties,
      animationName,
      hasFilter: frames.some((frame) => 'filter' in frame),
    };
  });
  expect(result.before).toBeGreaterThan(0.1);
  expect(result.before).toBeLessThan(0.98);
  expect(Math.abs(result.after - result.before)).toBeLessThan(0.04);
  expect(result.properties).toBe('opacity, transform');
  expect(result.animationName).toBe('none');
  expect(result.hasFilter).toBe(false);
});

test('rapid page navigation cancels the outgoing pane motion and keeps the final destination', async ({
  page,
}) => {
  const result = await page.evaluate(() => {
    window.__socratesLegacy.navigation.openNav('library');
    const library = document.getElementById('libraryPanel');
    const previous = library.getAnimations()[0];
    const outgoing = previous?.effect?.getKeyframes().map((frame) => frame.transform || null) ?? [];
    const outgoingDuration = Number(previous?.effect?.getTiming().duration || 0);
    window.__socratesLegacy.navigation.openNav('projects');
    const projects = document.getElementById('spacesPanel');
    const incoming = projects.getAnimations()[0];
    return {
      oldState: previous?.playState,
      oldAnimations: library.getAnimations().length,
      newAnimations: projects.getAnimations().length,
      outgoing,
      outgoingDuration,
      incoming: incoming?.effect?.getKeyframes().map((frame) => frame.transform || null) ?? [],
      incomingDuration: Number(incoming?.effect?.getTiming().duration || 0),
      active: document.documentElement.dataset.mainView,
      shellAnimations: document.getElementById('appShell').getAnimations().length,
    };
  });
  expect(result).toMatchObject({
    oldState: 'idle',
    oldAnimations: 0,
    newAnimations: 1,
    active: 'spacesPanel',
    shellAnimations: 0,
    outgoing: ['translateY(4px)', 'translateY(0px)'],
    outgoingDuration: 220,
    incoming: ['translateY(4px)', 'translateY(0px)'],
    incomingDuration: 220,
  });
  await expect(page.locator('#spacesPanel')).toBeVisible();
  await expect(page.locator('#libraryPanel')).toBeHidden();
  await expect(page).toHaveURL(/\/projects$/);
});

for (const media of [{ reducedMotion: 'reduce' }, { forcedColors: 'active' }]) {
  test(`pane transitions respect ${JSON.stringify(media)}`, async ({ page }) => {
    await page.emulateMedia(media);
    const count = await page.evaluate(() => {
      window.__socratesLegacy.navigation.openNav('library');
      return document.getElementById('libraryPanel').getAnimations().length;
    });
    expect(count).toBe(0);
    await expect(page.locator('#libraryPanel')).toBeVisible();
  });
}

test('menus open down or up from their trigger and use a shorter exit', async ({ page }) => {
  const motion = await page.evaluate(() => {
    const root = document.getElementById('appShell');
    const measure = (placement) => {
      const menu = document.createElement('div');
      menu.className = 'anchored-menu';
      menu.dataset.anchoredMenu = '';
      menu.dataset.placement = placement;
      menu.dataset.startingStyle = '';
      root.append(menu);
      const start = getComputedStyle(menu);
      const deltaY = new DOMMatrixReadOnly(start.transform).m42;
      const open = parseFloat(start.transitionDuration) * 1000;
      delete menu.dataset.startingStyle;
      menu.dataset.endingStyle = '';
      const exit = parseFloat(getComputedStyle(menu).transitionDuration) * 1000;
      menu.remove();
      return { deltaY, open, exit };
    };
    return { below: measure('below'), above: measure('above') };
  });

  expect(motion.below.deltaY).toBeLessThan(0);
  expect(motion.above.deltaY).toBeGreaterThan(0);
  expect(motion.below.open).toBeGreaterThan(motion.below.exit);
  expect(motion.above.open).toBe(motion.below.open);
});

test('toast feedback is spatial by default and static with reduced motion', async ({ page }) => {
  const read = () =>
    page.evaluate(() => {
      const toast = document.createElement('div');
      toast.className = 'msg-toast';
      document.body.append(toast);
      const start = getComputedStyle(toast);
      const transform = start.transform;
      const exitDuration = parseFloat(start.transitionDuration);
      toast.classList.add('visible');
      const next = getComputedStyle(toast);
      const entranceDuration = parseFloat(next.transitionDuration);
      toast.remove();
      return { transform, exitDuration, entranceDuration };
    });
  const motion = await read();
  expect(motion.transform).not.toBe('none');
  expect(motion.entranceDuration).toBeGreaterThan(motion.exitDuration);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect((await read()).transform).toBe('none');
});

test('the mounted welcome heading is revealed once and skips motion on request', async ({
  page,
}) => {
  const hero = page.locator('.home-hero > div').filter({
    has: page.getByRole('heading', { level: 1 }),
  });
  await expect(hero).toBeVisible();
  await expect(hero).toHaveCSS('animation-name', 'ui-surface-enter');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(hero).toHaveCSS('animation-name', 'none');
});
