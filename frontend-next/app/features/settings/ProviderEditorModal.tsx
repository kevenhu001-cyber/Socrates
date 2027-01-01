import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';
import { Typography } from '@heroui/react/typography';
import { useState } from 'react';

import { PasswordInput, Input } from '../../ui/Fields';
import { Select } from '../../ui/Select';
import { Alert } from '../../ui/Alert';

import { Switch } from '../../ui/ChoiceControls';
import { Modal } from '../../ui/Modal';

import { ChevronDownIcon, KeyIcon, LinkIcon } from '../../ui/icons';

import { PreferenceRow } from './SettingsShared';
import styles from './settings.module.css';
import { useLanguage } from '../../lib/language';
import { useCreateApiKeyMutation, useUpdateApiKeyMutation } from './settings.queries';
import { readErrorMessage } from './settings.utils';
import { ProviderMark } from '../../ui/ProviderMark';
import type {
  ApiKeyCreateInput,
  ApiKeyRow,
  ApiKeyUpdateInput,
  InstantEncoding,
  ProviderPreset,
} from './settings.types';

const CUSTOM_VALUE = 'custom';

const INSTANT_ENCODINGS: ReadonlyArray<{ value: string; label: string }> = [
  { value: '', label: 'Provider default' },
  { value: 'reasoning_effort_none', label: 'reasoning_effort_none' },
  { value: 'thinking_disabled', label: 'thinking_disabled' },
  { value: 'enable_thinking_false', label: 'enable_thinking_false' },
  { value: 'chat_template_kwargs', label: 'chat_template_kwargs' },
];

/* Common model IDs offered as suggestions only — the input stays free-form so
   new or custom model names always remain usable. */
const MODEL_SUGGESTIONS: Record<string, readonly string[]> = {
  openai: ['gpt-5', 'gpt-5-mini', 'gpt-4.1', 'gpt-4.1-mini', 'o3'],
  deepseek: ['deepseek-chat', 'deepseek-reasoner'],
  openrouter: ['openai/gpt-4o-mini', 'anthropic/claude-sonnet-4', 'google/gemini-2.5-flash'],
  gemini: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash'],
  groq: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
  mistral: ['mistral-large-latest', 'mistral-small-latest'],
  xai: ['grok-4', 'grok-3-mini'],
  qwen: ['qwen-max', 'qwen-plus', 'qwen-turbo'],
  'qwen-intl': ['qwen-max', 'qwen-plus', 'qwen-turbo'],
  kimi: ['moonshot-v1-32k', 'moonshot-v1-128k'],
  'kimi-intl': ['moonshot-v1-32k', 'moonshot-v1-128k'],
  siliconflow: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-72B-Instruct'],
  'siliconflow-intl': ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-72B-Instruct'],
  zai: ['glm-4.5', 'glm-4.5-flash'],
  minimax: ['MiniMax-M1', 'MiniMax-Text-01'],
  'minimax-intl': ['MiniMax-M1', 'MiniMax-Text-01'],
  together: ['meta-llama/Llama-3.3-70B-Instruct-Turbo', 'deepseek-ai/DeepSeek-R1'],
  fireworks: ['accounts/fireworks/models/llama-v3p1-70b-instruct'],
  cerebras: ['llama-3.3-70b', 'llama-3.1-8b'],
};

