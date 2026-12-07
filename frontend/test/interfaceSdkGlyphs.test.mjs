import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { Icon } from '../src/react/icons/Icon.tsx';
import { extensionIcon } from '../src/ui/icons/extensionIcons.ts';
import { EXTENSION_GLYPHS } from '../src/ui/icons/extensionGlyphs.generated.ts';
import { OPENAI_GLYPHS } from '../src/ui/icons/openaiGlyphs.generated.ts';
import {
  getInterfaceIconViewBox,
  interfaceIcon,
  isOpenAIGlyph,
} from '../src/ui/icons/interfaceIcons.ts';
import { toolIcon, categoryIcon } from '../src/ui/icons/toolIcons.ts';
import { getAttachmentIcon, getFileExtensionIcon } from '../src/react/attachments/fileIcons.tsx';

globalThis.React = React;
const svgOf = (html) => JSDOM.fragment(html).querySelector('svg');
const shapesOf = (svg) =>
  Array.from(svg.children, (child) => [
    child.localName,
    Object.fromEntries([...child.attributes].map(({ name, value }) => [name, value])),
  ]);

test('local subset matches the SVG shapes and viewBoxes exported by the pinned OpenAI SDK', () => {
  execFileSync(process.execPath, [
    fileURLToPath(new URL('../scripts/sync-apps-sdk-icons.mjs', import.meta.url)),
    '--check',
  ]);
});

test('the eager extension subset reuses exactly the same static geometry and paint contract', () => {
  for (const role of Object.keys(EXTENSION_GLYPHS)) {
    assert.equal(EXTENSION_GLYPHS[role], OPENAI_GLYPHS[role]);
    assert.equal(extensionIcon(role, 18), interfaceIcon(role, 18));
  }
});

test('every SDK glyph has identical geometry in the HTML and React renderers, without restroking', () => {
  for (const role of Object.keys(OPENAI_GLYPHS)) {
    const html = svgOf(interfaceIcon(role, 18));
    const react = svgOf(renderToStaticMarkup(React.createElement(Icon, { name: role, size: 18 })));
    for (const svg of [html, react]) {
      for (const [attr, value] of Object.entries({
        width: '18',
        height: '18',
        'aria-hidden': 'true',
        focusable: 'false',
        stroke: 'none',
        fill: 'currentColor',
        viewBox: getInterfaceIconViewBox(role),
        'data-icon-source': 'openai-apps-sdk',
      }))
        assert.equal(svg.getAttribute(attr), value, role + ': ' + attr);
      assert.equal(svg.querySelector('[stroke],image,use,script'), null, role);
    }
    assert.deepEqual(shapesOf(html), shapesOf(react), role);
  }
  assert.equal(getInterfaceIconViewBox('folder'), '0 0 20 20');
  assert.equal(getInterfaceIconViewBox('bookmark'), '0 0 18 18');
  /* The registry is SDK-only now: the retired hand-drawn marks are gone
     (list became the SDK bullet list), and the single brand exception lives in
     the React registry instead of the glyph table. */
  assert.equal(isOpenAIGlyph('list'), true);
  for (const role of ['composerImageArtwork', 'wechat']) {
    assert.equal(isOpenAIGlyph(role), false, role);
  }
});

test('tool activity keeps the intended icon for each verb, mixed runs and unknown tools', () => {
  for (const [tool, role] of [
    ['Bash', 'terminal'],
    ['Read', 'read'],
    ['Code', 'code'],
    ['oc_custom', 'link'],
    ['unrecognized', 'activityTools'],
  ])
    assert.equal(toolIcon(tool), interfaceIcon(role), tool);
  for (const [category, role] of [
    ['plan', 'tasks'],
    ['spec', 'notebookCheck'],
    ['connector', 'link'],
    ['mixed', 'activityTools'],
  ])
    assert.equal(categoryIcon(category), interfaceIcon(role), category);
});

test('office badges retain their format colors and letters; the document underneath is the SDK path', () => {
  const shell = svgOf(interfaceIcon('document')).querySelector('path').getAttribute('d');
  for (const [docKind, letter, color] of [
    ['docx', 'W', '#2563eb'],
    ['xlsx', 'X', '#16a34a'],
    ['pptx', 'P', '#ea580c'],
    ['pdf', 'P', '#dc2626'],
  ]) {
    const svg = svgOf(getAttachmentIcon({ kind: 'file', docKind }));
    assert.equal(svg.getAttribute('fill'), color);
    assert.equal(svg.getAttribute('stroke'), 'none');
    assert.equal(svg.querySelector('text').textContent, letter);
    assert.equal(svg.querySelector('path').getAttribute('d'), shell);
  }
});

test('attachments and file cards share the official file-type shapes', () => {
  const pathData = (markup) =>
    [...svgOf(markup).querySelectorAll('path')].map((path) => path.getAttribute('d'));
  for (const [name, mime, role] of [
    ['signal.wav', 'audio/wav', 'fileAudio'],
    ['lecture.mp4', 'video/mp4', 'fileVideo'],
    ['image.HEIC', 'image/heic', 'fileImage'],
    ['program.ts', 'text/plain', 'fileCode'],
    ['archive.zip', 'application/zip', 'fileZip'],
  ]) {
    const expected = pathData(interfaceIcon(role));
    assert.ok(expected.length > 0);
    assert.deepEqual(pathData(getAttachmentIcon({ kind: 'file', mime, name })), expected, name);
    assert.deepEqual(pathData(getFileExtensionIcon(name.split('.').at(-1))), expected, name);
  }
});
