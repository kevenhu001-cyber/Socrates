import { useRef, useState } from 'react';
import {
  addProvider,
  getProviderConfigSnapshot,
  removeProvider,
  saveProviderConfig,
  setActiveProvider,
  updateProviderField,
} from '../../config/providerConfig.service';

export function useProviderListState() {
  const [validationAttempt, setValidationAttempt] = useState<readonly string[] | null>(null);
  const keyRefs = useRef(new Map<string, HTMLInputElement>());

  function onKeyRef(id: string, element: HTMLInputElement | null) {
    if (element) keyRefs.current.set(id, element);
    else keyRefs.current.delete(id);
  }

  async function saveProviders() {
    const result = await saveProviderConfig();
    const errors = getProviderConfigSnapshot().errors;
    const invalidIds = result.failedIds.filter((id) => Object.keys(errors[id] ?? {}).length);
    if (invalidIds.length) setValidationAttempt(invalidIds);
    result.savedIds.forEach((id) => {
      const input = keyRefs.current.get(id);
      if (input) input.value = '';
    });
  }

  return {
    onFieldChange: updateProviderField,
    onKeyRef,
    onSetActive: (id: string) => void setActiveProvider(id),
    onRemove: (id: string) => void removeProvider(id),
    addProvider,
    saveProviders,
    validationAttempt,
  };
}
