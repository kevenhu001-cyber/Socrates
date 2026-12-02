import { test } from './_state-fixture.mjs';
import { expect } from '@playwright/test';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference', forcedColors: 'none' });
  await mockAuthedApp(page);
  await gotoAndSettle(page, '/');
  await page.waitForLoadState('domcontentloaded');
  await waitForAppShell(page);
});

test('desktop sidebar commits layout once and animates the main surface with transform', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  const result = await page.evaluate(() => {
    const sidebar = document.getElementById('sidebar');
    const main = document.querySelector('#appShell .main');
    if (!(sidebar instanceof HTMLElement) || !(main instanceof HTMLElement)) return null;

    sidebar.classList.remove('collapsed');
    main.getAnimations().forEach((animation) => animation.cancel());

    const beforeInset = Number.parseFloat(getComputedStyle(main).paddingLeft);
    window.__socratesTestState.actions.toggleSidebar?.();

    const afterInset = Number.parseFloat(getComputedStyle(main).paddingLeft);
    const sidebarTransition = getComputedStyle(sidebar).transitionDuration;
    const mainTransition = getComputedStyle(main).transitionDuration;
    const motionStyle = getComputedStyle(main);
    const spatialToken = motionStyle.getPropertyValue('--ui-duration-spatial').trim();
    const animations = main.getAnimations().map((animation) => ({
      duration: Number(animation.effect?.getTiming().duration || 0),
      easing: animation.effect?.getTiming().easing,
      keyframes:
        animation.effect instanceof KeyframeEffect
          ? animation.effect.getKeyframes().map((frame) => String(frame.transform || ''))
          : [],
    }));

    return { beforeInset, afterInset, sidebarTransition, mainTransition, spatialToken, animations };
  });

  expect(result).not.toBeNull();
  expect(result.beforeInset - result.afterInset).toBeGreaterThan(100);
  expect(result.sidebarTransition).toMatch(/^0s(?:, 0s)*$/);
  expect(result.mainTransition).toMatch(/^0s(?:, 0s)*$/);
  const spatial = result.animations.find((animation) =>
    animation.keyframes.join(' ').includes('translateX'),
  );
  expect(spatial).toBeTruthy();
  expect(result.spatialToken).toBe('200ms');
  expect(spatial.duration).toBe(200);
  expect(spatial.easing).toBe('cubic-bezier(0.22, 1, 0.36, 1)');
});

test('rapid sidebar reversal preserves the visible position and reduced motion snaps', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const result = await page.evaluate(() => {
    const sidebar = document.getElementById('sidebar');
    const main = document.querySelector('#appShell .main');
    sidebar.classList.remove('collapsed');
    window.__socratesTestState.actions.toggleSidebar();
    const motion = main.getAnimations()[0];
    motion.pause();
    motion.currentTime = 60;
    const visibleInset =
      parseFloat(getComputedStyle(main).paddingLeft) +
      new DOMMatrixReadOnly(getComputedStyle(main).transform).m41;
    window.__socratesTestState.actions.toggleSidebar();
    const next = main.getAnimations()[0];
    next.pause();
    next.currentTime = 0;
    const reversedInset =
      parseFloat(getComputedStyle(main).paddingLeft) +
      new DOMMatrixReadOnly(getComputedStyle(main).transform).m41;
    next.finish();
    return { visibleInset, reversedInset };
  });
  expect(Math.abs(result.visibleInset - result.reversedInset)).toBeLessThan(1);
  await page.screenshot({
    path: 'test-results/motion-sidebar-settled.png',
    animations: 'disabled',
  });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  const count = await page.evaluate(() => {
    window.__socratesTestState.actions.toggleSidebar();
    return document.querySelector('#appShell .main').getAnimations().length;
  });
  expect(count).toBe(0);
});

test('overlay motion uses only opacity and transform with a crisp ease-out', async ({ page }) => {
  const result = await page.evaluate(() => {
    const menu = document.createElement('div');
    menu.className = 'anchored-menu';
    menu.textContent = 'Motion fixture';
    document.getElementById('appShell').append(menu);
    const style = getComputedStyle(menu);
    const frames = menu.getAnimations().flatMap((animation) => animation.effect.getKeyframes());
    const result = {
      duration: style.animationDuration,
      easing: style.animationTimingFunction,
      hasFilter: frames.some((frame) => 'filter' in frame),
    };
    menu.remove();
    return result;
  });
  expect(result.duration).toBe('0.2s');
  expect(result.easing).toBe('cubic-bezier(0.22, 1, 0.36, 1)');
  expect(result.hasFilter).toBe(false);
});

