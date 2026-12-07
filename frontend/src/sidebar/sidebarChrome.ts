/* legacy/sidebarChrome.ts — extracted from legacy entry.
 * Sidebar chrome: mobile drawer dismissal and the native view-switch adapter.
 * React owns the search row, panel selection, and panel visibility.
 */
import { dismissSidebarOnMobile, projectSidebarOpen } from './sidebar.service.ts';
import { isMobileViewport } from './breakpoints.ts';
import { setSidebarSearchOpen, toggleSidebarPanelView, useSidebarStore } from './sidebar.store.ts';
import { renderRecents } from '../session/recentsView.ts';
import { hasOpenModal, trapFocus } from '../ui/modalA11y.ts';
import { reportSwallow } from '../util/reportSwallow.ts';

/* Mobile viewport predicate lives in sidebar/breakpoints.ts so the drawer
   dismissal, the resize auto-collapse and the React chrome all share the
   shell's one breakpoint encoding (max-width: 768px, inclusive). */

/* Native web session bridge compatibility action. React owns the selected
   panel and its visibility; this adapter only updates the shared store. */
export function toggleSidebarView(view: string) {
  const next = toggleSidebarPanelView(view === 'knowledge' ? 'knowledge' : 'mistakes');
  if (next === 'recents') renderRecents();
}

function isInteractiveControl(target: Element): boolean {
  return Boolean(
    target.closest('#sidebar') ||
    target.closest('.toggle-sidebar') ||
    target.closest('input, textarea, select, button, a, [role=button], [role=option]'),
  );
}

/* Sidebar persisted state + mobile drawer listeners. Called once from app entry at the same position the inline block used to run, so eval
   order is unchanged. */
export function initSidebarChrome() {
  try {
    const sbPref = localStorage.getItem('socrates-sb');
    /* Tablets and landscape phones sit between the phone drawer and a
       desktop rail: 769–1024px used to open with a 278px sidebar, leaving a
       509px conversation column. Default them to the 52px rail so the
       content keeps the width, and keep honouring an explicit preference. */
    const wantsCollapsed =
      sbPref === '0' ||
      (sbPref === null && (typeof window !== 'undefined' ? window.innerWidth : 1024) < 1025);
    /* Store-first hydration: the projection writes the collapsed class and
       syncs the zustand store from the same value, so boot cannot leave the
       two truths disagreeing. */
    projectSidebarOpen(!wantsCollapsed);
  } catch (error) {
    reportSwallow(error, 'legacy/sidebarChrome.ts:111', 'expected');
  }

  /* Clicks are read from the event target, so the drawer and its backdrop
     never need a per-element lookup. */
  document.addEventListener('click', function (e) {
    const target = e.target as Element | null;
    if (target?.closest?.('#sidebarBackdrop')) {
      e.stopPropagation();
      dismissSidebarOnMobile();
      return;
    }
    if (!useSidebarStore.getState().isOpen) return;
    const node = target?.closest
      ? target
      : ((e.target as Node | null)?.parentElement as Element | null);
    if (!node?.closest || isInteractiveControl(node)) return;
    // A portaled menu belongs to the drawer interaction. Use the original
    // click path because a selection can already have unmounted the menu.
    if (
      e
        .composedPath()
        .some((part) => part instanceof Element && part.getAttribute('role') === 'menu')
    ) {
      return;
    }
    dismissSidebarOnMobile();
  });

  document.addEventListener('keydown', function (event) {
    if (
      event.key !== 'Escape' ||
      event.isComposing ||
      event.defaultPrevented ||
      !isMobileViewport() ||
      !useSidebarStore.getState().isOpen ||
      hasOpenModal()
    )
      return;
    const target = event.target as Element | null;
    if (target?.closest?.('dialog, [role="menu"], [role="dialog"], [role="listbox"]')) return;
    const drawer = document.querySelector<HTMLElement>('#sidebar');
    if (!drawer) return;
    if (target?.closest?.('#sidebarSearch')) {
      setSidebarSearchOpen(false);
      drawer.querySelector<HTMLElement>('#sidebarSearchBtn')?.focus({ preventScroll: true });
    } else if (!dismissSidebarOnMobile()) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  });

  /* Keep Tab inside the phone drawer even if focus is temporarily outside
     it during an opening transition. Portaled overlays own their own focus. */
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Tab' || event.defaultPrevented) return;
    if (!isMobileViewport() || !useSidebarStore.getState().isOpen || hasOpenModal()) return;
    const active = document.activeElement;
    if (active?.closest('dialog, [role="menu"], [role="dialog"], [role="listbox"]')) return;
    const drawer = document.querySelector<HTMLElement>('#sidebar');
    if (!drawer) return;
    trapFocus(event, drawer);
  });
}
