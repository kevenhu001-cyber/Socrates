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
import { hasOpenModal } from '../ui/modalA11y.ts';
import { prefersMinimalSurfaceMotion } from '../ui/motion/index.ts';

const RECENTS_FILTER_KEY = 'socrates-recents-filter';
let mainShiftAnimation: Animation | null = null;
let drawerOpener: HTMLElement | null = null;
let drawerFocusFrame = 0;
// Own only the background isolation this drawer actually installed. Other
// modals can independently isolate the entire shell, including our sidebar.
let drawerIsolatedMain: HTMLElement | null = null;

function isolateDrawerBackground(main: HTMLElement | null): void {
  if (drawerIsolatedMain && drawerIsolatedMain !== main) {
    drawerIsolatedMain.inert = false;
    drawerIsolatedMain = null;
  }
  if (main && !main.inert) {
    main.inert = true;
    drawerIsolatedMain = main;
  }
}

function cancelDrawerFocus() {
  if (drawerFocusFrame) cancelAnimationFrame(drawerFocusFrame);
  drawerFocusFrame = 0;
  drawerOpener = null;
}

function scheduleDrawerFocus(open: boolean, target: () => HTMLElement | null) {
  const previous = document.activeElement;
  drawerFocusFrame = requestAnimationFrame(() => {
    drawerFocusFrame = 0;
    if (!isMobileViewport() || useSidebarStore.getState().isOpen !== open || hasOpenModal()) return;
    const active = document.activeElement;
    // Do not take focus back from an input, menu, or other control the user
    // reached while React was committing the shell.
    if (active !== previous && active !== document.body) return;
    target()?.focus({ preventScroll: true });
  });
}

export function visibleDrawerOpener(preferred: HTMLElement | null = null): HTMLElement | null {
  const candidates = [
    preferred,
    ...document.querySelectorAll<HTMLElement>('button[aria-controls="sidebar"]'),
  ];
  return (
    candidates.find(
      (element) =>
        element?.isConnected &&
        !element.closest('#sidebar, [hidden], [inert]') &&
        element.getClientRects().length > 0,
    ) ?? null
  );
}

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
  cancelDrawerFocus();
  const sidebar = sidebarHost();
  const mobile = isMobileViewport();
  if (sidebar) {
    sidebar.classList.toggle('collapsed', !open);
    sidebar.inert = mobile && !open;
  }
  // Inert the covered reading surface, not the shell: anchored drawer menus
  // are portaled beside the drawer. The backdrop remains usable for dismissal.
  isolateDrawerBackground(
    mobile && open
      ? (sidebar?.parentElement?.querySelector<HTMLElement>(':scope > main') ?? null)
      : null,
  );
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

export function toggleSidebar(opener?: HTMLElement): void {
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
  const active = document.activeElement;
  const mobileOpener =
    opener ??
    (active instanceof HTMLElement && active.matches('[aria-controls="sidebar"]') ? active : null);
  projectSidebarOpen(open, { persist: true });
  if (desktop && main) {
    animateDesktopSidebarMotion(main, beforeInset);
  } else if (!desktop && open) {
    drawerOpener = mobileOpener;
    if (mobileOpener) scheduleDrawerFocus(true, () => shellHost('sidebarCloseBtn'));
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
  const opener = drawerOpener;
  if (!closeSidebarOnMobile()) return false;
  scheduleDrawerFocus(false, () => visibleDrawerOpener(opener));
  return true;
}
