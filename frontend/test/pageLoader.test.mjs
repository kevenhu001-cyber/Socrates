import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { loadPage } from '../src/react/lib/boot/pageLoader.ts';

async function inPage(run) {
  const previous = globalThis.document;
  const dom = new JSDOM('<!doctype html><div id="page"></div>');
  globalThis.document = dom.window.document;
  try {
    await run(dom.window.document);
  } finally {
    globalThis.document = previous;
    dom.window.close();
  }
}

test('page loading coalesces concurrent imports and notifies every navigation caller', async () =>
  inPage(async (document) => {
    let resolve,
      imports = 0,
      mounts = 0,
      notifications = 0;
    const load = () => {
      imports++;
      return new Promise((done) => {
        resolve = done;
      });
    };
    const first = loadPage('page', load, () => {
      notifications++;
    });
    const second = loadPage('page', load, () => {
      notifications++;
    });
    await Promise.resolve();
    assert.equal(imports, 1);
    assert.equal(document.getElementById('page').getAttribute('aria-busy'), 'true');
    resolve((host) => {
      mounts++;
      host.textContent = 'Ready';
    });
    assert.deepEqual(await Promise.all([first, second]), [true, true]);
    assert.equal(mounts, 1);
    assert.equal(notifications, 2);
    assert.equal(document.getElementById('page').hasAttribute('aria-busy'), false);
  }));

test('late page imports cannot mount into a replacement node with the same id', async () =>
  inPage(async (document) => {
    let resolve,
      obsoleteMounts = 0;
    const original = document.getElementById('page');
    const oldLoad = loadPage(
      'page',
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    await Promise.resolve();
    const replacement = document.createElement('div');
    replacement.id = 'page';
    original.replaceWith(replacement);
    assert.equal(
      await loadPage('page', async () => (host) => {
        host.textContent = 'Replacement';
      }),
      true,
    );
    resolve(() => {
      obsoleteMounts++;
    });
    assert.equal(await oldLoad, false);
    assert.equal(obsoleteMounts, 0);
    assert.equal(replacement.textContent, 'Replacement');
  }));

test('failed imports retry and late navigation failures preserve a mounted page', async () =>
  inPage(async (document) => {
    assert.equal(
      await loadPage('page', async () => {
        throw new Error('offline');
      }),
      false,
    );
    assert.match(document.querySelector('[role="alert"]').textContent, /Could not load|无法加载/);
    assert.match(document.querySelector('button').textContent, /Retry|重试/);
    assert.equal(
      await loadPage('page', async () => (host) => {
        host.innerHTML = '<button>Keep me</button>';
      }),
      true,
    );
    const button = document.querySelector('button');
    assert.equal(
      await loadPage('page', async () => {
        throw new Error('navigation failed');
      }),
      false,
    );
    assert.equal(
      document.querySelector('button'),
      button,
      'React-owned contents are never overwritten',
    );
    assert.equal(
      await loadPage(
        'page',
        async () => () => {},
        () => {
          throw new Error('refresh failed');
        },
      ),
      false,
    );
    assert.equal(document.querySelector('button'), button);
  }));

test('the error state offers an in-place retry', async () =>
  inPage(async (document) => {
    let attempts = 0;
    let resolveMounted;
    const mounted = new Promise((resolve) => {
      resolveMounted = resolve;
    });
    const load = async () => {
      if (++attempts === 1) throw new Error('offline');
      return (host) => {
        host.textContent = 'Ready';
      };
    };
    assert.equal(await loadPage('page', load, resolveMounted), false);
    document.querySelector('button').click();
    await mounted;
    assert.equal(attempts, 2);
    assert.equal(document.getElementById('page').textContent, 'Ready');
    assert.equal(document.getElementById('page').hasAttribute('aria-busy'), false);
  }));

test('transient chunk failures recover without replacing the page with an error', async () =>
  inPage(async (document) => {
    let attempts = 0;
    const loaded = await loadPage('page', async () => {
      if (++attempts === 1) throw new Error('Failed to fetch dynamically imported module');
      return (host) => {
        host.textContent = 'Ready';
      };
    });
    assert.equal(loaded, true);
    assert.equal(attempts, 2);
    assert.equal(document.getElementById('page').textContent, 'Ready');
    assert.equal(document.querySelector('[role="alert"]'), null);
    assert.equal(document.getElementById('page').hasAttribute('aria-busy'), false);
  }));

test('persistent module transport failures provide local retry and safe reload guidance', async () =>
  inPage(async (document) => {
    let attempts = 0;
    const load = async () => {
      attempts++;
      throw new TypeError('Failed to fetch dynamically imported module');
    };
    assert.equal(await loadPage('page', load), false);
    assert.equal(attempts, 3);
    const host = document.getElementById('page');
    assert.equal(host.hasAttribute('aria-busy'), false);
    assert.ok(host.querySelector('[role="alert"]'));
    assert.ok(host.querySelector('button'));
    assert.match(host.textContent, /reload the page|刷新页面/);
    assert.ok(host.querySelector('[data-page-status="error"].ui-page-status'));
    assert.ok(host.querySelector('.ui-page-status-retry'));
  }));
