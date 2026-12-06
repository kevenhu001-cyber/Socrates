import { createStore, useStore } from 'zustand';
import { hasMobileComposerFocus } from '../../composer/keyboardGeometry.ts';
import { restingRect } from '../lib/restingRect';
import type { ChatConfigurationSnapshot, ChatConfigurationView } from './types';

type Action = Omit<ChatConfigurationSnapshot, 'revision'>;
let returnFocus: HTMLElement | null = null;

const initial: ChatConfigurationSnapshot = {
  open: false,
  anchorRect: null,
  triggerId: null,
  initialView: 'main',
  revision: 0,
};

// Only presentation state belongs to the popover. The provider and
// reasoning preferences are read live from their domain owners.
export const chatConfigurationStore = createStore<ChatConfigurationSnapshot>(() => initial);

function publish(action: Action): void {
  chatConfigurationStore.setState(
    (current) => ({ ...action, revision: current.revision + 1 }),
    true,
  );
}

export function openChatConfiguration(
  trigger?: HTMLElement | null,
  initialView: ChatConfigurationView = 'main',
  compactModels = false,
): void {
  const current = chatConfigurationStore.getState();
  if (current.open && current.triggerId === (trigger?.id || null)) {
    closeChatConfiguration();
    return;
  }
  returnFocus =
    trigger || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const rect = returnFocus ? restingRect(returnFocus) : null;
  publish({
    open: true,
    triggerId: trigger?.id || null,
    initialView,
    compactModels,
    anchorRect: rect
      ? { top: rect.top, left: rect.left, right: rect.right, bottom: rect.bottom }
      : null,
  });
}

export function closeChatConfiguration(restoreFocus = true): void {
  if (!chatConfigurationStore.getState().open) return;
  const target = returnFocus;
  returnFocus = null;
  publish({
    open: false,
    anchorRect: null,
    triggerId: null,
    initialView: 'main',
  });
  const closedRevision = chatConfigurationStore.getState().revision;
  if (restoreFocus && target && !hasMobileComposerFocus()) {
    window.setTimeout(() => {
      const current = chatConfigurationStore.getState();
      if (
        current.revision === closedRevision &&
        !current.open &&
        !hasMobileComposerFocus() &&
        target.isConnected
      ) {
        target.focus({ preventScroll: true });
      }
    }, 0);
  }
}

export function useChatConfigurationSnapshot(): ChatConfigurationSnapshot {
  return useStore(chatConfigurationStore);
}
