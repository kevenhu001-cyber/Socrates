import { Switch } from '../ui/v3/switch';
import { SettingsRow } from '../layout/SettingsRow';
import { SettingsPaneHeader } from './SettingsPaneHeader';
import { SettingsSection } from './SettingsSection';
import { Icon } from '../icons/Icon';
import { Button } from '../ui/v3/button';
import { ProviderMark } from '../providers/ProviderMark';
import { GroupRow } from '../ui/page/GroupRow';
import { useProviderListState } from './useProviderListState';
import { useProviderConfigStore } from '../../config/providerConfig.store';
import { toggleExternalApi } from './settings.service';
import { ModelsProviderSection } from './ModelsProviderSection';
import { ClearProviderSettings, ImageVoiceSettingsSection } from './ModelsPreferenceSections';
import type { SettingsLabel, SaveSettingsPreference } from './settings.types';

interface ModelsSettingsPaneProps {
  hidden: boolean;
  externalApiOn: boolean;
  language: 'zh' | 'en';
  label: SettingsLabel;
  savePreference: SaveSettingsPreference;
}

const TRACK_ID = 'stgToggleTrack';

export function ModelsSettingsPane({
  hidden,
  externalApiOn,
  language,
  label,
  savePreference,
}: ModelsSettingsPaneProps) {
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
  return (
    <div className="settings-pane settings-pane--models" hidden={hidden}>
      <SettingsPaneHeader title={label('模型与语音', 'Models & voice')} />
      {active ? (
        <SettingsSection title={label('当前模型', 'Active model')}>
          <GroupRow
            className="settings-model-summary"
            leading={
              <span className="settings-model-mark">
                <ProviderMark providerId={active.providerId} size={20} isBuiltIn={active.isBuiltIn} />
              </span>
            }
            title={active.label || active.model}
            description={
              active.label && active.model !== active.label ? active.model : undefined
            }
            trailing={<Icon name="check" size={18} className="ui-group-row-check" />}
          />
        </SettingsSection>
      ) : null}
      <ModelsProviderSection
        externalApiOn={externalApiOn}
        connection={
          <SettingsRow
            labelId="stgToggle"
            htmlFor={TRACK_ID}
            label={label('使用外部 API', 'Use External API')}
            description={label('使用你自己的服务商密钥。', 'Use your own provider credentials.')}
            className="settings-choice settings-choice--switch settings-external-api"
            control={
              <Switch
                id={TRACK_ID}
                aria-labelledby="stgToggle"
                checked={externalApiOn}
                onCheckedChange={toggleExternalApi}
              />
            }
          />
        }
        language={language}
        providers={providers}
        providerErrors={providerConfig.errors}
        providerState={providerState}
        label={label}
        saving={providerConfig.saving}
        onSave={providerState.saveProviders}
      />
      {externalApiOn && builtIn && !builtIn.isActive ? (
        <div className="settings-built-in-action">
          <Button variant="outline" onClick={() => providerState.onSetActive(builtIn.id)}>
            <ProviderMark providerId={builtIn.providerId} size={16} isBuiltIn={builtIn.isBuiltIn} />
            {label('切换到内置模型', 'Switch to built-in model')}
          </Button>
        </div>
      ) : null}
      <div id="stgStatus" />
      <ImageVoiceSettingsSection label={label} savePreference={savePreference} />
      {hasExternalProviders ? (
        <SettingsSection title={label('危险操作', 'Danger zone')} danger>
          <ClearProviderSettings label={label} disabled={providerConfig.saving} />
        </SettingsSection>
      ) : null}
    </div>
  );
}
