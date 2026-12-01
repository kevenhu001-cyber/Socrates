import { Switch } from '../ui/v3/switch';
import { SettingsRow } from '../layout/SettingsRow';
import { SettingsPaneHeader } from './SettingsPaneHeader';
import { SettingsSection } from './SettingsSection';
import { settingsGroupLabel } from './settingsNavigation';
import { useProviderListState } from './useProviderListState';
import { useProviderConfigStore } from '../../config/providerConfig.store';
import { toggleExternalApi } from './settings.service';
import { ModelsProviderSection } from './ModelsProviderSection';
import { ImageVoiceSettingsSection } from './ModelsPreferenceSections';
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
  return (
    <div className="settings-pane" hidden={hidden}>
      <SettingsPaneHeader
        title={label('模型与语音', 'Models & voice')}
        eyebrow={settingsGroupLabel('models', label)}
        description={label(
          '配置对话和图片模型。语音输入使用浏览器麦克风。',
          'Configure chat and image models. Voice input uses your browser microphone.',
        )}
      />
      <SettingsSection
        title={label('连接方式', 'Connection')}
        description={label(
          '选择 Socrates 是否可以使用你自己的 API 凭据。',
          'Choose whether Socrates may use your own API credentials.',
        )}
      >
        <SettingsRow
          labelId="stgToggle"
          htmlFor={TRACK_ID}
          label={label('使用外部 API', 'Use External API')}
          className="settings-choice settings-choice--switch"
          control={
            <Switch
              id={TRACK_ID}
              aria-labelledby="stgToggle"
              checked={externalApiOn}
              onCheckedChange={toggleExternalApi}
            />
          }
        />
      </SettingsSection>
      <ModelsProviderSection
        externalApiOn={externalApiOn}
        language={language}
        providers={providers}
        providerErrors={providerConfig.errors}
        providerState={providerState}
        label={label}
        saving={providerConfig.saving}
        onSave={providerState.saveProviders}
      />
      <div id="stgStatus" />
      <ImageVoiceSettingsSection label={label} savePreference={savePreference} />
    </div>
  );
}
