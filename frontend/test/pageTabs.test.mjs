import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import postcss from 'postcss';
import { PageTabs, PageViewToggle } from '../src/react/ui/page/PageTabs.tsx';
import { interfaceIcon } from '../src/ui/icons/interfaceIcons.ts';

globalThis.React = React;

test('page tabs preserve the selected state and complete localized labels', () => {
  const html = renderToStaticMarkup(
    React.createElement(PageTabs, {
      items: [
        { value: 'all', label: '全部' },
        { value: 'shared', label: '由其他成员与我共享的项目' },
      ],
      value: 'shared',
      onChange() {},
      ariaLabel: '项目筛选',
    }),
  );
  const document = new JSDOM(html).window.document;
  const tabs = document.querySelector('.ui-page-tabs');
  assert.equal(tabs.getAttribute('aria-label'), '项目筛选');
  assert.equal(tabs.querySelector('[data-state="on"]').textContent, '由其他成员与我共享的项目');
  assert.equal(tabs.querySelectorAll('[data-slot="toggle-group-item"]').length, 2);
});

test('grid and list toggles use named controls with shared decorative SVG glyphs', () => {
  const html = renderToStaticMarkup(
    React.createElement(PageViewToggle, {
      value: 'grid',
      onChange() {},
      ariaLabel: '显示方式',
      gridLabel: '网格',
      listLabel: '列表',
    }),
  );
  const document = new JSDOM(html).window.document;
  const controls = [...document.querySelectorAll('button[data-slot="toggle-group-item"]')];
  assert.deepEqual(
    controls.map((control) => control.getAttribute('aria-label')),
    ['网格', '列表'],
  );
  assert.equal(controls[0].dataset.state, 'on');
  for (const [index, control] of controls.entries()) {
    const svg = control.querySelector('svg');
    const expected = JSDOM.fragment(interfaceIcon(index === 0 ? 'grid' : 'list')).querySelector(
      'svg',
    );
    assert.equal(svg.getAttribute('stroke'), expected.getAttribute('stroke'));
    assert.deepEqual(
      [...svg.querySelectorAll('path')].map((path) => path.getAttribute('d')),
      [...expected.querySelectorAll('path')].map((path) => path.getAttribute('d')),
    );
    assert.equal(svg.getAttribute('width'), '18');
    assert.equal(svg.getAttribute('aria-hidden'), 'true');
    assert.equal(svg.getAttribute('focusable'), 'false');
  }
  assert.equal(controls[0].querySelector('svg').dataset.iconSource, 'openai-apps-sdk');
});

test('page-tab selection and desktop overrides cannot suppress the shared keyboard ring', async () => {
  const css = await readFile(
    new URL('../src/styles/features/page-kit.css', import.meta.url),
    'utf8',
  );
  const desktop = await readFile(
    new URL('../src/styles/polish/app-pages.css', import.meta.url),
    'utf8',
  );
  const collect = (source) => {
    const rules = [];
    postcss.parse(source).walkRules((rule) => {
      if (
        rule.selector.includes("[data-slot='toggle-group-item']") &&
        /\.(ui-page-tabs|ui-page-view-toggle|library-category-tabs)/.test(rule.selector)
      ) {
        rules.push(rule);
      }
    });
    assert.ok(rules.length > 0);
    for (const rule of rules) {
      for (const selector of rule.selectors.filter((item) =>
        item.includes("[data-slot='toggle-group-item']"),
      )) {
        assert.match(selector, /\.(ui-page-tabs|ui-page-view-toggle|library-category-tabs)/);
      }
    }
    return rules;
  };
  const shadowOf = (rule) =>
    rule.nodes.find((node) => node.type === 'decl' && node.prop === 'box-shadow')?.value;
  const rules = collect(css);
  const selected = rules.findIndex(
    (rule) =>
      rule.selector.includes("[data-state='on']") &&
      shadowOf(rule) === 'var(--ui-elevation-raised)',
  );
  assert.ok(selected >= 0, 'selected tabs keep their raised surface');
  // Multiline :is() lists and compact ones express the same selector.
  const normalize = (selector) => selector.replace(/\s+/g, ' ').replace(/\s*([(),])\s*/g, '$1');
  // The more specific selected+focus selector must follow the selected shadow.
  for (const selector of rules[selected].selectors) {
    assert.ok(
      rules
        .slice(selected + 1)
        .some(
          (rule) =>
            rule.selectors.some(
              (focus) => normalize(focus) === normalize(`${selector}:focus-visible`),
            ) && shadowOf(rule) === 'var(--ui-focus-shadow)',
        ),
      `Missing keyboard ring for ${selector}`,
    );
  }
  for (const rule of collect(desktop)) {
    assert.ok(
      !shadowOf(rule) || shadowOf(rule) === 'var(--ui-focus-shadow)',
      'desktop tabs may not override the shared focus shadow',
    );
  }
});
