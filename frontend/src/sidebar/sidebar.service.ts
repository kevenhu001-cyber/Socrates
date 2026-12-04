import { sidebarHost, shellHost } from '../ui/shellHosts.ts';
import {
  bumpRecentsVersion,
  setSidebarOpen,
  setSidebarRecentsFilter,
  useSidebarStore,
} from './sidebar.store';
import { DESKTOP_VIEWPORT_MIN_PX, isMobileViewport } from './breakpoints.ts';
import { renderRecents } from '../session/recentsView';
import { reportSwallow as reportEmptyCatch } from '../util/reportSwallow.ts';
import { prefersMinimalSurfaceMotion } from '../ui/motion/index.ts';

const RECENTS_FILTER_KEY = 'socrates-recents-filter';
let mainShiftAnimation: Animation | null = null;

function storedRecentsFilter(): string | null {
  try {
    return localStorage.getItem(RECENTS_FILTER_KEY) || null;
  } catch {
    return null;
  }
}

export function cancelDesktopSidebarMotion(): void {
  mainShiftAnimation?.cancel();
  mainShiftAnimation = null;
}

function mainSidebarInset(main: HTMLElement): number {
  const value = Number.parseFloat(getComputedStyle(main).paddingLeft);
  return Number.isFinite(value) ? value : 0;
}

function visibleMainOffset(main: HTMLElement | null): number {
  if (!main || !mainShiftAnimation) return 0;
  const transform = getComputedStyle(main).transform;
  return transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m41;
}

/**
 * Desktop open/close uses a FLIP-style compositor transition.
 *
 * polish/motion.css owns the cross-surface rule that disables the historical
 * width/padding transitions. The target geometry therefore commits once; this
 * service only measures the old/new inset and visually carries the main
 * surface across that jump with a transform.
 */
function animateDesktopSidebarMotion(main: HTMLElement, beforeInset: number): void {
  if (prefersMinimalSurfaceMotion() || typeof main.animate !== 'function') return;

  const afterInset = mainSidebarInset(main);
  const deltaX = beforeInset - afterInset;
  if (Math.abs(deltaX) <= 0.5) return;
  const style = getComputedStyle(main);
  const durationToken = style.getPropertyValue('--ui-duration-spatial').trim();
  const durationValue = Number.parseFloat(durationToken);
  const duration = Number.isFinite(durationValue)
    ? durationValue * (durationToken.endsWith('ms') ? 1 : 1000)
    : 200;
  const easing =
    style.getPropertyValue('--ui-ease-spatial').trim() || 'cubic-bezier(0.22, 1, 0.36, 1)';
  if (duration <= 0) return;
  const animation = main.animate(
    [{ transform: `translateX(${deltaX}px)` }, { transform: 'translateX(0)' }],
    { duration, easing },
  );
  mainShiftAnimation = animation;
  const release = () => {
    if (mainShiftAnimation === animation) mainShiftAnimation = null;
  };
  void animation.finished.then(release, release);
}

export function hydrateRecentsFilterState(): void {
  if (useSidebarStore.getState().recentsFilterLoaded) return;
  setSidebarRecentsFilter(storedRecentsFilter());
}

export function getRecentsFilter(): string | null {
  hydrateRecentsFilterState();
  return useSidebarStore.getState().recentsFilter;
}

export function setRecentsFilter(value: string | null): void {
  const filter = value || null;
  try {
    if (filter) localStorage.setItem(RECENTS_FILTER_KEY, filter);
    else localStorage.removeItem(RECENTS_FILTER_KEY);
  } catch (error) {
    reportEmptyCatch(error, 'empty catch: sidebar/sidebar.service.ts', 'expected');
    /* storage is optional in private and embedded contexts */
  }
  setSidebarRecentsFilter(filter);
  renderRecents();
}

export function clearRecentsFilter(): void {
  setRecentsFilter(null);
}

