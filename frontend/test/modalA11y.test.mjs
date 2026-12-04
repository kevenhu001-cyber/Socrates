import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const dom = new JSDOM(
  '<!doctype html><body><main id="appShell"></main><div id="legacyModal"><button>First</button><button>Last</button></div><div id="managedModal"><button>Managed first</button><button>Managed last</button></div></body>',
);
globalThis.window = dom.window;
globalThis.document = dom.window.document;
// The helper only needs to know which controls participate in layout.
dom.window.HTMLElement.prototype.getClientRects = () => [{}];
const { setModalOpen, installModalA11y, hasManagedModalOnTop, trapFocus } =
  await import('../src/ui/modalA11y.ts');

test.afterEach(() => {
  setModalOpen('legacyModal', false);
  setModalOpen('managedModal', false);
});

function tabFromLast(id) {
  const [first, last] = document.getElementById(id).querySelectorAll('button');
  last.focus();
  const event = new dom.window.KeyboardEvent('keydown', {
    key: 'Tab',
    bubbles: true,
    cancelable: true,
  });
  last.dispatchEvent(event);
  return { event, first, last };
}

test('legacy dialogs retain their Tab trap and release shell inertness', () => {
  setModalOpen('legacyModal', true);
  assert.equal(document.getElementById('appShell').hasAttribute('inert'), true);
  const { event, first } = tabFromLast('legacyModal');
  assert.equal(event.defaultPrevented, true);
  assert.equal(document.activeElement, first);
  setModalOpen('legacyModal', false);
  assert.equal(document.getElementById('appShell').hasAttribute('inert'), false);
});

test('a primitive-managed dialog keeps the shell inert without a second Tab trap', () => {
  setModalOpen('managedModal', true, null, { focusManaged: true });
  const { event, last } = tabFromLast('managedModal');
  assert.equal(document.getElementById('appShell').hasAttribute('inert'), true);
  assert.equal(event.defaultPrevented, false);
  assert.equal(document.activeElement, last);
});

test('closing a managed child restores the legacy parent trap and retains inertness', () => {
  setModalOpen('legacyModal', true);
  setModalOpen('managedModal', true, null, { focusManaged: true });
  assert.equal(tabFromLast('managedModal').event.defaultPrevented, false);
  setModalOpen('managedModal', false);
  setModalOpen('managedModal', false);
  assert.equal(document.getElementById('appShell').hasAttribute('inert'), true);
  const { event, first } = tabFromLast('legacyModal');
  assert.equal(event.defaultPrevented, true);
  assert.equal(document.activeElement, first);
});

test('Tab ignores inert and hidden controls in a closing surface', () => {
  const modal = document.getElementById('legacyModal');
  const nested = document.createElement('div');
  nested.innerHTML = '<button hidden>Hidden</button><div inert><button>Closing</button></div>';
  modal.append(nested);
  try {
    const [first, last] = modal.querySelectorAll('button');
    last.focus();
    const event = new dom.window.KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
    trapFocus(event, modal);
    assert.equal(event.defaultPrevented, true);
    assert.equal(document.activeElement, first);
  } finally {
    nested.remove();
  }
});

test('a legacy modal closed before its delayed focus cannot steal focus back', async () => {
  const overlay = document.createElement('div');
  overlay.id = 'delayedModal';
  overlay.innerHTML = '<button data-initial-focus>Entry</button>';
  document.body.append(overlay);
  const opener = document.createElement('button');
  document.body.append(opener);
  opener.focus();
  installModalA11y({ overlayId: overlay.id, closeFn() {}, skipObserve: true });
  try {
    overlay.__handleOpen();
    overlay.__handleClose();
    await new Promise((resolve) => setTimeout(resolve, 70));
    assert.equal(document.activeElement, opener);
  } finally {
    setModalOpen(overlay.id, false);
    overlay.remove();
    opener.remove();
  }
});

test('managed modal ownership follows the top of the stack', () => {
  setModalOpen('managedModal', true, null, { focusManaged: true });
  assert.equal(hasManagedModalOnTop(), true);
  setModalOpen('legacyModal', true);
  assert.equal(hasManagedModalOnTop(), false);
  setModalOpen('legacyModal', false);
  assert.equal(hasManagedModalOnTop(), true);
});
