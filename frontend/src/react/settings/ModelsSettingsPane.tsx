import { Icon } from '../icons/Icon';
import { Button } from '../ui/v3/button';
import { copyText } from '../ui/clipboard';
import { useCopyFeedback } from '../ui/useCopyFeedback';
import { SettingsSection } from './SettingsSection';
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

/** The model picker chooses; Settings owns the ID and published model facts. */
function ActiveModelDetails({
  active, label,
}: Readonly<{ active: ProviderConfig; label: SettingsLabel }>) {
  const name = active.label && active.label !== 'Default' ? active.label : active.model || active.label;
  const providerName = active.isBuiltIn
    ? label('内置模型', 'Built-in')
    : getProviderPreset(active.providerId)?.label || label('自定义服务商', 'Custom provider');
  const caps = active.capabilities;
  const capabilities = [
    caps?.supportsEffort && label('思考强度', 'Effort'),
    caps?.supportsInstant && label('即时回答', 'Instant'),
    caps?.isReasoning && label('推理', 'Reasoning'),
    active.vision && label('视觉', 'Vision'),
  ].filter(Boolean);
  const { copy, state } = useCopyFeedback(() => copyText(active.model), active.model);
  const copyLabel = state === 'copied' ? label('已复制', 'Copied')
    : state === 'failed' ? label('复制失败', 'Copy failed') : label('复制模型 ID', 'Copy model ID');
  return (
    <div className="settings-model-hero">
      <div className="settings-model-identity">
        <ModelMark model={active.model} label={active.label} size={24} isBuiltIn={active.isBuiltIn} />
        <strong>{name}</strong>
      </div>
      <dl className="settings-model-facts">
        <div><dt>{label('服务商', 'Provider')}</dt><dd>{providerName}</dd></div>
        <div>
          <dt>{label('模型 ID', 'Model ID')}</dt>
          <dd>
            <code>{active.model || '—'}</code>
            {active.model ? <Button variant="ghost" size="icon-sm" aria-label={copyLabel} title={copyLabel}
              onClick={() => void copy()}><Icon name={state === 'copied' ? 'check' : 'copy'} size={16} aria-hidden /></Button> : null}
            <output aria-live="polite" className={state === 'failed' ? 'settings-danger-text' : 'sr-only'}>{state !== 'idle' ? copyLabel : null}</output>
          </dd>
        </div>
        <div><dt>{label('能力', 'Capabilities')}</dt><dd>{capabilities.length ? capabilities.join(label('、', ', ')) : label('暂未公布', 'Not published yet')}</dd></div>
      </dl>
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
      {active ? (
        <SettingsSection title={label('当前模型', 'Active model')}>
          <ActiveModelDetails active={active} label={label} />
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