function ProviderEditorForm({
  mode,
  provider,
  presets,
  onClose,
}: {
  mode: 'create' | 'edit';
  provider: ApiKeyRow | null;
  presets: ProviderPreset[];
  onClose: () => void;
}) {
  const t = useLanguage();
  const createKey = useCreateApiKeyMutation();
  const updateKey = useUpdateApiKeyMutation();
  const [presetId, setPresetId] = useState(
    () => provider?.providerId ?? presets[0]?.id ?? CUSTOM_VALUE,
  );
  const [baseUrl, setBaseUrl] = useState(() =>
    provider?.providerId === CUSTOM_VALUE ? provider.url : '',
  );
  const [label, setLabel] = useState(() => provider?.label ?? '');
  const [model, setModel] = useState(() => provider?.model ?? '');
  const [key, setKey] = useState('');
  const [isMultimodal, setIsMultimodal] = useState(() => provider?.isMultimodal ?? false);
  const [isActive, setIsActive] = useState(() => provider?.isActive ?? true);
  const [instantEncoding, setInstantEncoding] = useState(() => provider?.instantEncoding ?? '');
  const [formError, setFormError] = useState<string | null>(null);

  const mutation = mode === 'create' ? createKey : updateKey;
  const pending = mutation.isPending;
  const isCustom = presetId === CUSTOM_VALUE;
  const modelSuggestions = MODEL_SUGGESTIONS[presetId] ?? [];

  const submit = async () => {
    setFormError(null);
    const trimmedModel = model.trim();
    if (!trimmedModel) {
      setFormError(t({ en: 'Enter the model ID.', zh: '请输入模型 ID。' }));
      return;
    }
    if (mode === 'create') {
      if (!presetId || !key.trim()) {
        setFormError(
          t({
            en: 'Choose a provider and enter its API key.',
            zh: '请选择服务商并输入 API 密钥。',
          }),
        );
        return;
      }
      if (isCustom && !/^https:\/\/.+/.test(baseUrl.trim())) {
        setFormError(
          t({
            en: 'Enter the base URL of the endpoint, starting with https://',
            zh: '请输入以 https:// 开头的接口地址。',
          }),
        );
        return;
      }
    }

    try {
      if (mode === 'create') {
        const input: ApiKeyCreateInput = {
          providerId: presetId,
          label: label.trim(),
          model: trimmedModel,
          key: key.trim(),
          isMultimodal,
          instantEncoding: (instantEncoding || null) as InstantEncoding | null,
        };
        if (isCustom) input.url = baseUrl.trim();
        await createKey.mutateAsync(input);
      } else if (provider) {
        const patch: ApiKeyUpdateInput = {
          label: label.trim(),
          model: trimmedModel,
          isActive,
          isMultimodal,
          instantEncoding: (instantEncoding || null) as InstantEncoding | null,
        };
        if (key.trim()) patch.key = key.trim();
        await updateKey.mutateAsync({ id: provider.id, patch });
      }
      onClose();
    } catch (error) {
      setFormError(
        readErrorMessage(
          error,
          t({ en: 'Could not save this provider.', zh: '未能保存此服务商。' }),
        ),
      );
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="flex flex-col" style={{ gap: '1rem' }}>
        {mode === 'create' ? (
          <>
            <Select
              variant="filled"
              label={t({ en: 'Provider', zh: '服务商' })}
              data={[
                ...presets.map((preset) => ({ value: preset.id, label: preset.label })),
                {
                  value: CUSTOM_VALUE,
                  label: t({ en: 'Custom (OpenAI-compatible)', zh: '自定义（OpenAI 兼容）' }),
                },
              ]}
              leftSection={<ProviderMark providerId={presetId} />}
              renderOption={({ option }) => (
                <div className="flex items-center" style={{ gap: '0.75rem', flexWrap: 'nowrap' }}>
                  <ProviderMark providerId={option.value === CUSTOM_VALUE ? null : option.value} />
                  {option.label}
                </div>
              )}
              value={presetId}
              onChange={(value) => setPresetId(value ?? '')}
              allowDeselect={false}
              required
              searchable
            />
            {isCustom ? (
              <div className={styles.field}>
                <label htmlFor="provider-base-url">{t({ en: 'Base URL', zh: '接口地址' })}</label>
                <Input
                  id="provider-base-url"
                  variant="soft"
                  startAdornment={<LinkIcon size={15} />}
                  placeholder="https://your-endpoint.example.com/v1"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  value={baseUrl}
                  required
                  onChange={(event) => setBaseUrl(event.currentTarget.value)}
                />
                <Typography.Paragraph size="xs" color="muted">
                  {t({
                    en: 'Any public endpoint that speaks the OpenAI chat completions API.',
                    zh: '任何兼容 OpenAI 对话接口的公开服务地址。',
                  })}
                </Typography.Paragraph>
              </div>
            ) : null}
          </>
        ) : provider ? (
          <div className="flex flex-col" style={{ gap: 4 }}>
            <Typography.Paragraph size="sm" style={{ fontWeight: 600 }}>
              {t({ en: 'Provider', zh: '服务商' })}
            </Typography.Paragraph>
            <Typography.Paragraph
              size="sm"
              color="muted"
              style={{ ...{ overflowWrap: 'anywhere' } }}
            >
              {provider.url ||
                provider.providerId ||
                t({ en: 'Unknown provider', zh: '未知服务商' })}
            </Typography.Paragraph>
          </div>
        ) : null}

        <PasswordInput
          variant="filled"
          label={t({ en: 'API key', zh: 'API 密钥' })}
          description={
            mode === 'edit'
              ? t({
                  en: 'Leave blank to keep the current key. A new key replaces it.',
                  zh: '留空则保留当前密钥；填写后会替换。',
                })
              : t({
                  en: 'Sent once to the server and stored encrypted. It is never returned to this page.',
                  zh: '密钥仅发送一次并由服务器加密保存，不会返回到此页面。',
                })
          }
          placeholder={mode === 'edit' ? '••••••••' : t({ en: 'Paste the key', zh: '粘贴密钥' })}
          leftSection={<KeyIcon size={16} />}
          value={key}
          autoComplete="new-password"
          required={mode === 'create'}
          onChange={(event) => setKey(event.currentTarget.value)}
        />

        {mode === 'edit' && provider ? (
          <Typography.Paragraph size="xs" color="muted">
            {t({ en: 'Stored key hint: ', zh: '已保存密钥提示：' })}
            <code>{provider.keyHint || '—'}…</code>
          </Typography.Paragraph>
        ) : null}

        <div className={styles.field}>
          <label htmlFor="provider-model-id">{t({ en: 'Model ID', zh: '模型 ID' })}</label>
          <Input
            id="provider-model-id"
            variant="soft"
            list="provider-model-suggestions"
            placeholder="model-id"
            value={model}
            required
            onChange={(event) => setModel(event.currentTarget.value)}
          />
          {modelSuggestions.length > 0 ? (
            <datalist id="provider-model-suggestions">
              {modelSuggestions.map((suggestion) => (
                <option key={suggestion} value={suggestion} />
              ))}
            </datalist>
          ) : null}
        </div>

        {mode === 'edit' && (
          <PreferenceRow
            htmlFor="provider-active"
            title={t({ en: 'Use this provider', zh: '使用此服务商' })}
            description={t({ en: 'Use this connection for chat.', zh: '在对话中使用这个连接。' })}
          >
            <Switch id="provider-active" checked={isActive} onCheckedChange={setIsActive} />
          </PreferenceRow>
        )}

        <details className={styles.advanced}>
          <summary>
            {t({ en: 'Optional settings', zh: '可选设置' })}
            <ChevronDownIcon size={14} />
          </summary>
          <div className="flex flex-col" style={{ gap: '0.75rem' }}>
            <div className={styles.field}>
              <label htmlFor="provider-label">{t({ en: 'Connection name', zh: '连接名称' })}</label>
              <Input
                id="provider-label"
                variant="soft"
                maxLength={120}
                value={label}
                placeholder={t({ en: 'Defaults to the provider name', zh: '默认使用服务商名称' })}
                onChange={(event) => setLabel(event.currentTarget.value)}
              />
            </div>
            <PreferenceRow
              htmlFor="provider-vision"
              title={t({ en: 'Vision capable', zh: '支持视觉输入' })}
              description={t({
                en: 'Enable if this model accepts images.',
                zh: '模型支持图片输入时启用。',
              })}
            >
              <Switch
                id="provider-vision"
                checked={isMultimodal}
                onCheckedChange={setIsMultimodal}
              />
            </PreferenceRow>
            <Select
              variant="filled"
              label={t({ en: 'Instant-answer encoding', zh: '即时回答编码' })}
              description={t({
                en: 'Optional override for how this provider represents "no thinking". Leave the default to use the capability registry.',
                zh: '可选：指定此服务商如何表示“不思考”。留空使用能力注册表的默认值。',
              })}
              data={INSTANT_ENCODINGS.map((option) => ({
                value: option.value,
                label:
                  option.value === ''
                    ? t({ en: 'Provider default', zh: '服务商默认' })
                    : option.label,
              }))}
              value={instantEncoding}
              onChange={(value) => setInstantEncoding(value ?? '')}
              allowDeselect={false}
            />
          </div>
        </details>

        {formError ? <Alert color="danger" description={formError} /> : null}

        <div className="flex items-center flex-wrap gap-4" style={{ justifyContent: 'flex-end' }}>
          <HeroButton variant="ghost" onPress={onClose} isDisabled={pending}>
            {t({ en: 'Cancel', zh: '取消' })}
          </HeroButton>
          <HeroButton type="submit" isPending={pending}>
            {pending ? <HeroSpinner size="sm" color="current" /> : null}
            {mode === 'create'
              ? t({ en: 'Add provider', zh: '添加服务商' })
              : t({ en: 'Save provider', zh: '保存服务商' })}
          </HeroButton>
        </div>
      </div>
    </form>
  );
}

export function ProviderEditorModal({
  opened,
  mode,
  provider,
  presets,
  onClose,
}: {
  opened: boolean;
  mode: 'create' | 'edit';
  provider: ApiKeyRow | null;
  presets: ProviderPreset[];
  onClose: () => void;
}) {
  const t = useLanguage();
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={
        mode === 'create'
          ? t({ en: 'Add model provider', zh: '添加模型服务商' })
          : t({ en: 'Edit model provider', zh: '编辑模型服务商' })
      }
      size="lg"
      centered
    >
      {opened ? (
        <ProviderEditorForm
          key={`${mode}:${provider?.id ?? 'new'}`}
          mode={mode}
          provider={provider}
          presets={presets}
          onClose={onClose}
        />
      ) : null}
    </Modal>
  );
}
