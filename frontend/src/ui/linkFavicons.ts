import { monogramOf } from '@socrates/core';
import { faviconProxyUrl } from '../util/faviconProxy';

const EXTERNAL_LINK_SELECTOR = [
  '.msg-body p a[href^="http"]',
  '.msg-body li a[href^="http"]',
  '.msg-body blockquote a[href^="http"]',
  '.msg-body td a[href^="http"]',
  '.msg-body th a[href^="http"]',
  '.wsr-title[href^="http"]',
  '.link-card-title[href^="http"]',
].join(',');

function parsedUrl(rawUrl: unknown) {
  try {
    const base = typeof window !== 'undefined' ? window.location.href : 'https://app.topodrive.top';
    const url = new URL(String(rawUrl || ''), base);
    return /^https?:$/.test(url.protocol) ? url : null;
  } catch (_) {
    return null;
  }
}

export function createLinkFavicon(rawUrl: unknown) {
  const url = parsedUrl(rawUrl);
  if (!url) return null;
  const mark = document.createElement('span');
  mark.className = 'site-link-favicon';
  mark.setAttribute('aria-hidden', 'true');
  mark.dataset.glyph = monogramOf(url.hostname);
  const src = faviconProxyUrl(url.href);
  if (src) {
    const image = document.createElement('img');
    image.alt = '';
    image.width = 16;
    image.height = 16;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.referrerPolicy = 'no-referrer';
    image.addEventListener('load', () => mark.classList.add('is-loaded'), { once: true });
    image.addEventListener('error', () => image.remove(), { once: true });
    image.src = src;
    mark.append(image);
  }
  return mark;
}

function decorateLink(link: HTMLElement) {
  if (link.firstElementChild?.classList.contains('site-link-favicon')) return;
  const favicon = createLinkFavicon(link.getAttribute('href'));
  if (!favicon) return;
  link.classList.add('has-site-favicon');
  link.insertBefore(favicon, link.firstChild);
}

export function decorateExternalLinks(root?: ParentNode | null) {
  const scope = root || document;
  /* The root itself can be the link (an inserted <a>); querySelectorAll only
     looks at descendants. `matches` still evaluates the full ancestor chain,
     so `.msg-body p a` is honoured for a bare inserted anchor. */
  if (scope !== document && scope instanceof HTMLElement && scope.matches(EXTERNAL_LINK_SELECTOR)) {
    decorateLink(scope);
  }
  const links = scope.querySelectorAll<HTMLElement>(EXTERNAL_LINK_SELECTOR);
  for (const link of links) decorateLink(link);
}

/* Past this many inserted roots in one frame a single document scan is
   cheaper than scanning each root. */
const FULL_SCAN_ROOTS = 64;

let initialized = false;

export function initLinkFavicons() {
  if (initialized || typeof document === 'undefined') return;
  initialized = true;
  let queued = false;
  /* the observer watches the whole document, and the
     flush used to re-run the complex selector over EVERY element on every
     frame that saw any mutation. While an answer streams that is every frame,
     scanning the full transcript (and the sidebar) to find the one or two new
     links. Only the subtrees that were actually inserted can hold undecorated
     links, so scan those. */
  let pending = new Set<Element>();
  let fullScan = true;
  const flush = function () {
    queued = false;
    const roots = pending;
    pending = new Set<Element>();
    if (fullScan || roots.size > FULL_SCAN_ROOTS) {
      fullScan = false;
      decorateExternalLinks(document);
      return;
    }
    roots.forEach(function (node) {
      if (node.isConnected) decorateExternalLinks(node);
    });
  };
  const queue = function () {
    if (queued) return;
    queued = true;
    requestAnimationFrame(flush);
  };
  const observer = new MutationObserver(function (records) {
    for (const record of records) {
      if (
        record.target instanceof HTMLAnchorElement &&
        record.target.matches(EXTERNAL_LINK_SELECTOR)
      )
        pending.add(record.target);
      const added = record.addedNodes;
      for (const node of added) {
        if (node instanceof Element) pending.add(node);
        /* A text node landing inside an existing anchor cannot create a new
           link; nothing to scan. */
      }
    }
    if (pending.size || fullScan) queue();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', queue, { once: true });
  } else {
    queue();
  }
}
