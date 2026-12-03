// e2e/composer-parity.spec.mjs — P_composer-single: ONE composer shell
// (#composerInputWrap) serves landing and chat. It is parked in
// #topicComposerSlot, then moved (never rebuilt) to #chatComposerSlot on the
// topic-setup → chat-view flip. The spec marks the node, flips, and asserts
// the same node renders the same DOM shape, class vocabulary, computed
// geometry and shared paint in its new slot — on desktop and phone, in light
// and dark themes. Assert the intentional phone landing actions separately.
import { test, expect } from './_state-fixture.mjs';
import { gotoAndSettle } from './_lib.mjs';
import { mockAuthedApp, waitForAppShell } from './_mock-api.mjs';

const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 900 },
  { name: 'phone', width: 390, height: 844 },
];
const THEMES = ['light', 'dark'];

async function boot(page, { width, height, theme }) {
  await page.setViewportSize({ width, height });
  await page.addInitScript((theme) => {
    localStorage.setItem('socrates-theme', theme);
    localStorage.setItem('socrates-websearch', 'false');
  }, theme);
  await mockAuthedApp(page, { lang: 'en' });
  await gotoAndSettle(page, '/');
  await waitForAppShell(page);
  await page.locator('#composerInputWrap [data-composer-frame]').waitFor();
}

async function enterChat(page) {
  /* Production flip path (hidden swap + composer move), not a manual
     class toggle — the move logic under test lives in activateMainView. */
  await page.evaluate(() => {
    window.__socratesTestState.patch({ session: { phase: 'chat' } });
    window.__testActivateMainView('chatView');
    document.body.dataset.conversationActive = 'true';
  });
  await page.waitForTimeout(350);
}

/* Classes that only name WHICH surface an element belongs to (kept for the
   JS that targets one surface) or transient state; everything else is shared
   vocabulary and must be identical. */
const SURFACE_OR_STATE = new Set([
  'topic-input-wrap',
  'chat-input-wrap',
  'start-btn',
  'send-btn',
  'hidden',
  'composer-multiline',
  'is-empty',
  'is-focused',
  'has-draft',
  'is-streaming',
  'is-recording',
  'voice-recording-active',
  'has-text',
  'active',
  'composer-focused',
]);

function describe(page, sel) {
  return page.evaluate(
    ({ sel, skip }) => {
      const wrap = document.querySelector(sel);
      if (!wrap) return null;
      const skipSet = new Set(skip);
      /* DOM shape: depth + shared classes of every element down to the
       controls, stopping at the editor root (its inside is TipTap's) and svg. */
      const shape = [];
      const walk = (el, depth) => {
        for (const child of el.children) {
          if (child.tagName === 'INPUT' && child.type === 'file') continue;
          const cls = [...child.classList]
            .filter((c) => !skipSet.has(c))
            .sort()
            .join('.');
          shape.push(`${depth}:${child.tagName.toLowerCase()}.${cls}`);
          if (child.tagName === 'svg' || child.classList.contains('composer-editor-root')) continue;
          if (child.id === 'composerPrimaryBtnContent' || child.id === 'composerPrimaryBtnContent')
            continue;
          walk(child, depth + 1);
        }
      };
      walk(wrap, 0);

      const px = (v) => Math.round(parseFloat(v) * 10) / 10;
      const box = (el) => {
        if (!el || !el.getClientRects().length) return { visible: false };
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return {
          visible: cs.visibility !== 'hidden' && cs.display !== 'none' && r.width > 0,
          w: Math.round(r.width),
          h: Math.round(r.height),
          radius: cs.borderTopLeftRadius,
          bg: cs.backgroundColor,
          color: cs.color,
        };
      };
      const ws = getComputedStyle(wrap);
      const wr = wrap.getBoundingClientRect();
      const editor = wrap.querySelector('.rich-composer-editor');
      const es = editor ? getComputedStyle(editor) : null;
      /* RN-7: the sheet is the shared RN frame inside the moving host. */
      const frame = wrap.querySelector('[data-composer-frame]');
      const fs = frame ? getComputedStyle(frame) : null;
      const fr = frame ? frame.getBoundingClientRect() : null;
      return {
        shape,
        shell: {
          h: Math.round(wr.height),
          w: Math.round(wr.width),
          padding: ws.padding,
          display: ws.display,
        },
        frame: fs
          ? {
              h: Math.round(fr.height),
              w: Math.round(fr.width),
              padding: fs.padding,
              radius: fs.borderTopLeftRadius,
              bg: fs.backgroundColor,
              shadow: fs.boxShadow,
            }
          : null,
        editor: es
          ? {
              fontSize: es.fontSize,
              lineHeight: es.lineHeight,
              padding: es.padding,
              color: es.color,
            }
          : null,
        plus: box(wrap.querySelector('#composerToolsBtn')),
        mic: box(wrap.querySelector('#composerMicBtn')),
        primary: box(wrap.querySelector('#composerPrimaryBtn')),
      };
    },
    { sel, skip: [...SURFACE_OR_STATE] },
  );
}

