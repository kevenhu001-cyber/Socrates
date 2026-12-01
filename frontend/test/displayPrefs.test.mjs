import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const dom = new JSDOM(
  '<!doctype html><html><head><meta name="theme-color" content=""></head><body></body></html>',
  { url: 'http://localhost/' },
);
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.localStorage = dom.window.localStorage;
globalThis.Event = dom.window.Event;
globalThis.CustomEvent = dom.window.CustomEvent;
globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);

let systemDark = true;
dom.window.matchMedia = (query) => ({
  media: query,
  matches: query.includes('prefers-color-scheme: dark') ? systemDark : false,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
});

const {
  DISPLAY_PREFS_TOGGLE_EVENT,
  displayPrefs,
  getThemePreference,
  getThemeStyle,
  initTheme,
  loadDisplayPrefs,
  resolveThemeMode,
  setBackgroundDark,
  setBackgroundLight,
  setDisplayFont,
  setDisplayWidth,
  setGrid,
  setShowMath,
  setThemePreference,
  setThemeStyle,
  toggleDisplayPrefs,
  toggleGrid,
  toggleTheme,
} = await import('../src/displayPrefs.ts');

const { parseHexColor, applyCustomBg, removeCustomBg } = await import('../src/util/colors.ts');

const html = dom.window.document.documentElement;
const meta = dom.window.document.querySelector('meta[name="theme-color"]');

function resetRoot() {
  html.removeAttribute('data-mode');
  html.removeAttribute('data-theme');
  html.removeAttribute('data-theme-preference');
  html.removeAttribute('style');
  delete html.dataset.showGrid;
  delete html.dataset.mathPresentation;
  dom.window.document.body.removeAttribute('data-theme');
  dom.window.localStorage.clear();
}

test('resolveThemeMode follows the system preference and explicit choices', () => {
  systemDark = true;
  assert.equal(resolveThemeMode('system'), 'dark');
  systemDark = false;
  assert.equal(resolveThemeMode('system'), 'light');
  assert.equal(resolveThemeMode('light'), 'light');
  assert.equal(resolveThemeMode('dark'), 'dark');
  assert.equal(resolveThemeMode(null), 'dark');
});

test('theme preference and style read localStorage, then the document attribute wins', () => {
  resetRoot();
  assert.equal(getThemePreference(), 'dark');
  dom.window.localStorage.setItem('socrates-theme', 'light');
  assert.equal(getThemePreference(), 'light');
  html.setAttribute('data-theme-preference', 'system');
  assert.equal(getThemePreference(), 'system');

  assert.equal(getThemeStyle(), 'socrates');
  dom.window.localStorage.setItem('socrates-theme-style', 'philosophy');
  assert.equal(getThemeStyle(), 'philosophy');
  html.setAttribute('data-theme', 'socrates');
  assert.equal(getThemeStyle(), 'socrates');
});

test('setThemePreference and initTheme project preference, mode and chrome colour', () => {
  resetRoot();
  setThemePreference('light');
  assert.equal(dom.window.localStorage.getItem('socrates-theme'), 'light');
  assert.equal(html.getAttribute('data-theme-preference'), 'light');
  assert.equal(html.getAttribute('data-mode'), 'light');
  assert.equal(dom.window.document.body.getAttribute('data-theme'), 'light');
  assert.equal(meta.getAttribute('content'), '#f7f4ee');

  setThemePreference('not-a-mode');
  assert.equal(html.getAttribute('data-mode'), 'light', 'an invalid preference is ignored');

  html.setAttribute('data-theme-preference', 'not-a-preference');
  initTheme();
  assert.equal(
    html.getAttribute('data-theme-preference'),
    'light',
    'an invalid attribute falls back to the stored preference',
  );
  assert.equal(html.getAttribute('data-mode'), 'light');
});

test('setThemeStyle persists a valid palette and ignores an unknown one', () => {
  resetRoot();
  setThemeStyle('philosophy');
  assert.equal(dom.window.localStorage.getItem('socrates-theme-style'), 'philosophy');
  assert.equal(html.getAttribute('data-theme'), 'philosophy');

  setThemeStyle('unknown');
  assert.equal(html.getAttribute('data-theme'), 'philosophy');
});