test('button hover colors keep their transition through press and release', async ({ page }) => {
  const phases = await page.evaluate(() => {
    const button = document.createElement('button');
    button.className = 'btn';
    button.textContent = 'Press feedback';
    document.body.append(button);
    const read = () =>
      getComputedStyle(button)
        .transitionProperty.split(',')
        .map((value) => value.trim());
    const idle = read();
    button.classList.add('is-pressed');
    const pressed = read();
    button.classList.replace('is-pressed', 'is-press-release');
    const released = read();
    button.remove();
    return [idle, pressed, released];
  });
  for (const properties of phases) {
    expect(properties).toEqual(
      expect.arrayContaining(['opacity', 'background-color', 'color', 'border-color']),
    );
    expect(properties).not.toContain('all');
  }
});

test('focus outlines use a color and the account input retains its separate halo', async ({
  page,
}) => {
  const focus = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    const input = document.createElement('input');
    input.className = 'settings-account-name';
    document.body.append(input);
    input.focus();
    const result = {
      validColor: CSS.supports('color', style.getPropertyValue('--ui-focus-ring').trim()),
      validShadow: CSS.supports('box-shadow', style.getPropertyValue('--ui-focus-shadow').trim()),
      shadow: getComputedStyle(input).boxShadow,
    };
    input.remove();
    return result;
  });
  expect(focus.validColor).toBe(true);
  expect(focus.validShadow).toBe(true);
  expect(focus.shadow).not.toBe('none');
});

test('composer menu opens crisply without a competing entrance animation', async ({ page }) => {
  await page.locator('#composerToolsBtn').click();
  const menu = page.locator('#composerToolsMenu');
  await expect(menu).toBeVisible();
  const motion = await menu.evaluate((node) => {
    const style = getComputedStyle(node);
    const frames = node.getAnimations().flatMap((animation) => animation.effect.getKeyframes());
    return {
      name: style.animationName,
      duration: style.animationDuration,
      easing: style.animationTimingFunction,
      radius: style.borderTopLeftRadius,
      hasFilter: frames.some((frame) => 'filter' in frame),
    };
  });
  /* The reference tools card appears on the anchor without an entrance
     animation; the shadow carries the elevation instead. */
  expect(motion.name).toBe('none');
  expect(motion.duration).toBe('0s');
  expect(motion.easing).toBe('ease');
  /* 2026-11-27 menu round: the 300px tools card uses the 20px xl rung so it
     matches the model picker; the shared popover rung is 16px. */
  expect(motion.radius).toBe('20px');
  expect(motion.hasFilter).toBe(false);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(menu).toHaveCSS('animation-name', 'none');
});

/* RN-2: the thinking line and tool rows are react-native-web components. The
   live 3D dot glyph (JS) and tool-row breathing (JS) stop under reduced motion; unified-turn-ui.spec.mjs and turn-activity.spec.mjs own
   those checks. This test keeps the CSS-owned cues: agent steps stay still,
   recording is the one persistent ring. */
test('agent steps and recording share one primary persistent cue', async ({ page }) => {
  const normal = await page.evaluate(() => {
    const shell = document.getElementById('appShell');
    if (!shell) return null;
    const fixture = document.createElement('div');
    fixture.id = 'motion-convergence-fixture';
    fixture.className = 'composer-shell';
    fixture.innerHTML = `
      <div class="agent-step" data-state="running">
        <span class="agent-step-icon"></span>
        <span class="agent-step-label">Running command</span>
      </div>
      <button type="button" data-composer-control="mic" data-voice-phase="recording"></button>
    `;
    shell.appendChild(fixture);

    const animation = (selector, pseudo) => {
      const node = fixture.querySelector(selector);
      return node ? getComputedStyle(node, pseudo).animationName : null;
    };

    return {
      agentLabel: animation('.agent-step-label'),
      agentIcon: animation('.agent-step-icon'),
      voiceCore: animation('[data-composer-control="mic"]'),
      voiceHalo: animation('[data-composer-control="mic"]', '::before'),
    };
  });

  expect(normal).not.toBeNull();
  expect(normal.agentLabel).toBe('none');
  expect(normal.agentIcon).toBe('none');
  expect(normal.voiceCore).toBe('none');
  expect(normal.voiceHalo).toBe('ui-mic-halo');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  const reduced = await page.evaluate(() => {
    const fixture = document.getElementById('motion-convergence-fixture');
    if (!fixture) return null;
    const animation = (selector, pseudo) => {
      const node = fixture.querySelector(selector);
      return node ? getComputedStyle(node, pseudo).animationName : null;
    };
    return {
      agent: animation('.agent-step-label'),
      voiceHalo: animation('[data-composer-control="mic"]', '::before'),
    };
  });

  expect(reduced).not.toBeNull();
  expect(reduced.agent).toBe('none');
  expect(reduced.voiceHalo).toBe('none');
});


