import { restingRect } from '../lib/restingRect';
import { readMenuViewport } from '../lib/menuViewport';

/* Keep the tools sheet in the visible viewport, anchored to the composer
 * where there is room and tucked away from the keyboard otherwise. */
const MOBILE_MENU_MARGIN = 12;
const MOBILE_MENU_GAP = 4;

/** Place the phone list against the composer when possible. If the visual
 * viewport is shortened or panned by a keyboard, use the other edge or a
 * bounded in-viewport overlay rather than producing a zero-height menu. */
export function mobileMenuPlacement(
  viewportTop: number,
  viewportBottom: number,
  anchorTop: number,
  anchorBottom: number,
): { edge: number; maxHeight: number; side: 'sheet' | 'mobile-below' | 'mobile-overlay' } {
  const top = viewportTop + MOBILE_MENU_MARGIN;
  const bottom = Math.max(top, viewportBottom - MOBILE_MENU_MARGIN);
  const cap = Math.min(bottom - top, (viewportBottom - viewportTop) * 0.53);
  const aboveEdge = Math.min(bottom, anchorTop - MOBILE_MENU_GAP);
  const belowEdge = Math.max(top, anchorBottom + MOBILE_MENU_GAP);
  const above = Math.max(0, aboveEdge - top);
  const below = Math.max(0, bottom - belowEdge);
  if (above >= 120 || (above >= 46 && above >= below)) {
    return { edge: aboveEdge, maxHeight: Math.min(above, cap), side: 'sheet' };
  }
  if (below >= 46) {
    return { edge: belowEdge, maxHeight: Math.min(below, cap), side: 'mobile-below' };
  }
  return { edge: top, maxHeight: cap, side: 'mobile-overlay' };
}

function positionMobileMenu(
  menu: HTMLElement,
  viewportTop: number,
  viewportBottom: number,
  viewportLeft: number,
  viewportWidth: number,
  anchorTop: number,
  anchorBottom: number,
  anchorLeft: number,
  anchorWidth: number,
): void {
  const placement = mobileMenuPlacement(viewportTop, viewportBottom, anchorTop, anchorBottom);
  const maxWidth = Math.max(0, viewportWidth - 2 * MOBILE_MENU_MARGIN);
  const width = anchorWidth > 0 ? Math.min(anchorWidth, maxWidth) : maxWidth;
  const left = Math.max(
    viewportLeft + MOBILE_MENU_MARGIN,
    Math.min(anchorLeft, viewportLeft + viewportWidth - width - MOBILE_MENU_MARGIN),
  );
  menu.style.position = 'fixed';
  menu.style.left = `${left}px`;
  menu.style.right = 'auto';
  menu.style.width = `${width}px`;
  menu.style.maxWidth = 'none';
  menu.style.top = placement.side === 'sheet' ? 'auto' : `${placement.edge}px`;
  menu.style.bottom =
    placement.side === 'sheet' ? `${window.innerHeight - placement.edge}px` : 'auto';
  menu.style.maxHeight = `${placement.maxHeight}px`;
  menu.dataset.menuSide = placement.side;
}

function chooseDesktopMenuPosition(
  menu: HTMLElement,
  anchorTop: number,
  anchorBottom: number,
  viewportTop: number,
  viewportBottom: number,
  height: number,
  cap: number,
): { top: number; side: 'above' | 'below' } {
  const belowTop = anchorBottom + 8;
  const aboveTop = anchorTop - height - 8;
  const belowSpace = viewportBottom - belowTop - 8;
  const aboveSpace = anchorTop - viewportTop - 8;
  let top: number;
  let side: 'above' | 'below';
  if (belowSpace >= height) {
    top = belowTop;
    side = 'below';
  } else if (aboveSpace >= height) {
    top = aboveTop;
    side = 'above';
  } else if (belowSpace >= 120 && belowSpace >= aboveSpace) {
    menu.style.maxHeight = `${Math.min(belowSpace, cap)}px`;
    top = belowTop;
    side = 'below';
  } else if (aboveSpace >= 120) {
    menu.style.maxHeight = `${Math.min(aboveSpace, cap)}px`;
    top = anchorTop - aboveSpace - 8;
    side = 'above';
  } else {
    menu.style.maxHeight = `${Math.min(Math.max(120, Math.max(belowSpace, aboveSpace)), cap)}px`;
    top = belowSpace >= aboveSpace ? belowTop : viewportTop + 8;
    side = belowSpace >= aboveSpace ? 'below' : 'above';
  }
  return { top, side };
}

function clampDesktopMenuTop(
  top: number,
  viewportTop: number,
  viewportBottom: number,
  menuHeight: number,
  fallbackHeight: number,
): number {
  return Math.max(
    viewportTop + 8,
    Math.min(viewportBottom - (menuHeight || fallbackHeight) - 8, top),
  );
}

/**
 * Measures and positions the React-owned menu after its items commit. The
 * component invokes this from a layout effect when the menu opens or resizes.
 */
export function positionComposerToolsMenu(
  menu: HTMLElement,
  trigger: HTMLElement,
  _mode: 'topic' | 'chat' | null,
): void {
  const viewport = readMenuViewport();
  if (!viewport) {
    if (!menu.dataset.menuSide) menu.style.visibility = 'hidden';
    return;
  }
  menu.style.removeProperty('visibility');
  for (const prop of [
    'top',
    'bottom',
    'left',
    'right',
    'width',
    'max-width',
    'max-height',
    'position',
    'border-radius',
  ])
    menu.style.removeProperty(prop);
  const rect = restingRect(trigger);
  const viewportTop = viewport.top;
  const viewportBottom = viewport.top + viewport.height;
  const viewportWidth = viewport.width;
  const viewportHeight = viewport.height;
  if (viewport.mobile) {
    // The keyboard can shrink the visual viewport without resizing the
    // layout viewport. Keep the sheet inside the visible part of the screen.
    const frame = trigger.closest('[data-composer-frame]') ?? trigger.closest('.composer-shell');
    const anchor = frame?.getBoundingClientRect() ?? rect;
    positionMobileMenu(
      menu,
      viewportTop,
      viewportBottom,
      viewport.left,
      viewportWidth,
      anchor.top,
      anchor.bottom,
      anchor.left,
      anchor.width,
    );
    return;
  }

  const menuHeightCap = Math.max(0, Math.min(380, viewportHeight * 0.55, viewportHeight - 16));
  menu.style.width = `${Math.max(0, Math.min(272, viewportWidth - 16))}px`;
  menu.style.maxHeight = `${menuHeightCap}px`;
  menu.style.left = '0px';
  menu.style.top = '0px';
  const width = menu.offsetWidth || 260;
  const height = menu.offsetHeight || 300;
  /* Anchor the card to the whole composer, not the small + button: opening
     below the button covered the capsule's bottom edge, and opening above it
     in a conversation must clear the composer entirely. */
  const frame = trigger.closest('[data-composer-frame]') ?? trigger.closest('.composer-shell');
  const anchor = frame?.getBoundingClientRect() ?? rect;
  const left = Math.max(
    viewport.left + 8,
    Math.min(anchor.left, viewport.left + viewportWidth - width - 8),
  );
  const placement = chooseDesktopMenuPosition(
    menu,
    anchor.top,
    anchor.bottom,
    viewportTop,
    viewportBottom,
    height,
    menuHeightCap,
  );
  const top = clampDesktopMenuTop(
    placement.top,
    viewportTop,
    viewportBottom,
    menu.offsetHeight,
    height,
  );
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  menu.dataset.menuSide = placement.side;
}
