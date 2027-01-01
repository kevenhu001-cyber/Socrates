import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton, Button as SdkButton } from '@heroui/react/button';
import { Typography } from '@heroui/react/typography';
import { settingFields } from './settingFields';
import styles from './settings.module.css';
import { useState } from 'react';

import { Alert } from '../../ui/Alert';
import { Input } from '../../ui/Fields';
import { Modal } from '../../ui/Modal';

import { useLanguage } from '../../lib/language';
import { ProviderEditorModal } from './ProviderEditorModal';
import { ModelDefaultsSection } from './ModelDefaultsSection';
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
import type {
  ApiKeyRow,
  ImageSize,
  ProviderCapabilities,
  ProviderPreset,
} from './settings.types';

type Translate = (text: { en: string; zh: string }) => string;

function providerName(
  provider: ApiKeyRow,
  presets: ReadonlyArray<ProviderPreset>,
  t: Translate,
): string {
  if (provider.providerId === 'custom') {
    return provider.url || t({ en: 'Custom endpoint', zh: '自定义接口' });
  }
  return (
    presets.find((preset) => preset.id === provider.providerId)?.label ??
    provider.providerId ??
    provider.url ??
    t({ en: 'Unknown provider', zh: '未知服务商' })
  );
}

function capabilityLabels(
  provider: ApiKeyRow | null | undefined,
  builtIn: ProviderCapabilities | null | undefined,
  t: Translate,
): string[] {
  const capabilities = provider ? provider.capabilities : builtIn;
  return [
    provider?.isMultimodal ? t({ en: 'Vision', zh: '视觉' }) : null,
    capabilities?.isReasoning ? t({ en: 'Reasoning', zh: '推理' }) : null,
    capabilities?.supportsEffort ? t({ en: 'Adjustable effort', zh: '思考强度' }) : null,
    capabilities?.supportsInstant ? t({ en: 'Instant', zh: '即时回答' }) : null,
  ].filter((label): label is string => Boolean(label));
}

function activeProviderTitle(activeProvider: ApiKeyRow | null, t: Translate): string {
  if (!activeProvider) return t({ en: 'Built-in model', zh: '内置模型' });
  if (activeProvider.label && activeProvider.label !== 'Default') return activeProvider.label;
  return activeProvider.model;
}

function activeProviderSubtitle(
  activeProvider: ApiKeyRow | null,
  presets: ReadonlyArray<ProviderPreset>,
  t: Translate,
): string {
  if (!activeProvider) return t({ en: 'Currently used for chats', zh: '当前用于对话' });
  const parts = [providerName(activeProvider, presets, t)];
  if (activeProvider.label && activeProvider.label !== 'Default' && activeProvider.model) {
    parts.push(activeProvider.model);
  }
  return parts.join(' · ');
}

function ProviderManagementActions({
  onEdit,
  onDelete,
}: Readonly<{
  onEdit: () => void;
  onDelete: () => void;
}>) {
  const t = useLanguage();
  return (
    <>
      <ActionHint label={t({ en: 'Edit provider', zh: '编辑服务商' })}>
        <IconButton
          compact
          label={t({ en: 'Edit provider', zh: '编辑服务商' })}
          onClick={onEdit}
        >
          <PencilIcon size={16} />
        </IconButton>
      </ActionHint>
      <ActionHint label={t({ en: 'Delete provider', zh: '删除服务商' })}>
        <IconButton
          compact
          variant="danger-soft"
          label={t({ en: 'Delete provider', zh: '删除服务商' })}
          onClick={onDelete}
        >
          <TrashIcon size={16} />
        </IconButton>
      </ActionHint>
    </>
  );
}

