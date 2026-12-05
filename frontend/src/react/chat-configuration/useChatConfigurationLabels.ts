import { useSyncExternalStore } from 'react';

import {
  getStoredReasoningEffort,
  getStoredResponseSpeed,
  subscribeChatPreferences,
  type ReasoningEffort,
  type ResponseSpeed,
} from '../../config/chatPreferences';
import { i18n } from '../../ui/legacyI18n.ts';
import { useProviderConfigStore } from '../../config/providerConfig.store';

export function effortLabel(value: ReasoningEffort): string {
  return i18n(`effort.${value}`, value);
}

export function useActiveModel() {
  return useProviderConfigStore((snapshot) =>
    snapshot.providers.find((provider) => provider.id === snapshot.activeId),
  );
}

export function activeModelLabel(active: ReturnType<typeof useActiveModel>): string {
  if (!active) return '';
  return active.label && active.label !== 'Default'
    ? active.label
    : active.model || active.label || '';
}

/** All model controls share the same persisted preference source. */
export function useStoredReasoningEffort(): ReasoningEffort {
  return useSyncExternalStore(subscribeChatPreferences, getStoredReasoningEffort);
}

export function useStoredResponseSpeed(): ResponseSpeed {
  return useSyncExternalStore(subscribeChatPreferences, getStoredResponseSpeed);
}
