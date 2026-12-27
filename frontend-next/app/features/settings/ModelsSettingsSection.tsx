import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';
import { Typography } from '@heroui/react/typography';
import { settingFields } from './settingFields';
import styles from './settings.module.css';
import { useState } from 'react';

import { Button as SdkButton } from '@heroui/react/button';
import { Alert } from '../../ui/Alert';
import { Input } from '../../ui/Fields';
import { Modal } from '../../ui/Modal';

import { useLanguage } from '../../lib/language';
import { ProviderEditorModal } from './ProviderEditorModal';
import { ActionHint } from '../../ui/ActionHint';
import { IconButton } from '../../ui/IconButton';
import {
  CheckCircleIcon,
  ImageIcon,
  KeyIcon,
  PencilIcon,
  PlusIcon,
  TrashIcon,
} from '../../ui/icons';
import { ProviderMark } from '../../ui/ProviderMark';
import {
  MutationStatus,
  PreferenceRow,
  PreferenceSelect,
  QueryBoundary,
  SettingsSection,
} from './SettingsShared';
import {
  useAccountQuery,
  useApiKeysQuery,
  useDeleteApiKeyMutation,
  usePatchPreferencesMutation,
  useUpdateApiKeyMutation,
} from './settings.queries';
import { preferenceString, readErrorMessage } from './settings.utils';
import type { ApiKeyRow, ProviderCapabilities } from './settings.types';

