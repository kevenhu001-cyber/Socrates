/* React Aria clips a freshly opened overlay (inline opacity/clip/mask) until
   two animation frames confirm whether a software keyboard will open — it
   assumes one on any touch-capable device. Where frames never arrive (a
   throttled or embedded webview) the overlay stays mounted, "open", and
   invisible. After a grace period, drop the hiding styles. */
const HIDING_PROPERTIES = ['opacity', 'clip', 'clip-path', 'mask-image'] as const;

export const STALLED_OVERLAY_GRACE_MS = 350;
const STALLED_OVERLAY_ATTEMPTS = 3;

/* True only when the overlay was still hidden and is now revealed. */
export function revealStalledOverlay(node: HTMLElement | null): boolean {
  if (!node?.style || node.style.getPropertyValue('opacity') !== '0') return false;
  for (const property of HIDING_PROPERTIES) node.style.removeProperty(property);
  return true;
}

/* Poll a few times: the portal may mount a commit after `active` turns on. */
export function scheduleStalledOverlayReveal(
  node: () => HTMLElement | null,
  active: boolean,
): () => void {
  if (!active) return () => {};
  let attempts = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = () => {
    attempts += 1;
    const current = node();
    if (current && revealStalledOverlay(current)) return;
    if (current || attempts >= STALLED_OVERLAY_ATTEMPTS) return;
    timer = setTimeout(check, STALLED_OVERLAY_GRACE_MS);
  };
  timer = setTimeout(check, STALLED_OVERLAY_GRACE_MS);
  return () => clearTimeout(timer);
}
