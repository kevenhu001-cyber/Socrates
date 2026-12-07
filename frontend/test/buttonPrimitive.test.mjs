import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
// Shared package TSX is loaded outside the frontend tsconfig by the Node test runner.
globalThis.React = React;
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { Button } from '../src/react/ui/Button.tsx';
import { PageIconButton, PageIconLink } from '../src/react/ui/page/PageIconAction.tsx';
import { Input } from '../src/react/ui/v3/input.tsx';
import { Textarea } from '../src/react/ui/v3/textarea.tsx';
import { UiButton, UiPressableCard } from '../../packages/ui/src/primitives/index.ts';

function renderButton(component, props, children) {
  const html = renderToStaticMarkup(React.createElement(component, props, children));
  return new JSDOM(html).window.document.querySelector('button');
}

test('button preserves form intent, surface classes and explicit busy state', () => {
  const ordinary = renderButton(
    Button,
    { className: 'settings-close', 'aria-busy': true },
    'Close',
  );
  assert.equal(ordinary.type, 'button');
  assert.equal(ordinary.className, 'settings-close');
  assert.equal(ordinary.getAttribute('aria-busy'), 'true');
  assert.equal(ordinary.disabled, false);

  const submit = renderButton(Button, { type: 'submit', disabled: true }, 'Add');
  assert.equal(submit.type, 'submit');
  assert.equal(submit.disabled, true);
});

test('button supports existing icon markup while preserving its accessible name', () => {
  const button = renderButton(Button, {
    'aria-label': 'Search chats',
    dangerouslySetInnerHTML: { __html: '<svg aria-hidden="true"></svg>' },
  });
  assert.equal(button.getAttribute('aria-label'), 'Search chats');
  assert.equal(button.querySelector('svg')?.getAttribute('aria-hidden'), 'true');
});

test('loading buttons are disabled and retain an accessible name', () => {
  const button = renderButton(Button, { loading: true, 'aria-busy': false }, 'Save');
  assert.equal(button.disabled, true);
  assert.equal(button.getAttribute('aria-busy'), 'true');
  assert.equal(button.textContent, 'Save');
});

test('semantic button sizes map to the SDK 32/36/40/44px ladder', () => {
  for (const [size, sdkSize] of [
    ['sm', 'md'],
    ['desktop', 'lg'],
    ['md', 'xl'],
    ['touch', '2xl'],
  ]) {
    const button = renderButton(Button, { variant: 'default', size }, 'Continue');
    assert.equal(button.getAttribute('data-size'), sdkSize);
    assert.equal(button.hasAttribute('data-pill'), true);
  }
});

test('SDK loading keeps the control disabled and the busy indicator active', () => {
  const button = renderButton(Button, { variant: 'default', loading: true }, 'Save');
  assert.equal(button.disabled, true);
  assert.equal(button.getAttribute('aria-busy'), 'true');
  assert.equal(button.getAttribute('data-loading'), '');
});

test('form error is exposed on the actual focusable field in both variants', () => {
  for (const [Control, tag] of [
    [Input, 'input'],
    [Textarea, 'textarea'],
  ]) {
    for (const variant of ['plain', 'outline']) {
      const html = renderToStaticMarkup(React.createElement(Control, { variant, invalid: true }));
      const field = new JSDOM(html).window.document.querySelector(tag);
      assert.equal(field.getAttribute('aria-invalid'), 'true');
    }
  }
});

test('shared cards and buttons cannot be activated when accessibility state disables them', () => {
  for (const Control of [UiButton, UiPressableCard]) {
    const button = renderButton(Control, {
      ...(Control === UiButton ? { label: 'Unavailable' } : {}),
      accessibilityState: { disabled: true },
    });
    assert.equal(button.disabled, true);
    assert.equal(button.getAttribute('aria-disabled'), 'true');
  }
});

test('page actions use an official uniform ghost and downloads stay native links', () => {
  const label = 'Download original';
  const button = renderButton(PageIconButton, {
    'aria-label': label,
    selected: true,
    disabled: true,
  });
  assert.equal(button.dataset.variant, 'ghost');
  assert.ok(button.hasAttribute('data-uniform') && button.hasAttribute('data-pill'));
  assert.ok(button.hasAttribute('data-selected') && button.disabled);
  const href = 'https://example.test/original.pdf';
  const markup = renderToStaticMarkup(
    React.createElement(PageIconLink, { href, download: 'lesson.pdf', 'aria-label': label }),
  );
  const anchor = new JSDOM(markup).window.document.querySelector('a');
  assert.equal(anchor.getAttribute('href'), href);
  assert.equal(anchor.getAttribute('download'), 'lesson.pdf');
  assert.equal(anchor.getAttribute('aria-label'), label);
  assert.ok(anchor.hasAttribute('data-pill'));
  assert.equal(anchor.hasAttribute('target'), false);
});
