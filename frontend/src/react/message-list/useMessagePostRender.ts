import { useLayoutEffect, useRef, type RefObject } from 'react';

import { wireProseWidgets } from '../tool-run/wireProseWidgets';
import type { ChatMessage } from '../types/domain';
import { isOffscreenMount, runWhenNearViewport } from './nearViewport';

export function useMessagePostRender(
  message: ChatMessage,
  html: string,
  clientId: string,
  isLive: boolean,
  bodyRef: RefObject<HTMLDivElement | null>,
): void {
  const firstWire = useRef(true);
  useLayoutEffect(() => {
    // Restored rows may contain canonical prose/tools without an HTML snapshot.
    // Their declarative body still needs chart, image, and tool-output wiring.
    if ((!html && !message.restoredFromHistory) || isLive || !clientId) return undefined;
    const root = bodyRef.current;
    if (!root) return undefined;
    /* A row the mount window placed outside the viewport (idle fill, a
       scroll shift, find's full mount) wires its heavy content only once it
       comes within reach; first-screen and live rows, and any later change
       to an already-mounted row, wire synchronously as before. */
    const deferrable = firstWire.current && isOffscreenMount();
    firstWire.current = false;
    if (deferrable) {
      const row = root.closest('.msg') ?? root;
      return runWhenNearViewport(row, () => {
        if (root.isConnected) wireProseWidgets(root);
      });
    }
    wireProseWidgets(root);
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html, clientId, isLive, message.restoredFromHistory]);
}
