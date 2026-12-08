import { useState } from 'react';
import {
  Alert,
  Button,
  Group,
  Modal,
  PasswordInput,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
} from '@mantine/core';
import { CircleAlert, KeyRound } from 'lucide-react';
import { useLanguage } from '../../lib/language';
import { useCreateApiKeyMutation, useUpdateApiKeyMutation } from './settings.queries';
import { readErrorMessage } from './settings.utils';
import type {
  ApiKeyCreateInput,
  ApiKeyRow,
  ApiKeyUpdateInput,
  InstantEncoding,
  ProviderPreset,
} from './settings.types';

const INSTANT_ENCODINGS: ReadonlyArray<{ value: string; label: string }> = [
  { value: '', label: 'Provider default' },
  { value: 'reasoning_effort_none', label: 'reasoning_effort_none' },
  { value: 'thinking_disabled', label: 'thinking_disabled' },
  { value: 'enable_thinking_false', label: 'enable_thinking_false' },
  { value: 'chat_template_kwargs', label: 'chat_template_kwargs' },
];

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
  const [presetId, setPresetId] = useState(() => provider?.providerId ?? presets[0]?.id ?? '');
  const [label, setLabel] = useState(() => provider?.label ?? '');
  const [model, setModel] = useState(() => provider?.model ?? '');
  const [key, setKey] = useState('');
  const [isMultimodal, setIsMultimodal] = useState(() => provider?.isMultimodal ?? false);
  const [isActive, setIsActive] = useState(() => provider?.isActive ?? true);
  const [instantEncoding, setInstantEncoding] = useState(() => provider?.instantEncoding ?? '');
  const [formError, setFormError] = useState<string | null>(null);

  const mutation = mode === 'create' ? createKey : updateKey;
  const pending = mutation.isPending;

  const submit = async () => {
    setFormError(null);
    const trimmedModel = model.trim();
    if (!trimmedModel) {
      setFormError(t({ en: 'Enter the model ID.', zh: '请输入模型 ID。' }));
      return;
    }
    if (mode === 'create' && (!presetId || !key.trim())) {
      setFormError(
        t({
          en: 'Choose a provider and enter its API key.',
          zh: '请选择服务商并输入 API 密钥。',
        }),
      );
      return;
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
      <Stack gap="md">
        {mode === 'create' ? (
          <Select
            label={t({ en: 'Provider', zh: '服务商' })}
            description={t({
              en: 'Only supported provider presets are accepted; custom base URLs are not allowed.',
              zh: '仅支持列表中的服务商预设，不接受自定义基础地址。',
            })}
            data={presets.map((preset) => ({ value: preset.id, label: preset.label }))}
            value={presetId}
            onChange={(value) => setPresetId(value ?? '')}
            allowDeselect={false}
            required
            searchable
          />
        ) : provider ? (
          <Stack gap={4}>
            <Text size="sm" fw={600}>
              {t({ en: 'Provider', zh: '服务商' })}
            </Text>
            <Text size="sm" c="dimmed">
              {provider.url ||
                provider.providerId ||
                t({ en: 'Unknown provider', zh: '未知服务商' })}
            </Text>
          </Stack>
        ) : null}

        <TextInput
          label={t({ en: 'Label', zh: '名称' })}
          description={t({
            en: 'A name for this connection. The server falls back to the provider name.',
            zh: '用于识别此连接；留空时使用服务商名称。',
          })}
          placeholder={t({ en: 'My provider', zh: '我的服务商' })}
          value={label}
          maxLength={120}
          onChange={(event) => setLabel(event.currentTarget.value)}
        />

        <TextInput
          label={t({ en: 'Model ID', zh: '模型 ID' })}
          placeholder="model-id"
          value={model}
          required
          onChange={(event) => setModel(event.currentTarget.value)}
        />

        <PasswordInput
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
          leftSection={<KeyRound size={16} />}
          value={key}
          autoComplete="new-password"
          required={mode === 'create'}
          onChange={(event) => setKey(event.currentTarget.value)}
        />

        {mode === 'edit' && provider ? (
          <Text size="xs" c="dimmed">
            {t({ en: 'Stored key hint: ', zh: '已保存密钥提示：' })}
            <code>{provider.keyHint || '—'}…</code>
          </Text>
        ) : null}

        <Switch
          label={t({ en: 'Vision capable', zh: '支持视觉输入' })}
          description={t({
            en: 'Only enable this when the selected model accepts image input.',
            zh: '仅当所选模型支持图片输入时启用。',
          })}
          checked={isMultimodal}
          onChange={(event) => setIsMultimodal(event.currentTarget.checked)}
        />

        {mode === 'edit' ? (
          <Switch
            label={t({ en: 'Use this provider', zh: '使用此服务商' })}
            description={t({
              en: 'Turning this off falls back to the built-in model or another saved active provider.',
              zh: '关闭后会回退到内置模型或其他已保存的启用服务商。',
            })}
            checked={isActive}
            onChange={(event) => setIsActive(event.currentTarget.checked)}
          />
        ) : null}

        <Select
          label={t({ en: 'Instant-answer encoding', zh: '即时回答编码' })}
          description={t({
            en: 'Optional override for how this provider represents "no thinking". Leave the default to use the capability registry.',
            zh: '可选：指定此服务商如何表示“不思考”。留空使用能力注册表的默认值。',
          })}
          data={INSTANT_ENCODINGS.map((option) => ({
            value: option.value,
            label:
              option.value === '' ? t({ en: 'Provider default', zh: '服务商默认' }) : option.label,
          }))}
          value={instantEncoding}
          onChange={(value) => setInstantEncoding(value ?? '')}
          allowDeselect={false}
        />

        {formError ? (
          <Alert color="red" variant="light" icon={<CircleAlert size={18} />}>
            {formError}
          </Alert>
        ) : null}

        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={pending}>
            {t({ en: 'Cancel', zh: '取消' })}
          </Button>
          <Button type="submit" loading={pending}>
            {mode === 'create'
              ? t({ en: 'Add provider', zh: '添加服务商' })
              : t({ en: 'Save provider', zh: '保存服务商' })}
          </Button>
        </Group>
      </Stack>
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
