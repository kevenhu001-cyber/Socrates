import { useEffect, useState } from 'react';

import { getStoredReasoningEffort, type ReasoningEffort } from '../../config/chatPreferences';
import { i18n } from '../../ui/legacyI18n.ts';
import { useProviderConfigStore } from '../../config/providerConfig.store';

function isReasoningEffort(value: unknown): value is ReasoningEffort {
  return value === 'high' || value === 'medium' || value === 'low' || value === 'instant';
}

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

/** The legacy preference event remains the domain notification for saves. */
export function useStoredReasoningEffort(): ReasoningEffort {
  const [effort, setEffort] = useState<ReasoningEffort>(() => getStoredReasoningEffort());

  useEffect(() => {
    const sync = (event: Event) => {
      const detail = (event as CustomEvent<{ effort?: unknown }>).detail;
      setEffort(isReasoningEffort(detail?.effort) ? detail.effort : getStoredReasoningEffort());
    };
    window.addEventListener('socrates:chat-preferences', sync);
    return () => window.removeEventListener('socrates:chat-preferences', sync);
  }, []);

  return effort;
}