function ActiveProviderSummary({
  activeProvider,
  presets,
  capabilities,
  pending,
  onUseBuiltIn,
  onEdit,
  onDelete,
}: Readonly<{
  activeProvider: ApiKeyRow | null;
  presets: ReadonlyArray<ProviderPreset>;
  capabilities: string[];
  pending: boolean;
  onUseBuiltIn: () => void;
  onEdit: (provider: ApiKeyRow) => void;
  onDelete: (provider: ApiKeyRow) => void;
}>) {
  const t = useLanguage();
  return (
    <div className={styles.providerRow} data-current>
      <div className={styles.providerIdentity}>
        <span className={styles.modelMark}>
          <ProviderMark providerId={activeProvider?.providerId ?? null} size={20} />
        </span>
        <div className={styles.providerCopy}>
          <div className={styles.providerTitle}>
            <p className="text-sm truncate" style={{ fontWeight: 500 }}>
              {activeProviderTitle(activeProvider, t)}
            </p>
            <span className={styles.statusTag} data-tone="selected">
              {t({ en: 'Active', zh: '当前' })}
            </span>
          </div>
          <p className="text-xs text-muted truncate">
            {activeProviderSubtitle(activeProvider, presets, t)}
          </p>
          {capabilities.length > 0 && (
            <span className={styles.providerMeta}>{capabilities.join(' · ')}</span>
          )}
        </div>
      </div>
      {activeProvider && (
        <div className={['flex items-center', styles.providerActions].join(' ')} style={{ gap: 4 }}>
          <HeroButton variant="ghost" size="sm" isPending={pending} onPress={onUseBuiltIn}>
            {pending ? <HeroSpinner size="sm" color="current" /> : null}
            {t({ en: 'Use built-in', zh: '切回内置' })}
          </HeroButton>
          <ProviderManagementActions
            onEdit={() => onEdit(activeProvider)}
            onDelete={() => onDelete(activeProvider)}
          />
        </div>
      )}
    </div>
  );
}

function ProviderRow({
  provider,
  presets,
  capabilities,
  onActivate,
  onEdit,
  onDelete,
}: Readonly<{
  provider: ApiKeyRow;
  presets: ReadonlyArray<ProviderPreset>;
  capabilities: string[];
  onActivate: (provider: ApiKeyRow) => void;
  onEdit: (provider: ApiKeyRow) => void;
  onDelete: (provider: ApiKeyRow) => void;
}>) {
  const t = useLanguage();
  const title = provider.label && provider.label !== 'Default' ? provider.label : provider.model;
  return (
    <div className={styles.providerRow}>
      <div className={styles.providerIdentity}>
        <span className={styles.modelMark}>
          <ProviderMark providerId={provider.providerId} size={20} />
        </span>
        <div className={styles.providerCopy}>
          <div className={styles.providerTitle}>
            <p className="text-sm truncate" style={{ fontWeight: 500 }}>
              {title}
            </p>
            {!provider.hasKey ? (
              <span className={styles.providerFlag}>{t({ en: 'No key', zh: '无密钥' })}</span>
            ) : null}
          </div>
          <p className="text-xs text-muted truncate">
            {providerName(provider, presets, t)}
            {provider.model ? ` · ${provider.model}` : ''}
          </p>
          <span className={styles.providerMeta}>
            <KeyIcon size={12} />
            {provider.keyHint || '—'}…
            {capabilities.length ? ` · ${capabilities.join(' · ')}` : ''}
          </span>
        </div>
      </div>
      <div
        className={['flex items-center', styles.providerActions].filter(Boolean).join(' ')}
        style={{ gap: 4, flexWrap: 'nowrap' }}
      >
        <ActionHint label={t({ en: 'Use this provider', zh: '使用此服务商' })}>
          <IconButton
            compact
            label={t({ en: 'Use this provider', zh: '使用此服务商' })}
            onClick={() => onActivate(provider)}
          >
            <CheckCircleIcon size={16} />
          </IconButton>
        </ActionHint>
        <ProviderManagementActions
          onEdit={() => onEdit(provider)}
          onDelete={() => onDelete(provider)}
        />
      </div>
    </div>
  );
}