export function onRecentsFilterChipClick(value: string): void {
  const current = getRecentsFilter();
  setRecentsFilter(value === 'all' || current === value ? null : value);
}

export function refreshRecentsFilterChipData(): void {
  bumpRecentsVersion();
}

/**
 * Project the sidebar's open state onto the DOM.
 *
 * The zustand store is the single source of truth (S1 in
 * docs/plans/2026-11-04-sidebar-ui-consistency.md): every runtime mutator
 * dispatches here, and the `collapsed` class plus the `socrates-sb`
 * preference are written back from this one place. Boot hydration, viewport
 * transitions and sign-out reset use this directly; toggleSidebar() adds the
 * desktop FLIP on top.
 */
export function projectSidebarOpen(open: boolean, opts: { persist?: boolean } = {}): void {
  // Programmatic state changes and breakpoint crossings cannot leave the
  // previous desktop transform running on top of the new geometry.
  cancelDesktopSidebarMotion();
  const sidebar = sidebarHost();
  const mobile = isMobileViewport();
  if (sidebar) {
    sidebar.classList.toggle('collapsed', !open);
    sidebar.inert = mobile && !open;
  }
  shellHost('sidebarBackdrop')?.classList.toggle('show', mobile && open);
  setSidebarOpen(open);
  if (opts.persist) {
    try {
      localStorage.setItem('socrates-sb', open ? '1' : '0');
    } catch (error) {
      reportEmptyCatch(
        error,
        'empty catch: sidebar/sidebar.service.ts:projectSidebarOpen',
        'expected',
      );
      /* storage is optional */
    }
  }
}

export function toggleSidebar(): void {
  const sidebar = sidebarHost();
  if (!sidebar) return;
  const desktop = window.innerWidth >= DESKTOP_VIEWPORT_MIN_PX;
  const main = desktop ? document.querySelector<HTMLElement>('#appShell .main') : null;

  /* Read the visible position BEFORE cancelling. On a rapid reversal the
     committed inset already points at the previous destination, while the
     compositor is still in flight. Carry its current offset into the next
     FLIP so the content never snaps to that unfinished destination. */
  const visibleOffset = visibleMainOffset(main);
  const beforeInset = main ? mainSidebarInset(main) + visibleOffset : 0;
  cancelDesktopSidebarMotion();

  /* The store decides; class, backdrop and the persisted preference follow. */
  const open = !useSidebarStore.getState().isOpen;
  const keyboardOpening =
    !desktop && open && document.activeElement?.matches('#sidebarOpenBtn:focus-visible');
  projectSidebarOpen(open, { persist: true });
  if (desktop && main) {
    animateDesktopSidebarMotion(main, beforeInset);
  } else if (keyboardOpening) {
    requestAnimationFrame(() => {
      if (isMobileViewport() && useSidebarStore.getState().isOpen) {
        shellHost('sidebarCloseBtn')?.focus({ preventScroll: true });
      }
    });
  }
}

/**
 * Phone-only dismiss. The drawer overlays the conversation, so any action
 * that changes the main surface (opening a session, starting a new one) has
 * to reveal that surface. Desktop keeps its persistent rail, and the
 * long-press context menu is a drawer-internal interaction, so both are left
 * alone. Returns whether the drawer was actually open.
 */
export function closeSidebarOnMobile(): boolean {
  if (window.innerWidth >= DESKTOP_VIEWPORT_MIN_PX) return false;
  if (!useSidebarStore.getState().isOpen) return false;
  toggleSidebar();
  return true;
}

/** Return focus to the opener after an explicit dismissal. */
export function dismissSidebarOnMobile(): boolean {
  if (!closeSidebarOnMobile()) return false;
  requestAnimationFrame(() => {
    if (isMobileViewport() && !useSidebarStore.getState().isOpen) {
      shellHost('sidebarOpenBtn')?.focus({ preventScroll: true });
    }
  });
  return true;
}
