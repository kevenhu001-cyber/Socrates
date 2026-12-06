import assert from 'node:assert/strict';
import test from 'node:test';

import {
  beginScrollOwner,
  endScrollOwner,
  writeScrollTop,
} from '../src/chat/turn/scrollCoordinator.ts';
import { recordScrollIntent } from '../src/chat/turn/scrollCoordinator.ts';
import {
  captureScrollAnchor,
  correctScrollAnchor,
  updateScrollFadeMask,
} from '../src/react/message-list/messageScroll.ts';

test('higher-priority scroll owners block lower-priority writes', () => {
  const list = { scrollTop: 10 };
  const turnToken = beginScrollOwner(list, 'turn');

  assert.notEqual(turnToken, null);
  assert.equal(writeScrollTop(list, 80, 'content'), false);
  assert.equal(list.scrollTop, 10);
  assert.equal(writeScrollTop(list, 80, 'turn'), true);
  assert.equal(list.scrollTop, 80);

  endScrollOwner(list, turnToken);
  assert.equal(writeScrollTop(list, 120, 'content'), true);
  assert.equal(list.scrollTop, 120);
});

test('a newer owner supersedes a previous claim without stale release', () => {
  const list = { scrollTop: 0 };
  const first = beginScrollOwner(list, 'content');
  const user = beginScrollOwner(list, 'user');

  assert.notEqual(first, null);
  assert.notEqual(user, null);
  endScrollOwner(list, first);
  assert.equal(writeScrollTop(list, 40, 'content'), false);
  assert.equal(writeScrollTop(list, 40, 'user'), true);

  endScrollOwner(list, user);
  assert.equal(writeScrollTop(list, 60, 'content'), true);
  assert.equal(list.scrollTop, 60);
});

function fadeList(scrollTop, scrollHeight, clientHeight) {
  const properties = new Map();
  return {
    scrollTop,
    scrollHeight,
    clientHeight,
    dataset: {},
    style: {
      getPropertyValue: (name) => properties.get(name) || '',
      setProperty: (name, value) => properties.set(name, value),
    },
  };
}

test('the transcript mask is enabled only while an edge is fading', () => {
  const resting = fadeList(0, 100, 100);
  updateScrollFadeMask(resting);
  assert.equal(resting.dataset.scrollFade, 'false');
  assert.equal(resting.style.getPropertyValue('--ui-scroll-fade-top'), '0px');
  assert.equal(resting.style.getPropertyValue('--ui-scroll-fade-bottom'), '0px');

  const middle = fadeList(400, 1000, 200);
  updateScrollFadeMask(middle);
  assert.equal(middle.dataset.scrollFade, 'true');
  assert.equal(middle.style.getPropertyValue('--ui-scroll-fade-top'), '36px');
  assert.equal(middle.style.getPropertyValue('--ui-scroll-fade-bottom'), '48px');

  const atTop = fadeList(0, 1000, 200);
  updateScrollFadeMask(atTop);
  assert.equal(atTop.dataset.scrollFade, 'true');
  assert.equal(atTop.style.getPropertyValue('--ui-scroll-fade-top'), '0px');
  assert.equal(atTop.style.getPropertyValue('--ui-scroll-fade-bottom'), '48px');
});

test('a pending history anchor cannot re-pin after new input or a host replacement', () => {
  const host = { scrollTop: 50, scrollHeight: 150, clientHeight: 100 };
  const captured = captureScrollAnchor(host);
  const replacement = { ...host, scrollHeight: 300 };
  correctScrollAnchor(captured, replacement);
  assert.equal(replacement.scrollTop, 50);

  recordScrollIntent();
  host.scrollHeight = 300;
  host.scrollTop = 20;
  correctScrollAnchor(captured, host);
  assert.equal(host.scrollTop, 20);
});

test('edge fading ramps smoothly as the transcript leaves the viewport', () => {
  const nearTop = fadeList(10, 1000, 200);
  updateScrollFadeMask(nearTop);
  assert.equal(nearTop.style.getPropertyValue('--ui-scroll-fade-top'), '13px');
  assert.equal(nearTop.style.getPropertyValue('--ui-scroll-fade-bottom'), '48px');
  const nearBottom = fadeList(790, 1000, 200);
  updateScrollFadeMask(nearBottom);
  assert.equal(nearBottom.style.getPropertyValue('--ui-scroll-fade-top'), '36px');
  assert.equal(nearBottom.style.getPropertyValue('--ui-scroll-fade-bottom'), '48px');
  const bottom = fadeList(800, 1000, 200);
  updateScrollFadeMask(bottom);
  assert.equal(bottom.style.getPropertyValue('--ui-scroll-fade-bottom'), '24px');
  assert.equal(bottom.dataset.scrollFade, 'true');
  const shortList = fadeList(0, 180, 200);
  updateScrollFadeMask(shortList);
  assert.equal(shortList.style.getPropertyValue('--ui-scroll-fade-bottom'), '0px');
  assert.equal(shortList.dataset.scrollFade, 'false');
});

test('edge fading is bounded in a keyboard-constrained viewport', () => {
  const compact = fadeList(60, 500, 80);
  updateScrollFadeMask(compact);
  assert.equal(compact.style.getPropertyValue('--ui-scroll-fade-top'), '20px');
  assert.equal(compact.style.getPropertyValue('--ui-scroll-fade-bottom'), '20px');
});

test('explicit disclosure supersedes background follow but yields to a user jump', () => {
  const list = { scrollTop: 0 };
  const disclosure = beginScrollOwner(list, 'disclosure');
  assert.ok(disclosure);
  assert.equal(writeScrollTop(list, 90, 'content'), false);
  assert.equal(writeScrollTop(list, 40, 'anchor'), false);
  assert.equal(writeScrollTop(list, 10, 'disclosure'), true);
  const user = beginScrollOwner(list, 'user');
  assert.ok(user);
  assert.equal(writeScrollTop(list, 30, 'disclosure'), false);
  assert.equal(writeScrollTop(list, 75, 'user'), true);
  assert.equal(list.scrollTop, 75);
  endScrollOwner(list, disclosure);
  assert.equal(writeScrollTop(list, 50, 'content'), false);
  endScrollOwner(list, user);
});