function ImageVoiceSettings() {
  const t = useLanguage();
  const account = useAccountQuery();
  const saveImage = usePatchPreferencesMutation();
  const saveVoice = usePatchPreferencesMutation();
  const saveSize = usePatchPreferencesMutation();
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
  const savedSize = preferenceString(preferences, 'imageSize', '1024x1024');
  const imageSize: ImageSize =
    savedSize === '1536x1024' || savedSize === '1024x1536' ? savedSize : '1024x1024';

  const saveImageModel = () => {
    saveImage.mutate({ imageModel: imageModel.trim() }, { onSuccess: () => setImageDraft(null) });
  };

  let imageSaveStatus: string | null = null;
  if (imageSaved) imageSaveStatus = savedImageLabel;
  else if (saveImage.isPending) imageSaveStatus = t({ en: 'Saving…', zh: '正在保存…' });

  return (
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
          <div className={styles.preferenceGroup} data-slot="settings-preference-group">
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
                  list="settings-image-model-suggestions"
                  startAdornment={<ImageIcon size={15} />}
                  placeholder="gpt-image-1"
                  value={imageModel}
                  disabled={saveImage.isPending}
                  onChange={(event) => setImageDraft(event.currentTarget.value)}
                />
                <datalist id="settings-image-model-suggestions">
                  <option value="gpt-image-1" />
                  <option value="gpt-image-1-mini" />
                  <option value="dall-e-3" />
                  <option value="flux-1.1-pro" />
                  <option value="imagen-4.0-generate-001" />
                </datalist>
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
                    <span aria-hidden={!imageSaved} className="text-success">
                      {t({ en: 'Saved', zh: '已保存' })}
                    </span>
                  </span>
                </SdkButton>
                <output className={styles.srOnly}>{imageSaveStatus}</output>
              </form>
            </PreferenceRow>
            {currentImageSave && saveImage.isError && (
              <MutationStatus
                {...saveImage}
                onRetry={saveImageModel}
                savedLabel={savedImageLabel}
              />
            )}
            <PreferenceRow
              title={t(settingFields.imageSize.label)}
              htmlFor="settings-image-size"
              description={t({
                en: 'Aspect ratio requested from the image endpoint. Providers that only support square images fall back to 1024×1024.',
                zh: '向图片接口请求的画幅；仅支持方图的模型会使用 1024×1024。',
              })}
              feedback={
                <MutationStatus
                  {...saveSize}
                  compact
                  savedLabel={t({ en: 'Image size saved.', zh: '图片尺寸已保存。' })}
                  onRetry={() => {
                    if (saveSize.variables) saveSize.mutate(saveSize.variables);
                  }}
                />
              }
            >
              <PreferenceSelect
                id="settings-image-size"
                label={t(settingFields.imageSize.label)}
                value={imageSize}
                options={[
                  { value: '1024x1024', label: t({ en: 'Square · 1024×1024', zh: '方图 · 1024×1024' }) },
                  {
                    value: '1536x1024',
                    label: t({ en: 'Landscape · 1536×1024', zh: '横图 · 1536×1024' }),
                  },
                  {
                    value: '1024x1536',
                    label: t({ en: 'Portrait · 1024×1536', zh: '竖图 · 1024×1536' }),
                  },
                ]}
                onChange={(imageSize) => saveSize.mutate({ imageSize: imageSize as ImageSize })}
              />
            </PreferenceRow>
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
  );
}

export function ModelsSettingsSection() {
  const t = useLanguage();
  const keysQuery = useApiKeysQuery();
  const updateKey = useUpdateApiKeyMutation();
  const deleteKey = useDeleteApiKeyMutation();
  const [editor, setEditor] = useState<{
    mode: 'create' | 'edit';
    provider: ApiKeyRow | null;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ApiKeyRow | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const providers = keysQuery.data?.providers ?? [];
  const presets = keysQuery.data?.presets ?? [];
  const activeProvider = providers.find((provider) => provider.isActive) ?? null;

  const closeEditor = () => setEditor(null);
  const editProvider = (provider: ApiKeyRow) => setEditor({ mode: 'edit', provider });
  const confirmProviderDelete = (provider: ApiKeyRow) => {
    setActionError(null);
    setConfirmDelete(provider);
  };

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

  const activeCapabilities = capabilityLabels(
    activeProvider,
    keysQuery.data?.builtInCapabilities,
    t,
  );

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
            <ActiveProviderSummary
              activeProvider={activeProvider}
              presets={presets}
              capabilities={activeCapabilities}
              pending={updateKey.isPending}
              onUseBuiltIn={useBuiltIn}
              onEdit={editProvider}
              onDelete={confirmProviderDelete}
            />

            {providers
              .filter((provider) => !provider.isActive)
              .map((provider) => (
                <ProviderRow
                  key={provider.id}
                  provider={provider}
                  presets={presets}
                  capabilities={capabilityLabels(provider, null, t)}
                  onActivate={activate}
                  onEdit={editProvider}
                  onDelete={confirmProviderDelete}
                />
              ))}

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

      <ModelDefaultsSection />

      <ImageVoiceSettings />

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