test('intelligent UI motion uses shared tokens and snaps for reduced motion', async ({ page }) => {
  const normal = await page.evaluate(() => {
    const fixture = document.createElement('div');
    fixture.innerHTML = `
      <span class="intui-accordion-icon">▾</span>
      <div class="intui-accordion-content"></div>
      <span class="intui-step-circle">1</span>
    `;
    document.body.append(fixture);
    const icon = fixture.querySelector('.intui-accordion-icon');
    const content = fixture.querySelector('.intui-accordion-content');
    const step = fixture.querySelector('.intui-step-circle');
    const result = {
      scroll: getComputedStyle(document.documentElement).scrollBehavior,
      animation: getComputedStyle(content).animationName,
      animationDuration: getComputedStyle(content).animationDuration,
      iconDuration: getComputedStyle(icon).transitionDuration,
      stepProperties: getComputedStyle(step).transitionProperty.split(',').map((x) => x.trim()),
    };
    fixture.remove();
    return result;
  });
  expect(normal.scroll).toBe('smooth');
  expect(normal.animation).toBe('intui-accordion-down');
  expect(normal.animationDuration).toBe('0.22s');
  expect(normal.iconDuration).toBe('0.15s');
  expect(normal.stepProperties).toEqual(
    expect.arrayContaining(['background-color', 'border-color', 'color', 'box-shadow']),
  );
  expect(normal.stepProperties).not.toContain('all');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  const reduced = await page.evaluate(() => {
    const fixture = document.createElement('div');
    fixture.innerHTML = `
      <span class="intui-accordion-icon">▾</span>
      <div class="intui-accordion-content"></div>
      <span class="intui-step-circle">1</span>
    `;
    document.body.append(fixture);
    const icon = fixture.querySelector('.intui-accordion-icon');
    const content = fixture.querySelector('.intui-accordion-content');
    const step = fixture.querySelector('.intui-step-circle');
    const result = {
      scroll: getComputedStyle(document.documentElement).scrollBehavior,
      animation: getComputedStyle(content).animationName,
      iconTransition: getComputedStyle(icon).transitionProperty,
      stepTransition: getComputedStyle(step).transitionProperty,
    };
    fixture.remove();
    return result;
  });
  expect(reduced).toEqual({
    scroll: 'auto',
    animation: 'none',
    iconTransition: 'none',
    stepTransition: 'none',
  });
});


test('shared icon, visualization and research affordances use semantic motion clocks', async ({ page }) => {
  const result = await page.evaluate(() => {
    const fixture = document.createElement('div');
    fixture.innerHTML = `
      <button class="icon-btn"><svg viewBox="0 0 16 16"></svg></button>
      <div class="viz"><span class="viz-status"></span></div>
      <span class="research-toggle-icon"></span>
    `;
    document.body.append(fixture);
    const icon = fixture.querySelector('.icon-btn');
    const glyph = fixture.querySelector('svg');
    const viz = fixture.querySelector('.viz');
    const status = fixture.querySelector('.viz-status');
    const research = fixture.querySelector('.research-toggle-icon');
    const read = (node) => {
      const style = getComputedStyle(node);
      return {
        properties: style.transitionProperty.split(',').map((value) => value.trim()),
        durations: style.transitionDuration.split(',').map((value) => value.trim()),
      };
    };
    const value = {
      icon: read(icon),
      glyph: read(glyph),
      viz: read(viz),
      status: read(status),
      research: read(research),
    };
    fixture.remove();
    return value;
  });

  expect(result.icon.properties).toEqual(
    expect.arrayContaining(['opacity', 'background-color', 'border-color', 'color', 'box-shadow']),
  );
  expect(result.icon.properties).not.toContain('all');
  expect(result.glyph.properties).toContain('transform');
  expect(result.glyph.durations).toContain('0.22s');
  expect(result.viz.properties).toEqual(expect.arrayContaining(['background-color', 'border-color']));
  expect(result.viz.durations).toContain('0.22s');
  expect(result.status.properties).toContain('opacity');
  expect(result.status.durations).toContain('0.15s');
  expect(result.research.properties).toContain('transform');
  expect(result.research.durations).toContain('0.15s');
});