test('font and width setters write the CSS scale and persist', () => {
  resetRoot();
  setDisplayFont(1.25);
  assert.equal(displayPrefs.font, 1.25);
  assert.equal(html.style.getPropertyValue('--app-font-scale'), '1.25');
  setDisplayWidth(1.3);
  assert.equal(displayPrefs.width, 1.3);
  assert.equal(html.style.getPropertyValue('--app-width-scale'), '1.3');
  const saved = JSON.parse(dom.window.localStorage.getItem('socrates-display'));
  assert.equal(saved.font, 1.25);
  assert.equal(saved.width, 1.3);
});

test('grid and math toggles project onto the document and persist', () => {
  resetRoot();
  setGrid(true);
  assert.equal(html.dataset.showGrid, 'true');
  setShowMath(false);
  assert.equal(html.dataset.mathPresentation, 'source');
  toggleGrid();
  assert.equal(displayPrefs.showGrid, false);
  assert.equal(html.dataset.showGrid, 'false');
  const saved = JSON.parse(dom.window.localStorage.getItem('socrates-display'));
  assert.equal(saved.showGrid, false);
  assert.equal(saved.showMath, false);
});

test('background setters derive neutral surface vars and reset removes them', () => {
  resetRoot();
  setBackgroundDark('#808080');
  assert.equal(displayPrefs.darkBg, '#808080');
  assert.match(html.style.getPropertyValue('--ui-bg-page'), /^hsl\(/);
  assert.match(html.style.getPropertyValue('--ui-bg-surface'), /^hsl\(/);
  assert.equal(JSON.parse(dom.window.localStorage.getItem('socrates-display')).darkBg, '#808080');

  setBackgroundLight('#f0f0f0');
  assert.equal(displayPrefs.lightBg, '#f0f0f0');
  removeCustomBg();
  assert.equal(html.style.getPropertyValue('--ui-bg-page'), '');
});

test('loadDisplayPrefs restores values, strips a tinted background once, and clears retired accent keys', () => {
  resetRoot();
  dom.window.localStorage.setItem(
    'socrates-display',
    JSON.stringify({
      font: 1.375,
      width: 1.7,
      darkBg: '#ff0000',
      lightBg: '',
      showGrid: true,
      showMath: false,
    }),
  );
  dom.window.localStorage.setItem('socrates-accent-hex', '#123456');
  dom.window.localStorage.setItem('socrates-accent-hue', '12');

  loadDisplayPrefs();

  assert.equal(displayPrefs.font, 1.375);
  assert.equal(displayPrefs.width, 1.7);
  assert.equal(displayPrefs.showGrid, true);
  assert.equal(displayPrefs.showMath, false);
  assert.equal(displayPrefs.darkBg, '', 'a saturated custom background is migrated away');
  assert.equal(dom.window.localStorage.getItem('socrates-bg-migrated-v1'), '1');
  assert.equal(dom.window.localStorage.getItem('socrates-accent-hex'), null);
  assert.equal(dom.window.localStorage.getItem('socrates-accent-hue'), null);
});

test('parseHexColor expands shorthand and reports HSL; custom bg helpers touch the root vars', () => {
  assert.deepEqual(parseHexColor('#fff'), { h: 0, s: 0, l: 100 });
  const red = parseHexColor('#ff0000');
  assert.equal(Math.round(red.h), 0);
  assert.equal(Math.round(red.s), 100);
  assert.equal(Math.round(red.l), 50);

  resetRoot();
  applyCustomBg('#202020', 'dark');
  assert.match(html.style.getPropertyValue('--ui-bg-page'), /^hsl\(0 0% /);
  removeCustomBg();
  assert.equal(html.style.getPropertyValue('--ui-bg-chip'), '');
});

test('toggleDisplayPrefs emits its event and toggleTheme flips the effective mode', () => {
  resetRoot();
  let events = 0;
  const listener = () => {
    events += 1;
  };
  dom.window.document.addEventListener(DISPLAY_PREFS_TOGGLE_EVENT, listener);
  try {
    toggleDisplayPrefs();
    assert.equal(events, 1);
  } finally {
    dom.window.document.removeEventListener(DISPLAY_PREFS_TOGGLE_EVENT, listener);
  }

  html.setAttribute('data-mode', 'dark');
  dom.window.localStorage.setItem('socrates-theme', 'dark');
  toggleTheme();
  assert.equal(html.getAttribute('data-mode'), 'light');
  assert.equal(dom.window.localStorage.getItem('socrates-theme'), 'light');
});