function diff(a, b, path = '') {
  if (a === b) return [];
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b)
    return [`${path}: topic=${JSON.stringify(a)} chat=${JSON.stringify(b)}`];
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].flatMap((k) => diff(a[k], b[k], path ? `${path}.${k}` : k));
}

for (const vp of VIEWPORTS) {
  for (const theme of THEMES) {
    test(`single composer shell across the landing → chat flip (${vp.name}, ${theme})`, async ({
      page,
    }) => {
      await boot(page, { ...vp, theme });
      const send = page.locator('#composerPrimaryBtn');
      const mic = page.locator('#composerMicBtn');
      if (vp.name === 'phone') {
        await expect(send).toHaveAttribute('data-ready', 'false');
        await expect(send).toBeHidden();
        await expect(mic).toBeVisible();
      }
      const topic = await describe(page, '#composerInputWrap');
      expect(topic, 'landing composer present').not.toBeNull();
      /* Mark the live node: a rebuild (instead of a move) would lose it. */
      await page.evaluate(() => {
        document.getElementById('composerInputWrap').__composerSingleMark = 1;
      });
      await enterChat(page);
      const moved = await page.evaluate(() => {
        const shell = document.getElementById('composerInputWrap');
        return {
          sameNode: shell && shell.__composerSingleMark === 1,
          inChatSlot: !!document.getElementById('chatComposerSlot')?.contains(shell),
          topicSlotEmpty:
            (document.getElementById('topicComposerSlot')?.childElementCount ?? -1) === 0,
        };
      });
      expect(moved.sameNode, 'same shell node after the flip (moved, not rebuilt)').toBe(true);
      expect(moved.inChatSlot, 'shell parked in the chat slot').toBe(true);
      expect(moved.topicSlotEmpty, 'landing slot vacated').toBe(true);
      if (vp.name === 'phone') {
        await expect(send).toBeVisible();
        await expect(send).toBeDisabled();
        await expect(mic).toBeVisible();
      }
      const chat = await describe(page, '#composerInputWrap');
      expect(chat, 'chat composer present').not.toBeNull();
      const { shape: topicShape, ...topicRest } = topic;
      const { shape: chatShape, ...chatRest } = chat;
      expect.soft(chatShape, 'same DOM shape and class vocabulary').toEqual(topicShape);
      if (vp.name === 'phone') {
        const {
          mic: { bg: topicMicBg, ...topicMic },
          primary: topicSend,
          ...topicShared
        } = topicRest;
        const {
          mic: { bg: chatMicBg, ...chatMic },
          primary: chatSend,
          ...chatShared
        } = chatRest;
        expect.soft(chatMicBg, 'chat microphone has neutral paint').toBe('rgba(0, 0, 0, 0)');
        expect.soft(topicMicBg, 'landing gives the microphone emphasis').not.toBe(chatMicBg);
        expect.soft(topicSend).toEqual({ visible: false });
        expect.soft(chatSend).toMatchObject({ visible: true, w: 36, h: 36 });
        expect.soft(diff(topicShared, chatShared), 'shared computed style differences').toEqual([]);
        expect.soft(diff(topicMic, chatMic), 'shared microphone style differences').toEqual([]);
      } else {
        expect.soft(diff(topicRest, chatRest), 'computed style differences').toEqual([]);
      }
    });
  }
}
