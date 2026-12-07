import { useLayoutEffect, useRef, useState } from 'react';
import { ProviderList } from './ProviderList';
import { ProviderCatalogue, PROVIDER_CATALOGUE_ID } from './ProviderCatalogue';
import { useProviderListState } from './useProviderListState';
import type { SettingsLabel } from './settings.types';
import { PlusIcon } from 'lucide-react';
import { SettingsSection } from './SettingsSection';
import { GroupRow } from '../ui/page/GroupRow';

import type { ProviderSearchRequest } from './settingsProviderSearch';

const PROVIDER_LIST_ID = 'providerList';

export function ModelsProviderSection({
  language,
  providers,
  providerErrors,
  providerState,
  label,
  saving,
  providerRequest,
}: {
  providerRequest?: ProviderSearchRequest | null;
  language: 'zh' | 'en';
  providers: Parameters<typeof ProviderList>[0]['providers'];
  providerErrors: Parameters<typeof ProviderList>[0]['providerErrors'];
  providerState: ReturnType<typeof useProviderListState>;
  label: SettingsLabel;
  saving: boolean;
}) {
  const [catalogueOpen, setCatalogueOpen] = useState(false);
  const [catalogueEntry, setCatalogueEntry] = useState<ProviderSearchRequest | null>(null);
  useLayoutEffect(() => {
    if (!providerRequest) return;
    setCatalogueOpen(providerRequest.target.kind !== 'saved');
    setCatalogueEntry(providerRequest);
  }, [providerRequest]);
  useLayoutEffect(() => {
    if (providerState.validationAttempt) setCatalogueOpen(false);
  }, [providerState.validationAttempt]);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <SettingsSection
      title={label('模型服务商', 'Model providers')}
      className="settings-model-providers"
    >
      {catalogueOpen ? (
        <ProviderCatalogue
          entry={catalogueEntry}
          label={label}
          onPick={(id) => {
            if (providerState.addProvider(id)) setCatalogueOpen(false);
          }}
          onClose={() => {
            setCatalogueOpen(false);
            trigger.current?.focus();
          }}
        />
      ) : null}
      <ProviderList
        providerRequest={providerRequest}
        validationAttempt={providerState.validationAttempt}
        id={PROVIDER_LIST_ID}
        providers={providers}
        providerErrors={providerErrors}
        language={language}
        onFieldChange={providerState.onFieldChange}
        onKeyRef={providerState.onKeyRef}
        onLabelRef={providerState.onLabelRef}
        onSetActive={providerState.onSetActive}
        onRemove={providerState.onRemove}
        addProvider={
          <GroupRow
            id="addProviderBtn"
            ref={trigger}
            className="provider-add-row"
            title={label('添加服务商', 'Add provider')}
            leading={<PlusIcon size={20} strokeWidth={1.5} aria-hidden />}
            aria-expanded={catalogueOpen}
            aria-controls={catalogueOpen ? PROVIDER_CATALOGUE_ID : undefined}
            disabled={saving}
            trailing={null}
            onClick={() => {
              setCatalogueEntry(null);
              setCatalogueOpen((open) => !open);
            }}
          />
        }
      />
    </SettingsSection>
  );
}
