import { SettingsPaneHeader } from './SettingsPaneHeader';
import { SettingsSection } from './SettingsSection';
import { settingsGroupLabel } from './settingsNavigation';
import { Icon } from '../icons/Icon';
import { ModelMark, ProviderMark } from '../providers/ProviderMark';
import { GroupRow } from '../ui/page/GroupRow';
import { useProviderListState } from './useProviderListState';
import { useProviderConfigStore } from '../../config/providerConfig.store';
import { ModelsProviderSection } from './ModelsProviderSection';
import {
  ClearProviderSettings,
  ImageVoiceSettingsSection,
  SettingsModelActions,
} from './ModelsPreferenceSections';
import type { SettingsLabel, SaveSettingsPreference } from './settings.types';

import type { ProviderSearchRequest } from './settingsProviderSearch';

interface ModelsSettingsPaneProps {
  providerRequest?: ProviderSearchRequest | null;
  hidden: boolean;
  language: 'zh' | 'en';
  label: SettingsLabel;
  savePreference: SaveSettingsPreference;
}

export function ModelsSettingsPane({
  hidden,
  language,
  label,
  savePreference,
  providerRequest,
}: Readonly<ModelsSettingsPaneProps>) {
  const providerConfig = useProviderConfigStore((state) => state);
  const providerState = useProviderListState();
  const providers = providerConfig.providers.map((provider) => ({
    ...provider,
    isActive:
      provider.id === providerConfig.activeId || (!providerConfig.activeId && provider.isBuiltIn),
  }));
  const active = providers.find((provider) => provider.isActive);
  const builtIn = providers.find((provider) => provider.isBuiltIn);
  const hasExternalProviders = providers.some((provider) => !provider.isBuiltIn);
  const hasSavableProviders = providers.some(
    (provider) => !provider.isBuiltIn && provider.providerId,
  );
  return (
    <div className="settings-pane settings-pane--models" hidden={hidden}>
      <SettingsPaneHeader
        title={label('模型与语音', 'Models & voice')}
        eyebrow={settingsGroupLabel('models', label)}
        description={label(
          '选择当前模型，管理服务商密钥和语音偏好。',
          'Choose your active model, manage provider credentials and voice preferences.',
        )}
      />
      {active ? (
        <SettingsSection title={label('当前模型', 'Active model')}>
          <GroupRow
            className="settings-model-summary"
            leading={
              <span className="settings-model-mark">
                <ModelMark
                  model={active.model}
                  label={active.label}
                  size={20}
                  isBuiltIn={active.isBuiltIn}
                />
              </span>
            }
            title={active.label || active.model}
            description={active.label && active.model !== active.label ? active.model : undefined}
            trailing={<Icon name="check" size={18} className="ui-group-row-check" />}
          />
          {builtIn && !builtIn.isActive ? (
            <GroupRow
              className="settings-built-in-row"
              title={label('切换到内置模型', 'Switch to built-in model')}
              leading={<ProviderMark providerId={builtIn.providerId} size={20} isBuiltIn />}
              trailing={null}
              onClick={() => providerState.onSetActive(builtIn.id)}
            />
          ) : null}
        </SettingsSection>
      ) : null}
      <ModelsProviderSection
        providerRequest={providerRequest}
        language={language}
        providers={providers}
        providerErrors={providerConfig.errors}
        providerState={providerState}
        label={label}
        saving={providerConfig.saving}
      />
      <ImageVoiceSettingsSection label={label} savePreference={savePreference} />
      {hasExternalProviders ? (
        <SettingsSection title={label('危险操作', 'Danger zone')} danger>
          <ClearProviderSettings label={label} disabled={providerConfig.saving} />
        </SettingsSection>
      ) : null}
      {hasSavableProviders ? (
        <SettingsModelActions
          label={label}
          saving={providerConfig.saving}
          onSave={providerState.saveProviders}
        />
      ) : null}
    </div>
  );
}
