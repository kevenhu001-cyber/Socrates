/* The transcript and session loader share one in-flight row renderer.
   Wait for it before replacing a visible conversation, not after React
   suspends with a blank transcript. A rejected preload is retryable. */
let itemModule: Promise<typeof import('./MessageItem')> | null = null;

export function preloadMessageItem(): Promise<typeof import('./MessageItem')> {
  itemModule ??= import('./MessageItem').catch((error: unknown) => {
    itemModule = null;
    throw error;
  });
  return itemModule;
}
