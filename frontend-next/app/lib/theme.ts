/* Mirrors the duration tiers in app/theme.css for
   timers that unmount an element after its CSS exit has played. */
const duration = { micro: 100, fast: 150, base: 200, large: 300, editor: 320, slow: 420 } as const;
export const motion = {
  ...duration,
  overlay: duration.base,
  panel: duration.base,
  drawer: duration.large,
  dock: duration.slow,
  route: 220,
} as const;
