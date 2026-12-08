import { Input as ShadcnInput } from '../ui/v3/input';
import { PreferenceSelect } from './PreferenceSelect';
import { Button } from '../ui/v3/button';
import { useState } from 'react';
import { getCurrentUser } from '../legacy/gateway.ts';
import { confirmClearSettings } from '../../ui/dangerConfirms.ts';
import type { SettingsLabel, SaveSettingsPreference } from './settings.types';
import { reportSwallow as reportEmptyCatch } from '../../util/reportSwallow.ts';
import { SettingsSection } from './SettingsSection';
import { SettingsRow } from '../layout/SettingsRow';
import { GroupRow } from '../ui/page/GroupRow';

const SAVE_BTN_ID = 'saveSettingsBtn';

function readPreference(localKey: string, preferenceKey: string, fallback: string): string {
  try {
    const localValue = localStorage.getItem(localKey);
    if (localValue !== null) return localValue;
  } catch (error) {
    reportEmptyCatch(error, 'empty catch: react/settings/ModelsPreferenceSections.tsx:read-local');
  }
  const preferences = getCurrentUser<{ preferences?: unknown }>()?.preferences;
  if (preferences && typeof preferences === 'object' && !Array.isArray(preferences)) {
    const value = (preferences as Record<string, unknown>)[preferenceKey];
    if (typeof value === 'string') return value;
  }
  return fallback;
}

export function ImageVoiceSettingsSection({
  label,
  savePreference,
}: {
  label: SettingsLabel;
  savePreference: SaveSettingsPreference;
}) {
  const [imageModel, setImageModel] = useState(() =>
    readPreference('socrates-image-model', 'imageModel', ''),
  );
  const [voiceLanguage, setVoiceLanguage] = useState(() =>
    readPreference('socrates-voice-language', 'voiceLanguage', 'auto'),
  );
  const updateImageModel = (value: string) => {
    setImageModel(value);
    try {
      localStorage.setItem('socrates-image-model', value);
    } catch (error) {
      reportEmptyCatch(error, 'empty catch: react/settings/ModelsPreferenceSections.tsx');
      // Private browsing can disable localStorage; preference sync remains available.
    }
  };
  const updateVoiceLanguage = (value: string) => {
    setVoiceLanguage(value);
    try {
      localStorage.setItem('socrates-voice-language', value);
    } catch (error) {
      reportEmptyCatch(error, 'empty catch: react/settings/ModelsPreferenceSections.tsx');
      // Private browsing can disable localStorage; preference sync remains available.
    }
    void savePreference({ voiceLanguage: value });
  };

  return (
    <SettingsSection title={label('图片与语音', 'Image & voice')}>
      <SettingsRow
        htmlFor="settings-image-model"
        label={label('图片模型', 'Image model')}
        description={label(
          '填写当前图片服务支持的模型 ID。',
          'Enter the model ID supported by your image provider.',
        )}
        className="settings-image-model-row"
        control={
          <div className="settings-inline-action">
            <ShadcnInput
              id="settings-image-model"
              value={imageModel}
              placeholder="gpt-image-1"
              onChange={(event) => updateImageModel(event.target.value)}
            />
            <Button
              variant="ghost"
              size="sm"
              type="button"
              aria-label={label('同步图片模型', 'Sync image model')}
              title={label('同步图片模型', 'Sync image model')}
              onClick={() => void savePreference({ imageModel })}
            >
              {label('同步', 'Sync')}
            </Button>
          </div>
        }
      />
      <PreferenceSelect
        id="settings-voice-language"
        label={label('识别语言', 'Recognition language')}
        value={voiceLanguage}
        options={[
          { value: 'auto', label: label('自动', 'Automatic') },
          { value: 'zh-CN', label: '中文' },
          { value: 'en-US', label: 'English' },
        ]}
        onValueChange={updateVoiceLanguage}
      />
    </SettingsSection>
  );
}

export function SettingsModelActions({
  label,
  saving,
  onSave,
  primary = false,
}: Readonly<{
  label: SettingsLabel;
  saving: boolean;
  onSave: () => void | Promise<void>;
  primary?: boolean;
}>) {
  return (
    <Button
      type="button"
      id={SAVE_BTN_ID}
      variant={primary ? 'default' : 'outline'}
      size="sm"
      loading={saving}
      onClick={() => void onSave()}
    >
      {saving ? label('正在保存…', 'Saving…') : label('保存服务商', 'Save providers')}
    </Button>
  );
}

export function ClearProviderSettings({
  label,
  disabled,
}: {
  label: SettingsLabel;
  disabled: boolean;
}) {
  return (
    <GroupRow
      className="settings-clear-api-row"
      title={label('重置服务商配置', 'Reset provider configuration')}
      description={label(
        '删除所有个人连接与保存的 API 密钥。',
        'Remove every personal connection and saved API key.',
      )}
      control={
        <Button
          variant="ghost"
          type="button"
          className="settings-clear-api settings-danger-text"
          id="clearSettingsBtn"
          disabled={disabled}
          onClick={confirmClearSettings}
        >
          {label('清除 API 设置', 'Clear API settings')}
        </Button>
      }
    />
  );
}
