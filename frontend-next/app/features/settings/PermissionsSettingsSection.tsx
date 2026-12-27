import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';
import { CopyAction } from '../../ui/BrowserActions';
import { Typography } from '@heroui/react/typography';
import { settingFields } from './settingFields';
import styles from './settings.module.css';
import { useState } from 'react';

import { Alert } from '../../ui/Alert';

import { Checkbox } from '../../ui/ChoiceControls';
import { TextInput } from '../../ui/Fields';
import { Modal } from '../../ui/Modal';
import { ActionHint } from '../../ui/ActionHint';
import { IconButton } from '../../ui/IconButton';
import { AlertIcon, CheckIcon, CopyIcon, KeyIcon, PlusIcon, TrashIcon } from '../../ui/icons';
import { useLanguage, type Localized } from '../../lib/language';
import { QueryBoundary, SettingsSection } from './SettingsShared';
import {
  useAccountQuery,
  useAgentKeysQuery,
  useCreateAgentKeyMutation,
  useRevokeAgentKeyMutation,
} from './settings.queries';
import { formatDateTime, isoFromDateInput, readErrorMessage } from './settings.utils';
import type { AgentKeyCreateResponse, AgentKeyRow } from './settings.types';

const AGENT_SCOPES: ReadonlyArray<{
  value: string;
  label: Localized;
  description: Localized;
}> = [
  {
    value: 'chat:read',
    label: { en: 'Read chats', zh: '读取对话' },
    description: { en: 'Read your chat sessions and messages.', zh: '读取你的对话会话和消息。' },
  },
  {
    value: 'chat:write',
    label: { en: 'Write chats', zh: '写入对话' },
    description: { en: 'Send messages on your behalf.', zh: '代表你发送消息。' },
  },
  {
    value: 'memory:read',
    label: { en: 'Read memory', zh: '读取记忆' },
    description: { en: 'Read your cross-session memory notes.', zh: '读取跨会话记忆。' },
  },
  {
    value: 'memory:write',
    label: { en: 'Write memory', zh: '写入记忆' },
    description: { en: 'Add or update cross-session memory.', zh: '添加或更新跨会话记忆。' },
  },
  {
    value: 'sessions:read',
    label: { en: 'Read sessions', zh: '读取会话' },
    description: { en: 'List your tutoring sessions.', zh: '列出你的学习会话。' },
  },
  {
    value: 'sessions:write',
    label: { en: 'Write sessions', zh: '写入会话' },
    description: { en: 'Create or modify tutoring sessions.', zh: '创建或修改学习会话。' },
  },
  {
    value: 'files:read',
    label: { en: 'Read files', zh: '读取文件' },
    description: { en: 'Download uploaded or produced files.', zh: '下载上传或生成的文件。' },
  },
  {
    value: 'files:write',
    label: { en: 'Write files', zh: '写入文件' },
    description: { en: 'Upload files into your account.', zh: '向账户上传文件。' },
  },
  {
    value: 'projects:read',
    label: { en: 'Read projects', zh: '读取项目' },
    description: { en: 'List your projects.', zh: '列出你的项目。' },
  },
  {
    value: 'projects:write',
    label: { en: 'Write projects', zh: '写入项目' },
    description: { en: 'Create or modify projects.', zh: '创建或修改项目。' },
  },
];

const DEFAULT_SCOPES = ['chat:read', 'chat:write', 'memory:read', 'memory:write'];

function scopeLabel(scope: string): string {
  return AGENT_SCOPES.find((entry) => entry.value === scope)?.value ?? scope;
}

function keyStatus(key: AgentKeyRow): 'active' | 'expired' | 'revoked' {
  if (key.revokedAt) return 'revoked';
  if (key.expiresAt && new Date(key.expiresAt).getTime() <= Date.now()) return 'expired';
  return 'active';
}

