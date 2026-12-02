import { MIN_STABLE_VISUAL_HEIGHT } from '../../composer/keyboardGeometry.ts';
import { isMobileViewport } from '../../sidebar/breakpoints.ts';

export interface MenuViewport {
  left: number;
  top: number;
  width: number;
  height: number;
  layoutHeight: number;
  mobile: boolean;
}

/** A zero-height IME transition sample is not a usable positioning frame.
 * Layout breakpoint and visual collision bounds are deliberately separate. */
export function menuViewportGeometry(
  layoutWidth: number,
  layoutHeight: number,
  mobile: boolean,
  visual?: { width: number; height: number; offsetLeft: number; offsetTop: number } | null,
): MenuViewport | null {
  const width = visual?.width ?? layoutWidth;
  const height = visual?.height ?? layoutHeight;
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    !Number.isFinite(layoutHeight) ||
    width <= 0 ||
    height < MIN_STABLE_VISUAL_HEIGHT ||
    layoutHeight <= 0
  ) {
    return null;
  }
  const left = visual?.offsetLeft ?? 0;
  const top = visual?.offsetTop ?? 0;
  return {
    left: Number.isFinite(left) ? Math.max(0, left) : 0,
    top: Number.isFinite(top) ? Math.max(0, top) : 0,
    width,
    height,
    layoutHeight,
    mobile,
  };
}

export function readMenuViewport(): MenuViewport | null {
  return menuViewportGeometry(
    window.innerWidth,
    window.innerHeight,
    isMobileViewport(),
    window.visualViewport,
  );
}
