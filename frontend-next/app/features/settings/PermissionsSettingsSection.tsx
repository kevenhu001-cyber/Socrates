import { useState } from 'react';
import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Checkbox,
  Code,
  CopyButton,
  Group,
  Modal,
  Stack,
  Text,
  TextInput,
  Tooltip,
} from '@mantine/core';
import { Check, CircleAlert, Copy, KeyRound, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { useLanguage, type Localized } from '../../lib/language';
import { QueryBoundary, SettingsSectionCard } from './SettingsShared';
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
        <Stack gap="md">
          <Text size="sm" c="dimmed">
            {t({
              en: 'Agent keys are long-lived credentials for headless agents. The full secret is shown once and stored only as a hash.',
              zh: '代理密钥用于无界面代理，是长期凭证。完整密钥只显示一次，服务器只保存哈希。',
            })}
          </Text>
          <TextInput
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
            <Stack gap="xs" mt="xs">
              {AGENT_SCOPES.map((scope) => (
                <Checkbox
                  key={scope.value}
                  value={scope.value}
                  label={
                    <div>
                      <Text size="sm">{t(scope.label)}</Text>
                      <Text size="xs" c="dimmed">
                        {t(scope.description)}
                      </Text>
                    </div>
                  }
                />
              ))}
            </Stack>
          </Checkbox.Group>
          <TextInput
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
            <Alert color="red" variant="light" icon={<CircleAlert size={18} />}>
              {error}
            </Alert>
          ) : null}
          <Group justify="flex-end">
            <Button variant="default" onClick={close} disabled={createKey.isPending}>
              {t({ en: 'Cancel', zh: '取消' })}
            </Button>
            <Button type="submit" loading={createKey.isPending}>
              {t({ en: 'Create key', zh: '创建密钥' })}
            </Button>
          </Group>
        </Stack>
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
      <Stack gap="md">
        <Alert color="orange" variant="light" icon={<ShieldAlert size={18} />}>
          {t({
            en: 'This is the only time the full credential is shown. Store it somewhere safe; it cannot be recovered later.',
            zh: '这是唯一一次显示完整凭证。请妥善保存，之后无法恢复。',
          })}
        </Alert>
        <Code block style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', userSelect: 'all' }}>
          {created?.credential ?? ''}
        </Code>
        {created ? (
          <Group justify="space-between">
            <Text size="xs" c="dimmed">
              {created.keyId}
            </Text>
            <CopyButton value={created.credential}>
              {({ copied, copy }) => (
                <Button
                  variant="light"
                  leftSection={copied ? <Check size={16} /> : <Copy size={16} />}
                  onClick={copy}
                >
                  {copied
                    ? t({ en: 'Copied', zh: '已复制' })
                    : t({ en: 'Copy credential', zh: '复制凭证' })}
                </Button>
              )}
            </CopyButton>
          </Group>
        ) : null}
        <Group justify="flex-end">
          <Button onClick={onClose}>{t({ en: 'Done', zh: '完成' })}</Button>
        </Group>
      </Stack>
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
  const [actionError, setActionError] = useState<string | null>(null);

  const rows = keys.data?.keys ?? [];

  const revoke = async () => {
    if (!revokeTarget) return;
    setActionError(null);
    try {
      await revokeKey.mutateAsync(revokeTarget.id);
      setRevokeTarget(null);
    } catch (error) {
      setActionError(
        readErrorMessage(error, t({ en: 'Could not revoke this key.', zh: '未能撤销此密钥。' })),
      );
    }
  };

  return (
    <Stack gap="md">
      <SettingsSectionCard
        title={t({ en: 'Agent access', zh: '代理访问' })}
        description={t({
          en: 'Scoped credentials for headless agents. Every key is limited to the scopes you grant and can be revoked at any time.',
          zh: '用于无界面代理的受限凭证。每个密钥仅限你授予的权限范围，并可随时撤销。',
        })}
        action={
          <Button
            size="xs"
            leftSection={<Plus size={14} />}
            disabled={!account.data}
            onClick={() => setMintOpen(true)}
          >
            {t({ en: 'Create agent key', zh: '创建代理密钥' })}
          </Button>
        }
      >
        <Stack gap="md">
          {actionError ? (
            <Alert color="red" variant="light" icon={<CircleAlert size={18} />}>
              {actionError}
            </Alert>
          ) : null}

          {!account.isPending && !account.data ? (
            <Alert color="gray" variant="light" icon={<CircleAlert size={18} />}>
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
                <Stack gap={4}>
                  <Text size="sm" c="dimmed">
                    {t({ en: 'No agent keys yet.', zh: '还没有代理密钥。' })}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {t({
                      en: 'A new key’s full credential is shown once in the next dialog.',
                      zh: '新密钥的完整凭证会在下一个对话框中显示一次。',
                    })}
                  </Text>
                </Stack>
              ) : (
                <Stack gap="xs">
                  {rows.map((key) => {
                    const status = keyStatus(key);
                    return (
                      <Group
                        key={key.id}
                        justify="space-between"
                        align="flex-start"
                        wrap="nowrap"
                        p="sm"
                        style={{
                          border: '1px solid var(--mantine-color-default-border)',
                          borderRadius: 'var(--mantine-radius-sm)',
                          opacity: status === 'active' ? 1 : 0.6,
                        }}
                      >
                        <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
                          <Group gap="xs">
                            <Text fw={600}>{key.label}</Text>
                            <Badge
                              size="xs"
                              color={
                                status === 'active'
                                  ? 'teal'
                                  : status === 'expired'
                                    ? 'orange'
                                    : 'gray'
                              }
                              variant="light"
                            >
                              {status === 'active'
                                ? t({ en: 'Active', zh: '有效' })
                                : status === 'expired'
                                  ? t({ en: 'Expired', zh: '已过期' })
                                  : t({ en: 'Revoked', zh: '已撤销' })}
                            </Badge>
                          </Group>
                          <Text size="xs" c="dimmed">
                            <KeyRound size={11} style={{ verticalAlign: -1, marginRight: 4 }} />
                            <code>{key.keyId}</code>
                          </Text>
                          <Group gap={4}>
                            {key.scopes.map((scope) => (
                              <Badge key={scope} size="xs" variant="outline" color="gray">
                                {scopeLabel(scope)}
                              </Badge>
                            ))}
                          </Group>
                          <Text size="xs" c="dimmed">
                            {t({ en: 'Created ', zh: '创建于 ' })}
                            {formatDateTime(key.createdAt)}
                            {key.lastUsedAt
                              ? ` · ${t({ en: 'last used ', zh: '最近使用 ' })}${formatDateTime(key.lastUsedAt)}`
                              : ''}
                            {key.expiresAt
                              ? ` · ${t({ en: 'expires ', zh: '到期 ' })}${formatDateTime(key.expiresAt)}`
                              : ''}
                          </Text>
                        </Stack>
                        {status === 'active' ? (
                          <Tooltip label={t({ en: 'Revoke key', zh: '撤销密钥' })}>
                            <ActionIcon
                              color="red"
                              variant="subtle"
                              aria-label={t({ en: 'Revoke key', zh: '撤销密钥' })}
                              onClick={() => setRevokeTarget(key)}
                            >
                              <Trash2 size={16} />
                            </ActionIcon>
                          </Tooltip>
                        ) : null}
                      </Group>
                    );
                  })}
                </Stack>
              )}
            </QueryBoundary>
          )}
        </Stack>
      </SettingsSectionCard>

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
        <Stack gap="md">
          <Text size="sm">
            {t({
              en: 'Any agent using this credential will lose access immediately.',
              zh: '任何使用此凭证的代理都会立即失去访问权限。',
            })}
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setRevokeTarget(null)}>
              {t({ en: 'Cancel', zh: '取消' })}
            </Button>
            <Button color="red" loading={revokeKey.isPending} onClick={() => void revoke()}>
              {t({ en: 'Revoke key', zh: '撤销密钥' })}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}
