import { useRef, useState } from 'react';
import type { ProviderPresetId } from '@socrates/contracts';

import {
  addProvider as addProviderConfig,
  getProviderConfigSnapshot,
  removeProvider as removeProviderConfig,
  saveProviderConfig,
  setActiveProvider,
  updateProviderField,
} from '../../config/providerConfig.service';
import type { SettingsProviderField } from './types';

interface ProviderListState {
  onFieldChange: (id: string, field: SettingsProviderField, value: string | boolean) => void;
  onKeyRef: (id: string, element: HTMLInputElement | null) => void;
  onLabelRef: (id: string, element: HTMLInputElement | null) => void;
  onSetActive: (id: string) => void;
  onRemove: (id: string) => void;
  addProvider: (providerId: ProviderPresetId) => boolean;
  saveProviders: () => Promise<void>;
  validationAttempt: readonly string[] | null;
}

export function useProviderListState(): ProviderListState {
  const [validationAttempt, setValidationAttempt] = useState<readonly string[] | null>(null);
  const labelRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const keyRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const onFieldChange: ProviderListState['onFieldChange'] = updateProviderField;
  const onLabelRef = (id: string, element: HTMLInputElement | null) => {
    labelRefs.current[id] = element;
  };
  const onKeyRef = (id: string, element: HTMLInputElement | null) => {
    keyRefs.current[id] = element;
  };
  const onSetActive = (id: string) => {
    void setActiveProvider(id);
  };
  const onRemove = async (id: string) => {
    await removeProviderConfig(id);
  };
  const addProvider = (providerId: ProviderPresetId) => {
    const id = addProviderConfig(providerId);
    if (!id) return false;
    requestAnimationFrame(() => (keyRefs.current[id] ?? labelRefs.current[id])?.focus());
    return true;
  };
  const saveProviders = async () => {
    const result = await saveProviderConfig();
    // Only explicit client-validation failures should move focus. A transport
    // failure or ordinary editing must never reopen a different editor.
    const errors = getProviderConfigSnapshot().errors;
    const invalidIds = result.failedIds.filter((id) => Object.keys(errors[id] ?? {}).length);
    if (invalidIds.length) setValidationAttempt(invalidIds);
    result.savedIds.forEach((id) => {
      if (keyRefs.current[id]) keyRefs.current[id]!.value = '';
    });
  };

  return {
    onFieldChange,
    onLabelRef,
    onKeyRef,
    onSetActive,
    onRemove,
    addProvider,
    saveProviders,
    validationAttempt,
  };
}
