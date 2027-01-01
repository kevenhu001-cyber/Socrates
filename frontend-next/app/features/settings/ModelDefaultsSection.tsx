import { Typography } from '@heroui/react/typography';

import { settingFields } from './settingFields';
import styles from './settings.module.css';
import { useLanguage } from '../../lib/language';
import { applyChatEffortPreference, isChatEffortPreference } from '../chat/models';
import {
  MutationStatus,
  PreferenceRow,
  PreferenceSegments,
  PreferenceSelect,
  QueryBoundary,
  SettingsSection,
} from './SettingsShared';
import { useAccountQuery, usePatchPreferencesMutation } from './settings.queries';
import type { DefaultEffort } from './settings.types';

const EFFORT_DESCRIPTIONS: Record<DefaultEffort, { en: string; zh: string }> = {
  auto: {
    en: 'Let the model choose its own thinking depth.',
    zh: '由模型根据问题自动决定思考深度。',
  },
  fast: {
    en: 'Skip extended thinking and prioritize speed.',
    zh: '跳过深度思考，优先快速回答。',
  },
  balanced: {
    en: 'Moderate reasoning for everyday questions.',
    zh: '适度推理，适合大多数日常问题。',
  },
  deep: {
    en: 'More reasoning for complex tasks.',
    zh: '更充分的推理，适合复杂问题。',
  },
};

const TEMPERATURE_OPTIONS = [
  { value: '0', label: { en: 'Precise', zh: '精确' } },
  { value: '0.3', label: { en: 'Steady', zh: '稳健' } },
  { value: '0.7', label: { en: 'Balanced', zh: '均衡' } },
  { value: '1', label: { en: 'Creative', zh: '创意' } },
] as const;

const TOKEN_OPTIONS = [
  { value: '0', label: { en: 'Automatic', zh: '自动' } },
  { value: '2048', label: { en: '2K tokens', zh: '2K tokens' } },
  { value: '4096', label: { en: '4K tokens', zh: '4K tokens' } },
  { value: '8192', label: { en: '8K tokens', zh: '8K tokens' } },
  { value: '16384', label: { en: '16K tokens', zh: '16K tokens' } },
] as const;

function normalizeEffort(value: unknown): DefaultEffort {
  return value === 'fast' || value === 'balanced' || value === 'deep' ? value : 'auto';
}

function normalizeTemperature(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '0.7';
  const match = TEMPERATURE_OPTIONS.find((option) => Number(option.value) === value);
  return match?.value ?? '0.7';
}

function normalizeTokens(value: unknown): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '0';
  return TOKEN_OPTIONS.some((option) => Number(option.value) === value) ? String(value) : '0';
}

export function ModelDefaultsSection() {
  const t = useLanguage();
  const account = useAccountQuery();
  const saveEffort = usePatchPreferencesMutation();
  const saveTemperature = usePatchPreferencesMutation();
  const saveTokens = usePatchPreferencesMutation();
  const preferences = account.data?.user.preferences;
  const savedEffort = normalizeEffort(preferences?.defaultEffort);
  const savedTemperature = normalizeTemperature(preferences?.chatTemperature);
  const savedTokens = normalizeTokens(preferences?.maxOutputTokens);
  const selectedEffort = EFFORT_DESCRIPTIONS[savedEffort];

  const changeEffort = (value: string) => {
    if (!isChatEffortPreference(value)) return;
    applyChatEffortPreference(value);
    saveEffort.mutate({ defaultEffort: value });
  };

  const changeTemperature = (value: string) => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return;
    saveTemperature.mutate({ chatTemperature: numeric });
  };

  const changeTokens = (value: string) => {
    const numeric = Number(value);
    if (!Number.isInteger(numeric) || numeric < 0) return;
    saveTokens.mutate({ maxOutputTokens: numeric });
  };

  return (
    <SettingsSection
      title={t(settingFields.responseDefaults.label)}
      description={t({
        en: 'Defaults applied to new replies. The composer can still override effort for a single conversation.',
        zh: '用于新回复的默认值；仍可在输入框中为单次对话调整思考强度。',
      })}
    >
      <QueryBoundary
        loading={account.isPending}
        error={account.error}
        onRetry={() => void account.refetch()}
        loadingLabel={t({ en: 'Loading response defaults', zh: '正在加载回答默认值' })}
      >
        {account.data ? (
          <div className={styles.preferenceGroup} data-slot="settings-preference-group">
            <PreferenceRow
              title={t(settingFields.defaultEffort.label)}
              htmlFor="settings-default-effort"
              description={t(selectedEffort)}
              feedback={
                <MutationStatus
                  {...saveEffort}
                  compact
                  savedLabel={t({ en: 'Default effort saved.', zh: '默认思考强度已保存。' })}
                  onRetry={() => {
                    if (saveEffort.variables) saveEffort.mutate(saveEffort.variables);
                  }}
                />
              }
            >
              <PreferenceSelect
                id="settings-default-effort"
                label={t(settingFields.defaultEffort.label)}
                value={savedEffort}
                options={[
                  { value: 'auto', label: t({ en: 'Automatic', zh: '自动' }) },
                  { value: 'fast', label: t({ en: 'Fast', zh: '快速' }) },
                  { value: 'balanced', label: t({ en: 'Balanced', zh: '均衡' }) },
                  { value: 'deep', label: t({ en: 'Deep', zh: '深入' }) },
                ]}
                onChange={changeEffort}
              />
            </PreferenceRow>
            <PreferenceRow
              title={t(settingFields.chatTemperature.label)}
              description={t({
                en: 'Higher values make answers more varied; lower values keep replies more focused and repeatable.',
                zh: '数值越高回答更多样，越低越聚焦、可复现。',
              })}
              feedback={
                <MutationStatus
                  {...saveTemperature}
                  compact
                  savedLabel={t({ en: 'Temperature saved.', zh: '回答温度已保存。' })}
                  onRetry={() => {
                    if (saveTemperature.variables)
                      saveTemperature.mutate(saveTemperature.variables);
                  }}
                />
              }
            >
              <PreferenceSegments
                label={t(settingFields.chatTemperature.label)}
                value={savedTemperature}
                options={TEMPERATURE_OPTIONS.map((option) => ({
                  value: option.value,
                  label: t(option.label),
                }))}
                onChange={changeTemperature}
              />
            </PreferenceRow>
            <PreferenceRow
              title={t(settingFields.maxOutputTokens.label)}
              htmlFor="settings-max-output-tokens"
              description={t({
                en: 'Caps the length of a single reply. Automatic leaves the limit to the model.',
                zh: '限制单条回复的最大长度；自动表示由模型决定。',
              })}
              feedback={
                <MutationStatus
                  {...saveTokens}
                  compact
                  savedLabel={t({ en: 'Reply length saved.', zh: '最大回复长度已保存。' })}
                  onRetry={() => {
                    if (saveTokens.variables) saveTokens.mutate(saveTokens.variables);
                  }}
                />
              }
            >
              <PreferenceSelect
                id="settings-max-output-tokens"
                label={t(settingFields.maxOutputTokens.label)}
                value={savedTokens}
                options={TOKEN_OPTIONS.map((option) => ({
                  value: option.value,
                  label: t(option.label),
                }))}
                onChange={changeTokens}
              />
            </PreferenceRow>
          </div>
        ) : (
          <Typography.Paragraph size="sm" color="muted">
            {t({
              en: 'Sign in to save response defaults to your account.',
              zh: '登录后可将回答默认值保存到账户。',
            })}
          </Typography.Paragraph>
        )}
      </QueryBoundary>
    </SettingsSection>
  );
}
