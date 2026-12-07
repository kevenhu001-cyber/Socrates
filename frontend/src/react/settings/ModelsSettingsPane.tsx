import { SettingsPaneHeader } from './SettingsPaneHeader';
import { SettingsSection } from './SettingsSection';
import { settingsGroupLabel } from './settingsNavigation';
import { Check } from 'lucide-react';
import { getProviderPreset } from '@socrates/contracts';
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
import type { ProviderConfig } from '../../config/providerConfig.types';

import type { ProviderSearchRequest } from './settingsProviderSearch';

/** The active model, stated once as identity plus the metadata the picker
 * shows: provider, model id, and capability chips. */
function ActiveModelHero({ active, label }: { active: ProviderConfig; label: SettingsLabel }) {
  const name = active.label || active.model;
  const providerName = active.isBuiltIn
    ? label('内置模型', 'Built-in')
    : getProviderPreset(active.providerId)?.label || label('自定义服务商', 'Custom provider');
  const capabilities = active.capabilities;
  const tags = [
    capabilities?.supportsEffort
      ? label('思考强度', 'Effort')
      : capabilities?.isReasoning
        ? capabilities.supportsInstant
          ? label('即时', 'Instant')
          : label('推理', 'Reasoning')
        : null,
    active.vision ? label('视觉', 'Vision') : null,
  ].filter((tag): tag is string => Boolean(tag));
  return (
    <div className="settings-model-hero">
      <span className="settings-model-hero-mark">
        <ModelMark
          model={active.model}
          label={active.label}
          size={24}
          isBuiltIn={active.isBuiltIn}
        />
      </span>
      <div className="settings-model-hero-copy">
        <div className="settings-model-hero-name-row">
          <span className="settings-model-hero-name">{name}</span>
          <span className="settings-model-hero-badge">
            <Check size={13} aria-hidden />
            {label('使用中', 'In use')}
          </span>
        </div>
        <span className="settings-model-hero-meta">
          {[providerName, active.model && active.model !== name ? active.model : null]
            .filter(Boolean)
            .join(' · ')}
        </span>
        {tags.length ? (
          <span className="settings-model-hero-tags">
            {tags.map((tag) => (
              <span className="settings-model-hero-tag" key={tag}>
                {tag}
              </span>
            ))}
          </span>
        ) : null}
      </div>
    </div>
  );
}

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
        icon="model"
        eyebrow={settingsGroupLabel('models', label)}
        description={label(
          '选择当前模型，管理服务商密钥和语音偏好。',
          'Choose your active model, manage provider credentials and voice preferences.',
        )}
      />
      {active ? (
        <SettingsSection title={label('当前模型', 'Active model')}>
          <ActiveModelHero active={active} label={label} />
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
