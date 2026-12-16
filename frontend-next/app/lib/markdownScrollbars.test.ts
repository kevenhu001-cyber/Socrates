// @ts-nocheck — the installer runs against a hand-rolled DOM stub; jsdom is
// not part of this app's test toolchain.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Handler = (event: { target: unknown }) => void;

class FakeElement {
  attributes = new Map<string, string>();
  constructor(private selector: string, private matching: boolean) {}
  matches(selector: string) {
    return selector === this.selector && this.matching;
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  removeAttribute(name: string) {
    this.attributes.delete(name);
  }
  hasAttribute(name: string) {
    return this.attributes.has(name);
  }
}

let listener: Handler | undefined;
const timers: Array<{ fn: () => void; ms: number }> = [];

function installFresh() {
  listener = undefined;
  timers.length = 0;
  vi.resetModules();
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal('document', {
    addEventListener: (type: string, handler: Handler, options: unknown) => {
      if (type !== 'scroll') throw new Error('unexpected listener type');
      if (!(options as { capture?: boolean })?.capture) {
        throw new Error('scroll delegation requires the capture phase');
      }
      listener = handler;
    },
  });
  vi.stubGlobal('setTimeout', (fn: () => void, ms: number) => {
    timers.push({ fn, ms });
    return timers.length;
  });
  vi.stubGlobal('clearTimeout', () => {});
}

const SCROLLABLE = "pre, [data-slot='markdown-table'], .katex-display, .katex-html";

describe('installMarkdownScrollbarAutohide', () => {
  beforeEach(installFresh);
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('marks scroll containers while scrolling and clears the mark after a quiet delay', async () => {
    const { installMarkdownScrollbarAutohide } = await import('./markdownScrollbars');
    installMarkdownScrollbarAutohide();
    expect(listener).toBeDefined();

    const table = new FakeElement(SCROLLABLE, true);
    listener!({ target: table });
    expect(table.hasAttribute('data-scrolling')).toBe(true);

    expect(timers).toHaveLength(1);
    expect(timers[0].ms).toBeGreaterThanOrEqual(500);
    timers[0].fn();
    expect(table.hasAttribute('data-scrolling')).toBe(false);
  });

  it('ignores scroll events from elements outside the markdown overflow set', async () => {
    const { installMarkdownScrollbarAutohide } = await import('./markdownScrollbars');
    installMarkdownScrollbarAutohide();

    const transcript = new FakeElement(SCROLLABLE, false);
    listener!({ target: transcript });
    expect(transcript.hasAttribute('data-scrolling')).toBe(false);
    listener!({ target: null });
    listener!({ target: {} });
  });

  it('installs only once', async () => {
    const { installMarkdownScrollbarAutohide } = await import('./markdownScrollbars');
    installMarkdownScrollbarAutohide();
    const first = listener;
    listener = undefined;
    installMarkdownScrollbarAutohide();
    expect(listener).toBeUndefined();
    expect(first).toBeDefined();
  });
});