export function ModelsSettingsSection() {
  const t = useLanguage();
  const account = useAccountQuery();
  const keysQuery = useApiKeysQuery();
  const updateKey = useUpdateApiKeyMutation();
  const deleteKey = useDeleteApiKeyMutation();
  const saveImage = usePatchPreferencesMutation();
  const saveVoice = usePatchPreferencesMutation();
  const [editor, setEditor] = useState<{
    mode: 'create' | 'edit';
    provider: ApiKeyRow | null;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ApiKeyRow | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [imageDraft, setImageDraft] = useState<string | null>(null);
  const preferences = account.data?.user.preferences;
  const savedImage = preferenceString(preferences, 'imageModel', '');
  const imageModel = imageDraft ?? savedImage;
  const imageDirty = imageModel.trim() !== savedImage;
  const currentImageSave = saveImage.variables?.imageModel === imageModel.trim();
  const imageSaved = currentImageSave && saveImage.isSuccess;
  const savedImageLabel = t({ en: 'Image model saved.', zh: '图片模型已保存。' });
  const voice = preferences?.voiceLanguage;
  const voiceLabel = t(settingFields.recognitionLanguage.label);
  const providers = keysQuery.data?.providers ?? [];
  const presets = keysQuery.data?.presets ?? [];
  const activeProvider = providers.find((provider) => provider.isActive) ?? null;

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

  const saveImageModel = () => {
    saveImage.mutate({ imageModel: imageModel.trim() }, { onSuccess: () => setImageDraft(null) });
  };

  const providerName = (provider: ApiKeyRow) =>
    provider.providerId === 'custom'
      ? provider.url || t({ en: 'Custom endpoint', zh: '自定义接口' })
      : (presets.find((preset) => preset.id === provider.providerId)?.label ??
        provider.providerId ??
        provider.url ??
        t({ en: 'Unknown provider', zh: '未知服务商' }));

  const capabilityLabels = (
    provider: ApiKeyRow | null | undefined,
    builtIn?: ProviderCapabilities | null,
  ) => {
    const capabilities = provider ? provider.capabilities : builtIn;
    return [
      provider?.isMultimodal ? t({ en: 'Vision', zh: '视觉' }) : null,
      capabilities?.isReasoning ? t({ en: 'Reasoning', zh: '推理' }) : null,
      capabilities?.supportsEffort ? t({ en: 'Adjustable effort', zh: '思考强度' }) : null,
      capabilities?.supportsInstant ? t({ en: 'Instant', zh: '即时回答' }) : null,
    ].filter((label): label is string => Boolean(label));
  };
  const activeCapabilities = capabilityLabels(activeProvider, keysQuery.data?.builtInCapabilities);

  return (
    <div
      className={['flex flex-col', styles.modelSettings].filter(Boolean).join(' ')}
      style={{ gap: '1.25rem' }}
    >
      <QueryBoundary
        loading={keysQuery.isPending}
        error={keysQuery.error}
        onRetry={() => void keysQuery.refetch()}
        loadingLabel={t({ en: 'Loading model providers', zh: '正在加载模型服务商' })}
      >
        <SettingsSection
          title={t(settingFields.chatModel.label)}
          action={
            <HeroButton
              size="sm"
              isDisabled={!presets.length}
              onPress={() => setEditor({ mode: 'create', provider: null })}
            >
              <PlusIcon size={15} />
              {t({ en: 'Add provider', zh: '添加服务商' })}
            </HeroButton>
          }
        >
          {!confirmDelete && actionError && <Alert color="danger" description={actionError} />}
          <div className={styles.providerList}>
            {/* The current connection — built-in or personal — heads the list so
                "what am I using" is answered without cross-referencing sections. */}
            <div className={styles.providerRow} data-current>
              <span className={styles.modelMark}>
                <ProviderMark providerId={activeProvider?.providerId ?? null} size={20} />
              </span>
              <div className={styles.providerCopy}>
                <div className={styles.providerTitle}>
                  <p className="text-sm truncate" style={{ fontWeight: 500 }}>
                    {activeProvider
                      ? activeProvider.label && activeProvider.label !== 'Default'
                        ? activeProvider.label
                        : activeProvider.model
                      : t({ en: 'Built-in model', zh: '内置模型' })}
                  </p>
                  <span className={styles.statusTag} data-tone="success">
                    {t({ en: 'Active', zh: '当前' })}
                  </span>
                </div>
                <p className="text-xs text-muted truncate">
                  {activeProvider
                    ? [
                        providerName(activeProvider),
                        activeProvider.label &&
                          activeProvider.label !== 'Default' &&
                          activeProvider.model,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : t({ en: 'Currently used for chats', zh: '当前用于对话' })}
                </p>
                {activeCapabilities.length > 0 && (
                  <span className={styles.providerMeta}>{activeCapabilities.join(' · ')}</span>
                )}
              </div>
              {activeProvider && (
                <HeroButton
                  variant="ghost"
                  size="sm"
                  isPending={updateKey.isPending}
                  onPress={useBuiltIn}
                >
                  {updateKey.isPending ? <HeroSpinner size="sm" color="current" /> : null}
                  {t({ en: 'Use built-in', zh: '切回内置' })}
                </HeroButton>
              )}
            </div>

            {providers
              .filter((provider) => !provider.isActive)
              .map((provider) => {
                const capabilities = capabilityLabels(provider);
                return (
                  <div key={provider.id} className={styles.providerRow}>
                    <span className={styles.modelMark}>
                      <ProviderMark providerId={provider.providerId} size={20} />
                    </span>
                    <div className={styles.providerCopy}>
                      <div className={styles.providerTitle}>
                        <p className="text-sm truncate" style={{ fontWeight: 500 }}>
                          {provider.label && provider.label !== 'Default'
                            ? provider.label
                            : provider.model}
                        </p>
                        {!provider.hasKey ? (
                          <span className={styles.providerFlag}>
                            {t({ en: 'No key', zh: '无密钥' })}
                          </span>
                        ) : null}
                      </div>
                      <p className="text-xs text-muted truncate">
                        {providerName(provider)}
                        {provider.model ? ` · ${provider.model}` : ''}
                      </p>
                      <span className={styles.providerMeta}>
                        <KeyIcon size={12} />
                        {provider.keyHint || '—'}…
                        {capabilities.length ? ` · ${capabilities.join(' · ')}` : ''}
                      </span>
                    </div>
                    <div
                      className={['flex items-center', styles.providerActions]
                        .filter(Boolean)
                        .join(' ')}
                      style={{ gap: 4, flexWrap: 'nowrap' }}
                    >
                      <ActionHint label={t({ en: 'Use this provider', zh: '使用此服务商' })}>
                        <IconButton
                          compact
                          label={t({ en: 'Use this provider', zh: '使用此服务商' })}
                          onClick={() => activate(provider)}
                        >
                          <CheckCircleIcon size={16} />
                        </IconButton>
                      </ActionHint>
                      <ActionHint label={t({ en: 'Edit provider', zh: '编辑服务商' })}>
                        <IconButton
                          compact
                          label={t({ en: 'Edit provider', zh: '编辑服务商' })}
                          onClick={() => setEditor({ mode: 'edit', provider })}
                        >
                          <PencilIcon size={16} />
                        </IconButton>
                      </ActionHint>
                      <ActionHint label={t({ en: 'Delete provider', zh: '删除服务商' })}>
                        <IconButton
                          compact
                          variant="danger-soft"
                          className={styles.quietDanger}
                          label={t({ en: 'Delete provider', zh: '删除服务商' })}
                          onClick={() => {
                            setActionError(null);
                            setConfirmDelete(provider);
                          }}
                        >
                          <TrashIcon size={16} />
                        </IconButton>
                      </ActionHint>
                    </div>
                  </div>
                );
              })}

            {providers.length === 0 && (
              <Typography.Paragraph size="sm" color="muted" className={styles.providerEmpty}>
                {t({
                  en: 'The built-in model is ready out of the box. Add your own provider to use another service or model.',
                  zh: '内置模型开箱即用。添加自己的服务商即可使用其他服务或模型。',
                })}
              </Typography.Paragraph>
            )}
          </div>
        </SettingsSection>
      </QueryBoundary>

      <SettingsSection title={t(settingFields.imageVoice.label)}>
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
            <div className={styles.modelCard} data-preferences>
              <PreferenceRow
                title={t(settingFields.imageModel.label)}
                htmlFor="settings-image-model"
                description={t({
                  en: 'Use a model ID from your provider.',
                  zh: '填写服务商支持的模型 ID。',
                })}
              >
                <form
                  className={styles.modelForm}
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!saveImage.isPending && imageDirty) saveImageModel();
                  }}
                >
                  <Input
                    id="settings-image-model"
                    variant="soft"
                    startAdornment={<ImageIcon size={15} />}
                    placeholder="gpt-image-1"
                    value={imageModel}
                    disabled={saveImage.isPending}
                    onChange={(event) => setImageDraft(event.currentTarget.value)}
                  />
                  <SdkButton
                    size="sm"
                    variant={imageDirty ? 'primary' : 'ghost'}
                    type="submit"
                    isPending={saveImage.isPending}
                    isDisabled={!imageDirty}
                  >
                    {saveImage.isPending ? <HeroSpinner size="sm" color="current" /> : null}
                    <span className={styles.modelSaveLabel}>
                      <span aria-hidden={imageSaved}>{t({ en: 'Save', zh: '保存' })}</span>
                      <span aria-hidden={!imageSaved} className="scTextSuccess">
                        {t({ en: 'Saved', zh: '已保存' })}
                      </span>
                    </span>
                  </SdkButton>
                  <span role="status" className={styles.srOnly}>
                    {imageSaved
                      ? savedImageLabel
                      : saveImage.isPending
                        ? t({ en: 'Saving…', zh: '正在保存…' })
                        : null}
                  </span>
                </form>
              </PreferenceRow>
              {currentImageSave && saveImage.isError && (
                <MutationStatus
                  {...saveImage}
                  onRetry={saveImageModel}
                  savedLabel={savedImageLabel}
                />
              )}
              <PreferenceRow title={voiceLabel} htmlFor="settings-voice-language">
                <PreferenceSelect
                  id="settings-voice-language"
                  label={voiceLabel}
                  value={voice === 'zh-CN' || voice === 'en-US' ? voice : 'auto'}
                  options={[
                    { value: 'auto', label: t({ en: 'Automatic', zh: '自动' }) },
                    { value: 'zh-CN', label: '中文' },
                    { value: 'en-US', label: 'English' },
                  ]}
                  onChange={(voiceLanguage) => saveVoice.mutate({ voiceLanguage })}
                />
              </PreferenceRow>
              <MutationStatus
                {...saveVoice}
                onRetry={() => {
                  if (saveVoice.variables) saveVoice.mutate(saveVoice.variables);
                }}
                savedLabel={t({ en: 'Voice preference saved.', zh: '语音偏好已保存。' })}
              />
            </div>
          ) : (
            <Typography.Paragraph size="sm" color="muted">
              {t({
                en: 'Sign in to save image and voice preferences.',
                zh: '登录后可保存图片与语音偏好。',
              })}
            </Typography.Paragraph>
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
        <div className="flex flex-col" style={{ gap: '1rem' }}>
          <Typography.Paragraph size="sm">
            {t({
              en: 'This removes the saved provider and its API key from your account.',
              zh: '这会从账户中删除该服务商及其 API 密钥。',
            })}
          </Typography.Paragraph>
          {actionError && <Alert color="danger" description={actionError} />}
          <div className="flex items-center flex-wrap gap-4" style={{ justifyContent: 'flex-end' }}>
            <HeroButton variant="ghost" onPress={() => setConfirmDelete(null)}>
              {t({ en: 'Cancel', zh: '取消' })}
            </HeroButton>
            <HeroButton
              variant="danger"
              isPending={deleteKey.isPending}
              onPress={() => void removeProvider()}
            >
              {deleteKey.isPending ? <HeroSpinner size="sm" color="current" /> : null}
              {t({ en: 'Delete', zh: '删除' })}
            </HeroButton>
          </div>
        </div>
      </Modal>
    </div>
  );
}
