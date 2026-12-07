import { appShellHost, sidebarHost } from '../../ui/shellHosts.ts';
import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { mountOwnedRoot, type OwnedRootHandle } from '../lib/boot/ownedRoot.ts';
import type { DetailSurfaceOptions } from './DetailSurfaceView.tsx';
import { reportSwallow } from '../../util/reportSwallow.ts';

/** Reusable detail shell for artifact previews. */
type DetailOptions = DetailSurfaceOptions;
type DetailView = typeof import('./DetailSurfaceView.tsx').DetailSurfaceView;

type Surface = {
  root: HTMLElement;
  reactRoot: OwnedRootHandle;
  backdrop: HTMLButtonElement;
  panel: HTMLElement;
  close: HTMLButtonElement;
  view: DetailView;
  active: DetailOptions | null;
  trigger: HTMLElement | null;
  inert: boolean | null;
  finishExit: (() => void) | null;
  appShell: HTMLElement | null;
  sidebar: HTMLElement | null;
};
const surfaces = new WeakMap<Document, Surface>();
const pendingOptions = new WeakMap<Document, DetailOptions>();
const openRequests = new WeakMap<Document, number>();

function syncLayout(doc: Document, surface: Surface) {
  const app = surface.appShell ?? appShellHost(doc);
  const sidebar = surface.sidebar ?? sidebarHost(doc);
  const available =
    (doc.defaultView?.innerWidth ?? 0) - (sidebar?.getBoundingClientRect().width ?? 0);
  const docked = available >= 1060;
  const html = doc.documentElement;
  html.dataset.detailLayout = docked ? 'docked' : 'modal';
  // The renderer and the space reserved in the host both inherit --ui-detail-width.
  // Measure the actual rail, including user resizing and the compact rail.
  const file = surface.panel.hasAttribute('data-detail-file-preview');
  html.toggleAttribute('data-detail-file-preview', file);
  if (docked && file) html.style.setProperty('--detail-workspace-width', `${available}px`);
  else html.style.removeProperty('--detail-workspace-width');
  surface.panel.setAttribute('aria-modal', String(!docked));
  surface.backdrop.hidden = docked;
  if (app) {
    if (surface.inert === null) surface.inert = app.inert;
    app.inert = docked ? surface.inert : true;
  }
}

function ensureSurface(doc: Document, DetailSurfaceView: DetailView): Surface {
  const existing = surfaces.get(doc);
  if (existing) return existing;
  const root = doc.createElement('div');
  root.className = 'detail-root';
  root.hidden = true;
  doc.body.appendChild(root);
  const onClose = () => closeDetailSurface(undefined, doc);
  let reactRoot!: OwnedRootHandle;
  flushSync(() => {
    reactRoot = mountOwnedRoot(
      root,
      'detail-surface',
      createElement(DetailSurfaceView, { options: null, onClose }),
    );
  });
  const appShell = appShellHost(doc);
  const sidebar = sidebarHost(doc);
  const surface: Surface = {
    root,
    reactRoot,
    backdrop: root.querySelector<HTMLButtonElement>('.detail-backdrop')!,
    panel: root.querySelector<HTMLElement>('.detail-surface')!,
    close: root.querySelector<HTMLButtonElement>('.detail-close')!,
    view: DetailSurfaceView,
    active: null,
    trigger: null,
    inert: null,
    finishExit: null,
    appShell,
    sidebar,
  };
  surfaces.set(doc, surface);
  doc.addEventListener('keydown', (event) => {
    if (!surface.active || event.defaultPrevented) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    } else if (event.key === 'Tab' && surface.panel.getAttribute('aria-modal') === 'true') {
      const controls = [
        ...surface.panel.querySelectorAll<HTMLElement>(
          'button, a[href], input, textarea, select, iframe, [tabindex="0"]',
        ),
      ].filter(
        (el) => !el.hasAttribute('disabled') && !el.hidden && el.getClientRects().length > 0,
      );
      const first = controls[0] ?? surface.close;
      const last = controls[controls.length - 1] ?? surface.close;
      if (
        event.shiftKey &&
        (doc.activeElement === first || !surface.panel.contains(doc.activeElement))
      ) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (doc.activeElement === last || !surface.panel.contains(doc.activeElement))
      ) {
        event.preventDefault();
        first.focus();
      }
    }
  });
  doc.defaultView?.addEventListener('resize', () => {
    if (surface.active) syncLayout(doc, surface);
  });
  const Observer = doc.defaultView?.ResizeObserver;
  if (sidebar && Observer) {
    new Observer(() => {
      if (surface.active) syncLayout(doc, surface);
    }).observe(sidebar);
  }
  return surface;
}