function MintAgentKeyModal({
  opened,
  onClose,
  onCreated,
}: {
  opened: boolean;
  onClose: () => void;
  onCreated: (key: AgentKeyCreateResponse) => void;
}) {
  const t = useLanguage();
  const createKey = useCreateAgentKeyMutation();
  const [label, setLabel] = useState('');
  const [scopes, setScopes] = useState<string[]>(DEFAULT_SCOPES);
  const [expiresAt, setExpiresAt] = useState('');
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (createKey.isPending) return;
    setLabel('');
    setScopes(DEFAULT_SCOPES);
    setExpiresAt('');
    setError(null);
    onClose();
  };

  const submit = async () => {
    setError(null);
    if (!label.trim()) {
      setError(t({ en: 'Enter a label for this key.', zh: '请为这个密钥输入名称。' }));
      return;
    }
    if (scopes.length === 0) {
      setError(t({ en: 'Select at least one scope.', zh: '请至少选择一个权限范围。' }));
      return;
    }
    const expiry = isoFromDateInput(expiresAt);
    if (expiresAt && !expiry) {
      setError(t({ en: 'The expiry date is invalid.', zh: '到期时间无效。' }));
      return;
    }
    if (expiry && new Date(expiry).getTime() <= Date.now()) {
      setError(t({ en: 'The expiry date must be in the future.', zh: '到期时间必须在未来。' }));
      return;
    }
    try {
      const created = await createKey.mutateAsync({
        label: label.trim(),
        scopes,
        expiresAt: expiry,
      });
      setLabel('');
      setScopes(DEFAULT_SCOPES);
      setExpiresAt('');
      onCreated(created);
      onClose();
    } catch (submitError) {
      setError(
        readErrorMessage(
          submitError,
          t({ en: 'Could not create the agent key.', zh: '未能创建代理密钥。' }),
        ),
      );
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={close}
      title={t({ en: 'Create agent key', zh: '创建代理密钥' })}
      size="lg"
      centered
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="flex flex-col" style={{ gap: '1rem' }}>
          <Typography.Paragraph size="sm" color="muted">
            {t({
              en: 'Agent keys are long-lived credentials for headless agents. The full secret is shown once and stored only as a hash.',
              zh: '代理密钥用于无界面代理，是长期凭证。完整密钥只显示一次，服务器只保存哈希。',
            })}
          </Typography.Paragraph>
          <TextInput
            variant="filled"
            label={t({ en: 'Label', zh: '名称' })}
            placeholder={t({ en: 'Example: Research agent', zh: '例如：研究代理' })}
            value={label}
            maxLength={100}
            required
            onChange={(event) => setLabel(event.currentTarget.value)}
          />
          <Checkbox.Group
            label={t({ en: 'Scopes', zh: '权限范围' })}
            description={t({
              en: 'Only grant what the agent needs. Every scope is enforced by the server.',
              zh: '只授予代理需要的权限，服务器会逐一校验。',
            })}
            value={scopes}
            onChange={setScopes}
          >
            <div className="flex flex-col" style={{ gap: '0.5rem', marginTop: '0.5rem' }}>
              {AGENT_SCOPES.map((scope) => (
                <Checkbox
                  key={scope.value}
                  value={scope.value}
                  label={
                    <div>
                      <Typography.Paragraph size="sm">{t(scope.label)}</Typography.Paragraph>
                      <Typography.Paragraph size="xs" color="muted">
                        {t(scope.description)}
                      </Typography.Paragraph>
                    </div>
                  }
                />
              ))}
            </div>
          </Checkbox.Group>
          <TextInput
            variant="filled"
            label={t({ en: 'Expiry (optional)', zh: '到期时间（可选）' })}
            description={t({
              en: 'Leave blank for a key without an expiry. The maximum is one year.',
              zh: '留空表示永不过期，最长一年。',
            })}
            type="datetime-local"
            value={expiresAt}
            onChange={(event) => setExpiresAt(event.currentTarget.value)}
          />
          {error ? (
            <Alert color="red" icon={<AlertIcon size={18} />}>
              {error}
            </Alert>
          ) : null}
          <div className="flex items-center flex-wrap gap-4" style={{ justifyContent: 'flex-end' }}>
            <HeroButton variant="ghost" onPress={close} isDisabled={createKey.isPending}>
              {t({ en: 'Cancel', zh: '取消' })}
            </HeroButton>
            <HeroButton type="submit" isPending={createKey.isPending}>
              {createKey.isPending ? <HeroSpinner size="sm" color="current" /> : null}
              {t({ en: 'Create key', zh: '创建密钥' })}
            </HeroButton>
          </div>
        </div>
      </form>
    </Modal>
  );
}

