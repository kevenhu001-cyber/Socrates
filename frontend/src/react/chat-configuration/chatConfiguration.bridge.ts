import { createImmutableBridge, useBridge } from '../../store/index.ts';
import {
  getProviderConfigSnapshot,
  isProviderSelectable,
} from '../../config/providerConfig.service.ts';
import { getStoredReasoningEffort, getStoredResponseSpeed } from '../../config/chatPreferences.ts';
import { hasMobileComposerFocus } from '../../composer/keyboardGeometry.ts';
import { restingRect } from '../lib/restingRect';
import type {
  ChatConfigurationBridge,
  ChatConfigurationSnapshot,
  ChatConfigurationView,
  ChatProviderOption,
} from './types';

declare global {
  interface Window {
    openSettings?: () => void;
  }
}

type Action = Omit<ChatConfigurationSnapshot, 'revision'>;
let returnFocus: HTMLElement | null = null;

const factoryBridge = createImmutableBridge<ChatConfigurationSnapshot, Action>({
  initial: {
    open: false,
    providers: [],
    activeId: '',
    effort: 'medium',
    speed: 'standard',
    anchorRect: null,
    triggerId: null,
    initialView: 'main',
    revision: 0,
  },
  reducer: (_state, action) => action,
});

const bridge = Object.assign(factoryBridge, {
  publish: factoryBridge.dispatch,
}) as ChatConfigurationBridge;

export function installChatConfigurationBridge(): ChatConfigurationBridge {
  return bridge;
}

export function openChatConfiguration(
  trigger?: HTMLElement | null,
  initialView: ChatConfigurationView = 'main',
): void {
  const bridge = installChatConfigurationBridge();
  /* The same trigger toggles; a different trigger moves the popover to its
     new anchor and becomes the focus-return destination. */
  const current = bridge.getSnapshot();
  if (current.open && current.triggerId === (trigger?.id || null)) {
    closeChatConfiguration();
    return;
  }
  returnFocus =
    trigger || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  /* The trigger is still mid-press when its click opens the popover. */
  const rect = returnFocus ? restingRect(returnFocus) : null;
  const providerConfig = getProviderConfigSnapshot();
  const providers: ChatProviderOption[] = providerConfig.providers
    .filter(isProviderSelectable)
    .map((provider) => ({
      id: provider.id,
      providerId: provider.providerId,
      label: provider.label,
      model: provider.model,
      url: provider.url,
      isBuiltIn: provider.isBuiltIn,
      capabilities: provider.capabilities,
    }));
  installChatConfigurationBridge().publish({
    open: true,
    providers,
    activeId: String(providerConfig.activeId || ''),
    effort: getStoredReasoningEffort(),
    speed: getStoredResponseSpeed(),
    triggerId: trigger?.id || null,
    initialView,
    anchorRect: rect
      ? {
          top: rect.top,
          left: rect.left,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        }
      : null,
  });
}

export function closeChatConfiguration(restoreFocus = true): void {
  const current = installChatConfigurationBridge().getSnapshot();
  installChatConfigurationBridge().publish({
    open: false,
    providers: current.providers,
    activeId: current.activeId,
    effort: current.effort,
    speed: current.speed,
    anchorRect: current.anchorRect,
    triggerId: null,
    initialView: 'main',
  });
  if (restoreFocus && returnFocus && !hasMobileComposerFocus()) {
    const target = returnFocus;
    window.setTimeout(() => {
      if (!bridge.getSnapshot().open && !hasMobileComposerFocus() && target.isConnected) {
        target.focus({ preventScroll: true });
      }
    }, 0);
  }
  returnFocus = null;
}

export function useChatConfigurationSnapshot(): ChatConfigurationSnapshot {
  return useBridge(factoryBridge);
}
