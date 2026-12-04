import { useRef, useState, type ReactNode } from 'react';
import { Button } from '../ui/v3/button';
import { ProviderList } from './ProviderList';
import { ProviderCatalogue, PROVIDER_CATALOGUE_ID } from './ProviderCatalogue';
import { useProviderListState } from './useProviderListState';
import { SettingsModelActions } from './ModelsPreferenceSections';
import type { SettingsLabel } from './settings.types';
import { PlusIcon } from 'lucide-react';
import { SettingsSection } from './SettingsSection';

const PROVIDER_LIST_ID = 'providerList';

export function ModelsProviderSection({
  externalApiOn,
  connection,
  language,
  providers,
  providerErrors,
  providerState,
  label,
  saving,
  onSave,
}: {
  externalApiOn: boolean;
  connection: ReactNode;
  language: 'zh' | 'en';
  providers: Parameters<typeof ProviderList>[0]['providers'];
  providerErrors: Parameters<typeof ProviderList>[0]['providerErrors'];
  providerState: ReturnType<typeof useProviderListState>;
  label: SettingsLabel;
  saving: boolean;
  onSave: () => void | Promise<void>;
}) {
  const [catalogueOpen, setCatalogueOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <SettingsSection
      title={label('模型服务商', 'Model providers')}
      className="settings-model-providers"
      actions={
        <Button
          variant="outline"
          id="addProviderBtn"
          type="button"
          ref={trigger}
          aria-expanded={catalogueOpen}
          aria-controls={catalogueOpen ? PROVIDER_CATALOGUE_ID : undefined}
          disabled={!externalApiOn || saving}
          onClick={() => setCatalogueOpen((open) => !open)}
        >
          <PlusIcon data-icon="inline-start" aria-hidden />
          {label('添加服务商', 'Add provider')}
        </Button>
      }
    >
      {connection}
      {catalogueOpen && externalApiOn ? (
        <ProviderCatalogue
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
        id={PROVIDER_LIST_ID}
        providers={providers}
        providerErrors={providerErrors}
        externalApiOn={externalApiOn}
        language={language}
        onFieldChange={providerState.onFieldChange}
        onKeyRef={providerState.onKeyRef}
        onLabelRef={providerState.onLabelRef}
        onSetActive={providerState.onSetActive}
        onRemove={providerState.onRemove}
      />
      {externalApiOn && providers.some((provider) => !provider.isBuiltIn && provider.providerId) ? (
        <SettingsModelActions label={label} saving={saving} onSave={onSave} />
      ) : null}
    </SettingsSection>
  );
}