function AgentKeyCredentialModal({
  created,
  onClose,
}: {
  created: AgentKeyCreateResponse | null;
  onClose: () => void;
}) {
  const t = useLanguage();
  return (
    <Modal
      opened={created !== null}
      onClose={onClose}
      title={t({ en: 'Copy the agent key now', zh: '请立即复制代理密钥' })}
      centered
    >
      <div className="flex flex-col" style={{ gap: '1rem' }}>
        <Alert color="orange" icon={<AlertIcon size={18} />}>
          {t({
            en: 'This is the only time the full credential is shown. Store it somewhere safe; it cannot be recovered later.',
            zh: '这是唯一一次显示完整凭证。请妥善保存，之后无法恢复。',
          })}
        </Alert>
        <Typography.Code
          className="block whitespace-pre-wrap"
          style={{ ...{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', userSelect: 'all' } }}
        >
          {created?.credential ?? ''}
        </Typography.Code>
        {created ? (
          <div
            className="flex items-center flex-wrap gap-4"
            style={{ justifyContent: 'space-between' }}
          >
            <Typography.Paragraph size="xs" color="muted">
              {created.keyId}
            </Typography.Paragraph>
            <CopyAction value={created.credential}>
              {({ copied, copy }) => (
                <HeroButton variant="ghost" onPress={copy}>
                  {copied ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
                  {copied
                    ? t({ en: 'Copied', zh: '已复制' })
                    : t({ en: 'Copy credential', zh: '复制凭证' })}
                </HeroButton>
              )}
            </CopyAction>
          </div>
        ) : null}
        <div className="flex items-center flex-wrap gap-4" style={{ justifyContent: 'flex-end' }}>
          <HeroButton onPress={onClose}>{t({ en: 'Done', zh: '完成' })}</HeroButton>
        </div>
      </div>
    </Modal>
  );
}

export function PermissionsSettingsSection() {
  const t = useLanguage();
  const account = useAccountQuery();
  const keys = useAgentKeysQuery(Boolean(account.data));
  const revokeKey = useRevokeAgentKeyMutation();
  const [mintOpen, setMintOpen] = useState(false);
  const [created, setCreated] = useState<AgentKeyCreateResponse | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<AgentKeyRow | null>(null);

  const rows = keys.data?.keys ?? [];

  return (
    <div className="flex flex-col" style={{ gap: '1rem' }}>
      <SettingsSection
        title={t(settingFields.agentAccess.label)}
        description={t({
          en: 'Scoped credentials for headless agents. Every key is limited to the scopes you grant and can be revoked at any time.',
          zh: '用于无界面代理的受限凭证。每个密钥仅限你授予的权限范围，并可随时撤销。',
        })}
        action={
          <HeroButton size="sm" isDisabled={!account.data} onPress={() => setMintOpen(true)}>
            {<PlusIcon size={16} />}
            {t({ en: 'Create agent key', zh: '创建代理密钥' })}
          </HeroButton>
        }
      >
        <div className="flex flex-col" style={{ gap: '1rem' }}>
          {!account.isPending && !account.data ? (
            <Alert color="gray" icon={<AlertIcon size={18} />}>
              {t({
                en: 'Sign in to create and manage agent keys.',
                zh: '登录后可创建和管理代理密钥。',
              })}
            </Alert>
          ) : (
            <QueryBoundary
              loading={account.isPending || (Boolean(account.data) && keys.isPending)}
              error={keys.error}
              onRetry={() => void keys.refetch()}
              loadingLabel={t({ en: 'Loading agent keys', zh: '正在加载代理密钥' })}
            >
              {rows.length === 0 ? (
                <div className="flex flex-col" style={{ gap: 4 }}>
                  <Typography.Paragraph size="sm" color="muted">
                    {t({ en: 'No agent keys yet.', zh: '还没有代理密钥。' })}
                  </Typography.Paragraph>
                  <Typography.Paragraph size="xs" color="muted">
                    {t({
                      en: 'A new key’s full credential is shown once in the next dialog.',
                      zh: '新密钥的完整凭证会在下一个对话框中显示一次。',
                    })}
                  </Typography.Paragraph>
                </div>
              ) : (
                <div className="flex flex-col" style={{ gap: '0.5rem' }}>
                  {rows.map((key) => {
                    const status = keyStatus(key);
                    return (
                      <div
                        className={['flex gap-4', styles.record].filter(Boolean).join(' ')}
                        style={{
                          alignItems: 'flex-start',
                          justifyContent: 'space-between',
                          flexWrap: 'nowrap',
                        }}
                        key={key.id}
                      >
                        <div
                          className="flex flex-col"
                          style={{ gap: 4, ...{ flex: 1, minWidth: 0 } }}
                        >
                          <div className="flex items-center flex-wrap" style={{ gap: '0.5rem' }}>
                            <Typography.Paragraph style={{ fontWeight: 500 }}>
                              {key.label}
                            </Typography.Paragraph>
                            <span
                              className={styles.statusTag}
                              data-tone={
                                status === 'active'
                                  ? 'success'
                                  : status === 'expired'
                                    ? 'warning'
                                    : 'danger'
                              }
                            >
                              {status === 'active'
                                ? t({ en: 'Active', zh: '有效' })
                                : status === 'expired'
                                  ? t({ en: 'Expired', zh: '已过期' })
                                  : t({ en: 'Revoked', zh: '已撤销' })}
                            </span>
                          </div>
                          <Typography.Paragraph size="xs" color="muted">
                            <KeyIcon size={12} style={{ verticalAlign: -1, marginInlineEnd: 4 }} />
                            <code>{key.keyId}</code>
                          </Typography.Paragraph>
                          <span className={styles.scopeList}>
                            {key.scopes.map(scopeLabel).join(' · ')}
                          </span>
                          <Typography.Paragraph size="xs" color="muted">
                            {t({ en: 'Created ', zh: '创建于 ' })}
                            {formatDateTime(key.createdAt)}
                            {key.lastUsedAt
                              ? ` · ${t({ en: 'last used ', zh: '最近使用 ' })}${formatDateTime(key.lastUsedAt)}`
                              : ''}
                            {key.expiresAt
                              ? ` · ${t({ en: 'expires ', zh: '到期 ' })}${formatDateTime(key.expiresAt)}`
                              : ''}
                          </Typography.Paragraph>
                        </div>
                        {status === 'active' ? (
                          <ActionHint label={t({ en: 'Revoke key', zh: '撤销密钥' })}>
                            <IconButton
                              compact
                              variant="danger-soft"
                              className={styles.quietDanger}
                              label={t({ en: 'Revoke key', zh: '撤销密钥' })}
                              onClick={() => {
                                revokeKey.reset();
                                setRevokeTarget(key);
                              }}
                            >
                              <TrashIcon size={16} />
                            </IconButton>
                          </ActionHint>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </QueryBoundary>
          )}
        </div>
      </SettingsSection>

      <MintAgentKeyModal
        opened={mintOpen}
        onClose={() => setMintOpen(false)}
        onCreated={setCreated}
      />
      <AgentKeyCredentialModal created={created} onClose={() => setCreated(null)} />

      <Modal
        opened={revokeTarget !== null}
        onClose={() => setRevokeTarget(null)}
        title={t({ en: 'Revoke agent key?', zh: '撤销代理密钥？' })}
        centered
      >
        <div className="flex flex-col" style={{ gap: '1rem' }}>
          <Typography.Paragraph size="sm">
            {t({
              en: 'Any agent using this credential will lose access immediately.',
              zh: '任何使用此凭证的代理都会立即失去访问权限。',
            })}
          </Typography.Paragraph>
          {revokeKey.isError && (
            <Alert color="red" icon={<AlertIcon size={18} />}>
              {readErrorMessage(
                revokeKey.error,
                t({ en: 'Could not revoke this key.', zh: '未能撤销此密钥。' }),
              )}
            </Alert>
          )}
          <div className="flex items-center flex-wrap gap-4" style={{ justifyContent: 'flex-end' }}>
            <HeroButton variant="ghost" onPress={() => setRevokeTarget(null)}>
              {t({ en: 'Cancel', zh: '取消' })}
            </HeroButton>
            <HeroButton
              variant="danger"
              isPending={revokeKey.isPending}
              onPress={() => {
                if (revokeTarget)
                  revokeKey.mutate(revokeTarget.id, { onSuccess: () => setRevokeTarget(null) });
              }}
            >
              {revokeKey.isPending ? <HeroSpinner size="sm" color="current" /> : null}
              {t({ en: 'Revoke key', zh: '撤销密钥' })}
            </HeroButton>
          </div>
        </div>
      </Modal>
    </div>
  );
}
