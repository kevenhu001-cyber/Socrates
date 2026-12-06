import assert from 'node:assert/strict';
import test from 'node:test';
import { mobileMenuPlacement } from '../src/react/composer/composerTools.position.ts';
import { menuViewportGeometry } from '../src/react/lib/menuViewport.ts';

test('phone composer menu preserves the reference four pixel gap above the composer', () => {
  const placement = mobileMenuPlacement(0, 844, 730, 816);
  assert.deepEqual(placement, { edge: 726, maxHeight: 844 * 0.53, side: 'sheet' });
});

test('phone composer menu uses room below an anchor near the visible top', () => {
  assert.deepEqual(mobileMenuPlacement(120, 440, 145, 231), {
    edge: 235,
    maxHeight: 320 * 0.53,
    side: 'mobile-below',
  });
});

test('an anchor occupying the keyboard-constrained viewport never collapses the menu', () => {
  assert.deepEqual(mobileMenuPlacement(120, 340, 132, 328), {
    edge: 132,
    maxHeight: 220 * 0.53,
    side: 'mobile-overlay',
  });
});

test('offscreen anchors cannot put the menu outside the visible viewport', () => {
  const above = mobileMenuPlacement(80, 400, 450, 536);
  assert.equal(above.edge, 388);
  assert.equal(above.maxHeight, 320 * 0.53);
  const below = mobileMenuPlacement(80, 400, -20, 50);
  assert.equal(below.edge, 92);
  assert.equal(below.maxHeight, 320 * 0.53);
});

test('visual viewport collision geometry does not change the layout breakpoint', () => {
  assert.deepEqual(
    menuViewportGeometry(1280, 900, false, {
      width: 640,
      height: 450,
      offsetLeft: 180,
      offsetTop: 90,
    }),
    { left: 180, top: 90, width: 640, height: 450, layoutHeight: 900, mobile: false },
  );
});

test('IME transition samples cannot replace a stable menu geometry', () => {
  for (const height of [0, 1, 95, NaN, Infinity]) {
    assert.equal(
      menuViewportGeometry(390, 844, true, {
        width: 390,
        height,
        offsetLeft: 0,
        offsetTop: 0,
      }),
      null,
    );
  }
});

test('menu viewport falls back to layout dimensions and sanitizes pan offsets', () => {
  assert.deepEqual(menuViewportGeometry(390, 844, true), {
    left: 0,
    top: 0,
    width: 390,
    height: 844,
    layoutHeight: 844,
    mobile: true,
  });
  assert.deepEqual(
    menuViewportGeometry(390, 844, true, {
      width: 390,
      height: 400,
      offsetLeft: -20,
      offsetTop: Infinity,
    }),
    { left: 0, top: 0, width: 390, height: 400, layoutHeight: 844, mobile: true },
  );
});