export function openDetailSurface(
  options: DetailOptions,
  doc: Document = document,
): Promise<boolean> {
  let surface = surfaces.get(doc);
  if (!surface) {
    const previousPending = pendingOptions.get(doc);
    if (previousPending && previousPending.owner !== options.owner) previousPending.onClose?.();
    const request = (openRequests.get(doc) || 0) + 1;
    openRequests.set(doc, request);
    pendingOptions.set(doc, options);
    return import('./DetailSurfaceView.tsx')
      .then(({ DetailSurfaceView }) => {
        if (openRequests.get(doc) !== request) return false;
        const pending = pendingOptions.get(doc);
        if (!pending) return false;
        pendingOptions.delete(doc);
        surface = ensureSurface(doc, DetailSurfaceView);
        activateSurface(surface, pending, doc);
        return true;
      })
      .catch((error) => {
        if (openRequests.get(doc) === request) {
          pendingOptions.delete(doc);
          options.onClose?.();
        }
        reportSwallow(error, 'legacy/detailSurface.ts:openDetailSurface');
        return false;
      });
  }
  activateSurface(surface, options, doc);
  return Promise.resolve(true);
}

function activateSurface(surface: Surface, options: DetailOptions, doc: Document): void {
  // A quick reopen takes ownership immediately; a stale animation completion
  // must never unmount the new document.
  surface.finishExit?.();
  const previous = surface.active;
  const focusClose = !previous || doc.activeElement === surface.close;
  if (!previous) surface.trigger = doc.activeElement as HTMLElement | null;
  surface.active = options;
  // Ownership changes replace content in place, without a second entrance.
  if (previous && previous.owner !== options.owner) previous.onClose?.();
  surface.root.hidden = false;
  flushSync(() =>
    surface.reactRoot.render(
      createElement(surface.view, { options, onClose: () => closeDetailSurface(undefined, doc) }),
    ),
  );
  doc.documentElement.dataset.detailOpen = 'true';
  // File and generic previews can render different close controls.
  surface.close = surface.panel.querySelector<HTMLButtonElement>('.detail-close')!;
  syncLayout(doc, surface);
  if (focusClose) surface.close.focus();
}

export function updateDetailSurface(owner: string, meta: string, doc: Document = document): void {
  const pending = pendingOptions.get(doc);
  if (pending?.owner === owner) {
    pendingOptions.set(doc, { ...pending, meta });
    return;
  }
  const surface = surfaces.get(doc);
  if (surface?.active?.owner !== owner) return;
  surface.active = { ...surface.active, meta };
  flushSync(() =>
    surface.reactRoot.render(
      createElement(surface.view, {
        options: surface.active,
        onClose: () => closeDetailSurface(undefined, doc),
      }),
    ),
  );
}

function cancelPendingOpen(owner: string | undefined, doc: Document): void {
  const pending = pendingOptions.get(doc);
  if (!pending || (owner && pending.owner !== owner)) return;
  pendingOptions.delete(doc);
  openRequests.set(doc, (openRequests.get(doc) || 0) + 1);
  pending.onClose?.();
}

export function closeDetailSurface(
  owner?: string,
  doc: Document = document,
  restoreFocus = true,
): void {
  cancelPendingOpen(owner, doc);
  const surface = surfaces.get(doc);
  if (!surface?.active) {
    // Navigating away must not leave the outgoing paper on the new screen.
    if (!owner && !restoreFocus) surface?.finishExit?.();
    return;
  }
  if (owner && surface.active.owner !== owner) return;
  const previous = surface.active;
  const trigger = surface.trigger;
  surface.active = null;
  surface.trigger = null;
  const app = surface.appShell ?? appShellHost(doc);
  if (app && surface.inert !== null) app.inert = surface.inert;
  surface.inert = null;
  surface.root.inert = true;

  const finish = () => {
    if (surface.finishExit !== finish) return;
    surface.finishExit = null;
    surface.root.hidden = true;
    surface.root.inert = false;
    delete surface.root.dataset.exiting;
    flushSync(() =>
      surface.reactRoot.render(
        createElement(surface.view, {
          options: null,
          onClose: () => closeDetailSurface(undefined, doc),
        }),
      ),
    );
    delete doc.documentElement.dataset.detailOpen;
    delete doc.documentElement.dataset.detailLayout;
    doc.documentElement.removeAttribute('data-detail-file-preview');
    doc.documentElement.style.removeProperty('--detail-workspace-width');
  };
  surface.finishExit = finish;
  if (restoreFocus && surface.panel.hasAttribute('data-detail-file-preview')) {
    surface.root.dataset.exiting = 'true';
  }
  // With reduced motion, forced colours or a non-animated surface there
  // is nothing to wait for. The CSS token controls timing, not a JS timer.
  const exit = surface.root.dataset.exiting ? surface.root.getAnimations?.()[0] : undefined;
  if (exit) void exit.finished.then(finish, finish);
  else finish();

  previous.onClose?.();
  if (restoreFocus && !surface.active && trigger?.isConnected) trigger.focus();
}
