import styles from './settings.module.css';
import { useEffect, useState } from 'react';
import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Divider,
  Group,
  Modal,
  Select,
  Stack,
  Text,
  TextInput,
  Tooltip,
} from '@mantine/core';
import {
  CheckCircle2,
  CircleAlert,
  Image as ImageIcon,
  KeyRound,
  Mic,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { useLanguage } from '../../lib/language';
import { ProviderEditorModal } from './ProviderEditorModal';
import { ProviderMark } from '../../ui/ProviderMark';
import { MutationStatus, QueryBoundary, SettingsSection } from './SettingsShared';
import {
  useAccountQuery,
  useApiKeysQuery,
  useDeleteApiKeyMutation,
  usePatchPreferencesMutation,
  useUpdateApiKeyMutation,
} from './settings.queries';
import { preferenceString, readErrorMessage } from './settings.utils';
import type { ApiKeyRow, ProviderCapabilities } from './settings.types';

function CapabilityBadges({
  capabilities,
}: {
  capabilities: ProviderCapabilities | null | undefined;
}) {
  const t = useLanguage();
  if (!capabilities) return null;
  return (
    <Group gap={4}>
      {capabilities.isReasoning ? (
        <Badge size="xs" variant="light" color="gray">
          {t({ en: 'Reasoning', zh: '推理' })}
        </Badge>
      ) : null}
      {capabilities.supportsEffort ? (
        <Badge size="xs" variant="light" color="gray">
          {t({ en: 'Adjustable effort', zh: '思考强度' })}
        </Badge>
      ) : null}
      {capabilities.supportsInstant ? (
        <Badge size="xs" variant="light" color="gray">
          {t({ en: 'Instant', zh: '即时回答' })}
        </Badge>
      ) : null}
    </Group>
  );
}

export function ModelsSettingsSection() {
  const t = useLanguage();
  const account = useAccountQuery();
  const keysQuery = useApiKeysQuery();
  const updateKey = useUpdateApiKeyMutation();
  const deleteKey = useDeleteApiKeyMutation();
  const patchPreferences = usePatchPreferencesMutation();
  const [editor, setEditor] = useState<{
    mode: 'create' | 'edit';
    provider: ApiKeyRow | null;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ApiKeyRow | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [imageModel, setImageModel] = useState('');
  const [imageInitialized, setImageInitialized] = useState(false);
  const [imageNotice, setImageNotice] = useState<string | null>(null);

  const preferences = account.data?.user.preferences;
  const providers = keysQuery.data?.providers ?? [];
  const presets = keysQuery.data?.presets ?? [];
  const activeProvider = providers.find((provider) => provider.isActive) ?? null;

  useEffect(() => {
    if (!account.data || imageInitialized) return;
    setImageModel(preferenceString(account.data.user.preferences, 'imageModel', ''));
    setImageInitialized(true);
  }, [account.data, imageInitialized]);

  const closeEditor = () => setEditor(null);

  const activate = (provider: ApiKeyRow) => {
    setActionError(null);
    updateKey.mutate(
      { id: provider.id, patch: { isActive: true } },
      {
        onError: (error) =>
          setActionError(
            readErrorMessage(
              error,
              t({
                en: 'Could not activate this provider.',
                zh: '未能启用此服务商。',
              }),
            ),
          ),
      },
    );
  };

  const useBuiltIn = () => {
    if (!activeProvider) return;
    setActionError(null);
    updateKey.mutate(
      { id: activeProvider.id, patch: { isActive: false } },
      {
        onError: (error) =>
          setActionError(
            readErrorMessage(
              error,
              t({
                en: 'Could not switch to the built-in model.',
                zh: '未能切换到内置模型。',
              }),
            ),
          ),
      },
    );
  };

  const removeProvider = async () => {
    if (!confirmDelete) return;
    setActionError(null);
    try {
      await deleteKey.mutateAsync(confirmDelete.id);
      setConfirmDelete(null);
    } catch (error) {
      setActionError(
        readErrorMessage(
          error,
          t({
            en: 'Could not delete this provider.',
            zh: '未能删除此服务商。',
          }),
        ),
      );
    }
  };

  const clearProviders = async () => {
    setClearing(true);
    setActionError(null);
    try {
      await Promise.all(providers.map((provider) => deleteKey.mutateAsync(provider.id)));
      setConfirmClear(false);
    } catch (error) {
      setActionError(
        readErrorMessage(
          error,
          t({
            en: 'Some providers could not be deleted.',
            zh: '部分服务商未能删除。',
          }),
        ),
      );
    } finally {
      setClearing(false);
    }
  };

  const saveImageModel = () => {
    setImageNotice(null);
    patchPreferences.mutate(
      { imageModel: imageModel.trim() },
      {
        onError: (error) =>
          setImageNotice(
            readErrorMessage(
              error,
              t({
                en: 'Could not save the image model.',
                zh: '未能保存图片模型。',
              }),
            ),
          ),
      },
    );
  };

  const providerName = (provider: ApiKeyRow) =>
    presets.find((preset) => preset.id === provider.providerId)?.label ??
    provider.providerId ??
    t({ en: 'Unknown provider', zh: '未知服务商' });

  return (
    <Stack gap="md">
      <SettingsSection
        title={t({ en: 'Active model', zh: '当前模型' })}
        description={t({
          en: 'The provider used for chat. Only the stored key prefix is ever shown; full keys never return from the server.',
          zh: '用于对话的服务商。页面只显示已保存密钥的前缀，服务器不会返回完整密钥。',
        })}
        action={
          activeProvider ? (
            <Button size="xs" variant="light" onClick={useBuiltIn}>
              {t({ en: 'Use built-in model', zh: '使用内置模型' })}
            </Button>
          ) : null
        }
      >
        <QueryBoundary
          loading={keysQuery.isPending}
          error={keysQuery.error}
          onRetry={() => void keysQuery.refetch()}
          loadingLabel={t({ en: 'Loading model providers', zh: '正在加载模型服务商' })}
        >
          {activeProvider ? (
            <Stack gap="xs">
              <Group>
                <ProviderMark providerId={activeProvider.providerId} size={20} />
                <div style={{ flex: 1 }}>
                  <Text fw={600}>
                    {activeProvider.label && activeProvider.label !== 'Default'
                      ? activeProvider.label
                      : activeProvider.model}
                  </Text>
                  <Text size="sm" c="dimmed">
                    {providerName(activeProvider)}
                    {activeProvider.model ? ` · ${activeProvider.model}` : ''}
                  </Text>
                </div>
                {activeProvider.isMultimodal ? (
                  <Badge size="sm" color="teal" variant="light">
                    {t({ en: 'Vision', zh: '视觉' })}
                  </Badge>
                ) : null}
              </Group>
              <CapabilityBadges capabilities={activeProvider.capabilities} />
              <Text size="xs" c="dimmed">
                {t({ en: 'Key hint: ', zh: '密钥提示：' })}
                <code>{activeProvider.keyHint || '—'}…</code>
              </Text>
            </Stack>
          ) : (
            <Stack gap="xs">
              <Group>
                <ProviderMark size={20} />
                <div>
                  <Text fw={600}>{t({ en: 'Built-in model', zh: '内置模型' })}</Text>
                  <Text size="sm" c="dimmed">
                    {t({
                      en: 'No personal provider is active. Chats use the built-in model.',
                      zh: '当前没有启用的个人服务商，对话使用内置模型。',
                    })}
                  </Text>
                </div>
              </Group>
              <CapabilityBadges capabilities={keysQuery.data?.builtInCapabilities} />
            </Stack>
          )}
        </QueryBoundary>
      </SettingsSection>

      <SettingsSection
        title={t({ en: 'Model providers', zh: '模型服务商' })}
        description={t({
          en: 'Add a supported provider with your own API key. Adding one makes it the active provider.',
          zh: '使用自己的 API 密钥添加受支持的服务商；添加后会立即成为当前服务商。',
        })}
        action={
          <Button
            size="xs"
            leftSection={<Plus size={14} />}
            disabled={!presets.length}
            onClick={() => setEditor({ mode: 'create', provider: null })}
          >
            {t({ en: 'Add provider', zh: '添加服务商' })}
          </Button>
        }
      >
        <Stack gap="md">
          {actionError ? (
            <Alert color="red" variant="light" icon={<CircleAlert size={18} />}>
              {actionError}
            </Alert>
          ) : null}

          <QueryBoundary
            loading={keysQuery.isPending}
            error={keysQuery.error}
            onRetry={() => void keysQuery.refetch()}
            loadingLabel={t({ en: 'Loading model providers', zh: '正在加载模型服务商' })}
          >
            {providers.length === 0 ? (
              <Text size="sm" c="dimmed">
                {t({
                  en: 'No personal providers saved. The built-in model stays available.',
                  zh: '还没有保存个人服务商；内置模型仍然可用。',
                })}
              </Text>
            ) : (
              <Stack gap="xs">
                {providers.map((provider) => (
                  <Group
                    key={provider.id}
                    justify="space-between"
                    align="flex-start"
                    wrap="nowrap"
                    className={styles.record}
                  >
                    <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
                      <Group gap="xs">
                        <ProviderMark providerId={provider.providerId} size={18} />
                        <Text fw={600}>
                          {provider.label && provider.label !== 'Default'
                            ? provider.label
                            : provider.model}
                        </Text>
                        {provider.isActive ? (
                          <Badge size="xs" color="teal" leftSection={<CheckCircle2 size={10} />}>
                            {t({ en: 'Active', zh: '当前' })}
                          </Badge>
                        ) : null}
                        {provider.isMultimodal ? (
                          <Badge size="xs" variant="light" color="gray">
                            {t({ en: 'Vision', zh: '视觉' })}
                          </Badge>
                        ) : null}
                        {!provider.hasKey ? (
                          <Badge size="xs" variant="light" color="red">
                            {t({ en: 'No key', zh: '无密钥' })}
                          </Badge>
                        ) : null}
                      </Group>
                      <Text size="sm" c="dimmed">
                        {providerName(provider)}
                        {provider.model ? ` · ${provider.model}` : ''}
                      </Text>
                      <Text size="xs" c="dimmed">
                        <KeyRound size={11} style={{ verticalAlign: -1, marginRight: 4 }} />
                        {provider.keyHint || '—'}…
                      </Text>
                    </Stack>
                    <Group gap={4} wrap="nowrap">
                      {!provider.isActive ? (
                        <Tooltip label={t({ en: 'Use this provider', zh: '使用此服务商' })}>
                          <ActionIcon
                            variant="subtle"
                            aria-label={t({ en: 'Use this provider', zh: '使用此服务商' })}
                            onClick={() => activate(provider)}
                          >
                            <CheckCircle2 size={16} />
                          </ActionIcon>
                        </Tooltip>
                      ) : null}
                      <Tooltip label={t({ en: 'Edit provider', zh: '编辑服务商' })}>
                        <ActionIcon
                          variant="subtle"
                          aria-label={t({ en: 'Edit provider', zh: '编辑服务商' })}
                          onClick={() => setEditor({ mode: 'edit', provider })}
                        >
                          <Pencil size={16} />
                        </ActionIcon>
                      </Tooltip>
                      <Tooltip label={t({ en: 'Delete provider', zh: '删除服务商' })}>
                        <ActionIcon
                          variant="subtle"
                          color="red"
                          aria-label={t({ en: 'Delete provider', zh: '删除服务商' })}
                          onClick={() => setConfirmDelete(provider)}
                        >
                          <Trash2 size={16} />
                        </ActionIcon>
                      </Tooltip>
                    </Group>
                  </Group>
                ))}
              </Stack>
            )}
          </QueryBoundary>

          {providers.length > 0 ? (
            <>
              <Divider />
              <Group justify="space-between">
                <Text size="xs" c="dimmed">
                  {t({
                    en: 'Removing every provider falls back to the built-in model.',
                    zh: '删除全部服务商后会回退到内置模型。',
                  })}
                </Text>
                <Button
                  size="xs"
                  color="red"
                  variant="subtle"
                  onClick={() => setConfirmClear(true)}
                >
                  {t({ en: 'Clear API settings', zh: '清除 API 设置' })}
                </Button>
              </Group>
            </>
          ) : null}
        </Stack>
      </SettingsSection>

      <SettingsSection
        title={t({ en: 'Image & voice', zh: '图片与语音' })}
        description={t({
          en: 'These preferences are stored on your account and used by image and speech features.',
          zh: '这些偏好保存在账户中，供图片和语音功能使用。',
        })}
      >
        <QueryBoundary
          loading={account.isPending}
          error={account.error}
          onRetry={() => void account.refetch()}
          loadingLabel={t({
            en: 'Loading image and voice preferences',
            zh: '正在加载图片与语音偏好',
          })}
        >
          {account.data ? (
            <Stack gap="md">
              <Group align="flex-end" wrap="nowrap">
                <TextInput
                  label={t({ en: 'Image model', zh: '图片模型' })}
                  description={t({
                    en: 'The model ID supported by the image provider.',
                    zh: '图片服务支持的模型 ID。',
                  })}
                  leftSection={<ImageIcon size={16} />}
                  placeholder="gpt-image-1"
                  value={imageModel}
                  style={{ flex: 1 }}
                  onChange={(event) => setImageModel(event.currentTarget.value)}
                />
                <Button
                  variant="light"
                  loading={patchPreferences.isPending}
                  onClick={saveImageModel}
                >
                  {t({ en: 'Save', zh: '保存' })}
                </Button>
              </Group>
              {imageNotice ? (
                <Text size="sm" c="red">
                  {imageNotice}
                </Text>
              ) : null}
              <Select
                label={t({ en: 'Recognition language', zh: '识别语言' })}
                description={t({
                  en: 'Used by voice input.',
                  zh: '用于语音输入。',
                })}
                leftSection={<Mic size={16} />}
                value={preferenceString(preferences, 'voiceLanguage', 'auto')}
                data={[
                  { value: 'auto', label: t({ en: 'Automatic', zh: '自动' }) },
                  { value: 'zh-CN', label: '中文' },
                  { value: 'en-US', label: 'English' },
                ]}
                allowDeselect={false}
                onChange={(value) =>
                  patchPreferences.mutate({
                    voiceLanguage: (value ?? 'auto') as 'auto' | 'zh-CN' | 'en-US',
                  })
                }
              />
              <MutationStatus
                isPending={patchPreferences.isPending}
                isError={patchPreferences.isError}
                isSuccess={patchPreferences.isSuccess}
                error={patchPreferences.error}
                savedLabel={t({
                  en: 'Image and voice preference saved.',
                  zh: '图片与语音偏好已保存。',
                })}
              />
            </Stack>
          ) : (
            <Text size="sm" c="dimmed">
              {t({
                en: 'Sign in to save image and voice preferences.',
                zh: '登录后可保存图片与语音偏好。',
              })}
            </Text>
          )}
        </QueryBoundary>
      </SettingsSection>

      <ProviderEditorModal
        opened={editor !== null}
        mode={editor?.mode ?? 'create'}
        provider={editor?.provider ?? null}
        presets={presets}
        onClose={closeEditor}
      />

      <Modal
        opened={confirmDelete !== null}
        onClose={() => setConfirmDelete(null)}
        title={t({ en: 'Delete provider?', zh: '删除服务商？' })}
        centered
      >
        <Stack gap="md">
          <Text size="sm">
            {t({
              en: 'This removes the saved provider and its API key from your account.',
              zh: '这会从账户中删除该服务商及其 API 密钥。',
            })}
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setConfirmDelete(null)}>
              {t({ en: 'Cancel', zh: '取消' })}
            </Button>
            <Button color="red" loading={deleteKey.isPending} onClick={() => void removeProvider()}>
              {t({ en: 'Delete', zh: '删除' })}
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal
        opened={confirmClear}
        onClose={() => setConfirmClear(false)}
        title={t({ en: 'Clear API settings?', zh: '清除 API 设置？' })}
        centered
      >
        <Stack gap="md">
          <Text size="sm">
            {t({
              en: 'Every personal provider and saved API key will be deleted. The built-in model stays available.',
              zh: '所有个人服务商及已保存的 API 密钥都会被删除；内置模型仍然可用。',
            })}
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setConfirmClear(false)}>
              {t({ en: 'Cancel', zh: '取消' })}
            </Button>
            <Button color="red" loading={clearing} onClick={() => void clearProviders()}>
              {t({ en: 'Clear API settings', zh: '清除 API 设置' })}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}
