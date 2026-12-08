import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {
  Alert,
  Badge,
  Button,
  Container,
  Divider,
  Group,
  Modal,
  Paper,
  Skeleton,
  Stack,
  Tabs,
  Text,
  TextInput,
  ThemeIcon,
  Title,
  UnstyledButton,
} from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { AlertCircle, Link2, Plug, RefreshCw, Search, Unplug } from 'lucide-react';
import { useLanguage } from '../../lib/language';
import {
  connectConnector,
  disconnectConnector,
  fetchConnectorStatus,
  fetchConnectors,
} from './api';
import type { Connector, Translate } from './types';
import {
  actionTitle,
  authMethodDescription,
  authMethodLabel,
  connectionBadge,
  connectorAccount,
  dedupeConnectors,
  formatConnectionDate,
  hasConnection,
  isAwaitingAuthorization,
  isConnected,
  isRecoverableStatus,
} from './utils';

const CONNECTORS_QUERY_KEY = ['plugins', 'connectors'] as const;

type PluginsTab = 'all' | 'connected';

function readableError(error: unknown, t: Translate): string {
  return error instanceof Error && error.message
    ? error.message
    : t({ en: 'Something went wrong. Please try again.', zh: '出了点问题，请重试。' });
}

function isPluginsTab(value: string | null): value is PluginsTab {
  return value === 'all' || value === 'connected';
}

function connectorInitial(connector: Connector): string {
  return (connector.name || connector.id).trim().slice(0, 1).toUpperCase() || '?';
}

function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <Stack align="center" gap="sm" py="xl">
      <ThemeIcon size={52} radius="xl" variant="light">
        {icon}
      </ThemeIcon>
      <Text fw={600} ta="center">
        {title}
      </Text>
      <Text size="sm" c="dimmed" ta="center" maw={440}>
        {description}
      </Text>
      {action}
    </Stack>
  );
}

function ConnectorCard({
  connector,
  t,
  connectable,
  refreshing,
  onOpen,
  onConnect,
  onRefresh,
}: {
  connector: Connector;
  t: Translate;
  connectable: boolean;
  refreshing: boolean;
  onOpen: () => void;
  onConnect: () => void;
  onRefresh: () => void;
}) {
  const badge = connectionBadge(connector, t);
  const actionCount = connector.chatActions?.length ?? 0;
  const account = connectorAccount(connector);

  let action: React.ReactNode;
  if (isConnected(connector)) {
    action = (
      <Button variant="light" size="sm" onClick={onOpen}>
        {t({ en: 'Manage', zh: '管理' })}
      </Button>
    );
  } else if (isAwaitingAuthorization(connector)) {
    action = (
      <Button
        variant="light"
        size="sm"
        leftSection={<RefreshCw size={15} />}
        loading={refreshing}
        onClick={onRefresh}
      >
        {t({ en: 'Refresh status', zh: '刷新状态' })}
      </Button>
    );
  } else if (connectable) {
    action = (
      <Button
        size="sm"
        variant={isRecoverableStatus(connector.connection?.status) ? 'light' : 'filled'}
        leftSection={<Link2 size={15} />}
        onClick={onConnect}
      >
        {isRecoverableStatus(connector.connection?.status)
          ? t({ en: 'Reconnect', zh: '重新连接' })
          : t({ en: 'Connect', zh: '连接' })}
      </Button>
    );
  } else {
    action = (
      <Badge variant="light" color="gray">
        {t({ en: 'Unavailable', zh: '不可用' })}
      </Badge>
    );
  }

  return (
    <Paper radius="md" p="sm" bg="var(--sc-panel)">
      <Group justify="space-between" align="flex-start" wrap="nowrap" gap="md">
        <UnstyledButton onClick={onOpen} style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
          <Group align="flex-start" wrap="nowrap" gap="sm">
            <ThemeIcon size={44} radius="md" variant="light" color="gray">
              <Text fw={700} size="sm">
                {connectorInitial(connector)}
              </Text>
            </ThemeIcon>
            <Stack gap={4} style={{ minWidth: 0 }}>
              <Group gap="xs" wrap="wrap">
                <Text fw={600}>{connector.name}</Text>
                {badge ? (
                  <Badge size="sm" variant="light" color={badge.color}>
                    {badge.label}
                  </Badge>
                ) : null}
              </Group>
              <Text size="sm" c="dimmed" lineClamp={2}>
                {connector.description ||
                  t({ en: 'Connect this app to Socrates.', zh: '将此应用连接到 Socrates。' })}
              </Text>
              <Group gap="xs" wrap="wrap">
                <Badge size="xs" variant="light" color="gray">
                  {authMethodLabel(connector, t)}
                </Badge>
                {actionCount > 0 ? (
                  <Text size="xs" c="dimmed">
                    {t({ en: `${actionCount} chat actions`, zh: `${actionCount} 项聊天操作` })}
                  </Text>
                ) : null}
                {account ? (
                  <Text size="xs" c="dimmed" lineClamp={1}>
                    {account}
                  </Text>
                ) : null}
              </Group>
            </Stack>
          </Group>
        </UnstyledButton>
        {action}
      </Group>
    </Paper>
  );
}

export default function PluginsPage() {
  const t = useLanguage();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const returnConnectorId = searchParams.get('connector');
  const [tab, setTab] = useState<PluginsTab>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [credentialTarget, setCredentialTarget] = useState<Connector | null>(null);
  const [credentialValues, setCredentialValues] = useState<Record<string, string>>({});
  const [disconnectTarget, setDisconnectTarget] = useState<Connector | null>(null);

  const connectorsQuery = useQuery({
    queryKey: CONNECTORS_QUERY_KEY,
    queryFn: fetchConnectors,
  });

  const returnStatusQuery = useQuery({
    queryKey: ['plugins', 'status', returnConnectorId],
    queryFn: () => fetchConnectorStatus(String(returnConnectorId)),
    enabled: Boolean(returnConnectorId),
    retry: false,
  });

  const returnStatusData = returnStatusQuery.data;
  useEffect(() => {
    if (!returnStatusData) return;
    void queryClient.invalidateQueries({ queryKey: CONNECTORS_QUERY_KEY });
  }, [returnStatusData, queryClient]);

  const statusMutation = useMutation({
    mutationFn: (id: string) => fetchConnectorStatus(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CONNECTORS_QUERY_KEY });
    },
  });

  const connectMutation = useMutation({
    mutationFn: ({
      connector,
      values,
      apiKey,
    }: {
      connector: Connector;
      values?: Record<string, string>;
      apiKey?: string;
    }) => connectConnector(connector, { values, apiKey }),
    onSuccess: (response) => {
      if (response.authorizationUrl) {
        window.location.assign(response.authorizationUrl);
        return;
      }
      void queryClient.invalidateQueries({ queryKey: CONNECTORS_QUERY_KEY });
      setCredentialTarget(null);
      setCredentialValues({});
    },
  });

  const disconnectMutation = useMutation({
    mutationFn: (connector: Connector) => disconnectConnector(connector.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CONNECTORS_QUERY_KEY });
      setDisconnectTarget(null);
      setSelectedId(null);
    },
  });

  const data = connectorsQuery.data;
  const connectors = useMemo(
    () => dedupeConnectors(Array.isArray(data?.connectors) ? data.connectors : []),
    [data],
  );
  const configured = Boolean(data?.configured);

  const connectionCount = connectors.filter((connector) => hasConnection(connector)).length;

  const visibleConnectors = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return connectors.filter((connector) => {
      if (tab === 'connected' && !hasConnection(connector)) return false;
      if (!needle) return true;
      const searchable = [
        connector.name,
        connector.id,
        connector.description,
        ...(connector.capabilities ?? []),
        ...(connector.chatActions ?? []).flatMap((action) => [
          action.name,
          action.description,
          actionTitle(action.name),
        ]),
      ]
        .filter((value): value is string => Boolean(value))
        .join(' ')
        .toLowerCase();
      return searchable.includes(needle);
    });
  }, [connectors, query, tab]);

  const selectedConnector = selectedId
    ? (connectors.find((connector) => connector.id === selectedId) ?? null)
    : null;
  const credentialFields = credentialTarget?.credentialInput?.fields ?? [];
  const credentialsComplete = credentialFields.every(
    (field) => field.required === false || Boolean(credentialValues[field.key]?.trim()),
  );

  function canConnect(connector: Connector): boolean {
    return configured && connector.available !== false;
  }

  function startConnect(connector: Connector) {
    connectMutation.reset();
    if (connector.authType === 'api_key' || connector.authType === 'custom_credential') {
      setCredentialValues({});
      setCredentialTarget(connector);
      setSelectedId(null);
      return;
    }
    connectMutation.mutate({ connector });
  }

  function refresh(connector: Connector) {
    statusMutation.reset();
    statusMutation.mutate(connector.id);
  }

  function closeCredentialModal() {
    connectMutation.reset();
    setCredentialTarget(null);
    setCredentialValues({});
  }

  function submitCredentials(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!credentialTarget || !credentialsComplete) return;
    connectMutation.mutate({
      connector: credentialTarget,
      values: credentialValues,
      apiKey: credentialValues.apiKey,
    });
  }

  const returnStatus = returnStatusData?.connection?.status;
  const returnColor =
    returnStatus === 'connected' ? 'green' : isRecoverableStatus(returnStatus) ? 'red' : 'yellow';
  const returnTitle =
    returnStatus === 'connected'
      ? t({ en: 'Connector connected', zh: '连接器已连接' })
      : isRecoverableStatus(returnStatus)
        ? t({ en: 'Connector authorization failed', zh: '连接器授权失败' })
        : t({ en: 'Waiting for connector authorization', zh: '等待连接器授权' });

  return (
    <Container size="lg" py="xl">
      <Stack gap="lg">
        <Group justify="space-between" align="flex-start" wrap="wrap" gap="md">
          <Stack gap={4}>
            <Title order={2}>{t({ en: 'Plugins', zh: '插件' })}</Title>
            <Text c="dimmed" size="sm">
              {t({
                en: 'Connect the apps Socrates can use in a conversation.',
                zh: '连接 Socrates 可以在对话中使用的应用。',
              })}
            </Text>
          </Stack>
        </Group>

        {data && !configured ? (
          <Alert
            color="yellow"
            icon={<AlertCircle size={18} />}
            title={t({ en: 'Connector service is not configured', zh: '连接器服务尚未配置' })}
          >
            {t({
              en: 'The server has no connector gateway credentials, so apps cannot be connected right now. The catalog is still shown for reference.',
              zh: '服务器没有连接网关凭据，因此暂时无法连接应用。目录仍会显示以供参考。',
            })}
          </Alert>
        ) : null}

        {returnConnectorId ? (
          <Alert
            color={returnStatusQuery.isError ? 'red' : returnColor}
            icon={<AlertCircle size={18} />}
            title={
              returnStatusQuery.isError
                ? t({ en: 'Could not check the connection', zh: '无法检查连接' })
                : returnTitle
            }
          >
            <Group justify="space-between" align="center" wrap="wrap" gap="sm">
              <Text size="sm">
                {returnStatusQuery.isPending
                  ? t({ en: 'Checking the pending connection…', zh: '正在检查待处理的连接…' })
                  : returnStatus === 'connected'
                    ? t({ en: 'The app is ready to use in chat.', zh: '此应用已可在对话中使用。' })
                    : isRecoverableStatus(returnStatus)
                      ? t({
                          en: 'Authorization did not complete. Try connecting again.',
                          zh: '授权未完成，请重新连接。',
                        })
                      : t({
                          en: 'Finish the authorization in the service, then refresh the status.',
                          zh: '请在服务中完成授权，然后刷新状态。',
                        })}
              </Text>
              <Button
                size="xs"
                variant="light"
                leftSection={<RefreshCw size={14} />}
                loading={returnStatusQuery.isFetching}
                onClick={() => void returnStatusQuery.refetch()}
              >
                {t({ en: 'Refresh status', zh: '刷新状态' })}
              </Button>
            </Group>
          </Alert>
        ) : null}

        {statusMutation.isError ? (
          <Alert color="red" icon={<AlertCircle size={18} />}>
            {readableError(statusMutation.error, t)}
          </Alert>
        ) : null}
        {connectMutation.isError && !credentialTarget && !selectedConnector ? (
          <Alert color="red" icon={<AlertCircle size={18} />}>
            {readableError(connectMutation.error, t)}
          </Alert>
        ) : null}
        {disconnectMutation.isError && !disconnectTarget ? (
          <Alert color="red" icon={<AlertCircle size={18} />}>
            {readableError(disconnectMutation.error, t)}
          </Alert>
        ) : null}

        <TextInput
          placeholder={t({ en: 'Search plugins', zh: '搜索插件' })}
          aria-label={t({ en: 'Search plugins', zh: '搜索插件' })}
          leftSection={<Search size={16} />}
          radius="xl"
          size="md"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />

        <Tabs value={tab} onChange={(value) => setTab(isPluginsTab(value) ? value : 'all')}>
          <Tabs.List>
            <Tabs.Tab
              value="all"
              rightSection={
                <Badge size="xs" variant="light" color="gray">
                  {connectors.length}
                </Badge>
              }
            >
              {t({ en: 'All apps', zh: '全部应用' })}
            </Tabs.Tab>
            <Tabs.Tab
              value="connected"
              rightSection={
                <Badge size="xs" variant="light" color="gray">
                  {connectionCount}
                </Badge>
              }
            >
              {t({ en: 'My connections', zh: '我的连接' })}
            </Tabs.Tab>
          </Tabs.List>
        </Tabs>

        {connectorsQuery.isPending ? (
          <Stack gap="sm">
            <Skeleton height={104} radius="md" />
            <Skeleton height={104} radius="md" />
            <Skeleton height={104} radius="md" />
            <Skeleton height={104} radius="md" />
          </Stack>
        ) : connectorsQuery.isError ? (
          <Alert
            color="red"
            icon={<AlertCircle size={18} />}
            title={t({ en: 'Could not load plugins', zh: '无法加载插件' })}
          >
            <Stack gap="xs" align="flex-start">
              <Text size="sm">{readableError(connectorsQuery.error, t)}</Text>
              <Button size="xs" variant="light" onClick={() => void connectorsQuery.refetch()}>
                {t({ en: 'Retry', zh: '重试' })}
              </Button>
            </Stack>
          </Alert>
        ) : connectors.length === 0 ? (
          <EmptyState
            icon={<Plug size={24} />}
            title={t({ en: 'No plugins available', zh: '暂无可用插件' })}
            description={t({
              en: 'The server returned an empty connector catalog. Check the connector service configuration.',
              zh: '服务器返回了空的连接器目录。请检查连接器服务配置。',
            })}
          />
        ) : visibleConnectors.length === 0 ? (
          <EmptyState
            icon={<Search size={24} />}
            title={
              tab === 'connected' && !query.trim()
                ? t({ en: 'No connected apps yet', zh: '还没有已连接的应用' })
                : t({ en: 'No matching plugins', zh: '没有匹配的插件' })
            }
            description={
              tab === 'connected' && !query.trim()
                ? t({
                    en: 'Browse all apps and connect one to use it in a chat.',
                    zh: '浏览全部应用并连接一个，即可在对话中使用。',
                  })
                : t({
                    en: 'Try a different search.',
                    zh: '请尝试其他关键词。',
                  })
            }
            action={
              tab === 'connected' && !query.trim() ? (
                <Button variant="default" onClick={() => setTab('all')}>
                  {t({ en: 'Browse all apps', zh: '浏览全部应用' })}
                </Button>
              ) : (
                <Button variant="default" onClick={() => setQuery('')}>
                  {t({ en: 'Clear search', zh: '清除搜索' })}
                </Button>
              )
            }
          />
        ) : (
          <Stack gap="sm">
            {visibleConnectors.map((connector) => (
              <ConnectorCard
                key={connector.id}
                connector={connector}
                t={t}
                connectable={canConnect(connector)}
                refreshing={statusMutation.isPending && statusMutation.variables === connector.id}
                onOpen={() => setSelectedId(connector.id)}
                onConnect={() => startConnect(connector)}
                onRefresh={() => refresh(connector)}
              />
            ))}
          </Stack>
        )}
      </Stack>

      <Modal
        opened={Boolean(selectedConnector)}
        onClose={() => {
          connectMutation.reset();
          setSelectedId(null);
        }}
        title={selectedConnector?.name ?? t({ en: 'Plugin', zh: '插件' })}
        centered
        size="lg"
      >
        {selectedConnector ? (
          <Stack gap="md">
            <Text size="sm" c="dimmed">
              {selectedConnector.description ||
                t({ en: 'No description provided.', zh: '未提供描述。' })}
            </Text>
            <Group gap="xs">
              {connectionBadge(selectedConnector, t) ? (
                <Badge variant="light" color={connectionBadge(selectedConnector, t)?.color}>
                  {connectionBadge(selectedConnector, t)?.label}
                </Badge>
              ) : null}
              <Badge variant="light" color="gray">
                {authMethodLabel(selectedConnector, t)}
              </Badge>
            </Group>

            <Divider />

            <Stack gap="xs">
              <Text fw={600}>{t({ en: 'Connection', zh: '连接' })}</Text>
              {hasConnection(selectedConnector) ? (
                <Stack gap={4}>
                  <Text size="sm">
                    {t({ en: 'Status', zh: '状态' })}:{' '}
                    {connectionBadge(selectedConnector, t)?.label ??
                      selectedConnector.connection?.status}
                  </Text>
                  {connectorAccount(selectedConnector) ? (
                    <Text size="sm">
                      {t({ en: 'Account', zh: '账户' })}: {connectorAccount(selectedConnector)}
                    </Text>
                  ) : null}
                  <Text size="sm">
                    {t({ en: 'Updated', zh: '更新时间' })}:{' '}
                    {formatConnectionDate(selectedConnector.connection?.updatedAt, t)}
                  </Text>
                  {selectedConnector.connection?.lastError ? (
                    <Alert color="red" icon={<AlertCircle size={18} />}>
                      {selectedConnector.connection.lastError}
                    </Alert>
                  ) : null}
                </Stack>
              ) : (
                <Text size="sm" c="dimmed">
                  {t({ en: 'Not connected yet.', zh: '尚未连接。' })}
                </Text>
              )}
              <Text size="sm" c="dimmed">
                {authMethodDescription(selectedConnector, t)}
              </Text>
            </Stack>

            {selectedConnector.capabilities?.length ? (
              <Stack gap="xs">
                <Text fw={600}>{t({ en: 'Capabilities', zh: '能力' })}</Text>
                <Group gap="xs">
                  {selectedConnector.capabilities.map((capability) => (
                    <Badge key={capability} variant="light" color="gray">
                      {capability}
                    </Badge>
                  ))}
                </Group>
              </Stack>
            ) : null}

            <Stack gap="xs">
              <Text fw={600}>{t({ en: 'Chat actions', zh: '聊天操作' })}</Text>
              {selectedConnector.chatActions?.length ? (
                <Stack gap="xs">
                  {selectedConnector.chatActions.map((action) => (
                    <Paper key={action.name} withBorder radius="sm" p="xs">
                      <Text size="sm" fw={500}>
                        {actionTitle(action.name)}
                      </Text>
                      <Text size="sm" c="dimmed">
                        {action.description}
                      </Text>
                    </Paper>
                  ))}
                </Stack>
              ) : (
                <Text size="sm" c="dimmed">
                  {t({
                    en: 'No chat actions are registered for this app.',
                    zh: '此应用暂未注册可在聊天中使用的操作。',
                  })}
                </Text>
              )}
            </Stack>

            {connectMutation.isError ? (
              <Alert color="red" icon={<AlertCircle size={18} />}>
                {readableError(connectMutation.error, t)}
              </Alert>
            ) : null}

            <Group justify="flex-end" gap="sm" wrap="wrap">
              <Button
                variant="default"
                onClick={() => {
                  connectMutation.reset();
                  setSelectedId(null);
                }}
              >
                {t({ en: 'Close', zh: '关闭' })}
              </Button>
              {hasConnection(selectedConnector) ? (
                <Button
                  variant="light"
                  leftSection={<RefreshCw size={16} />}
                  loading={
                    statusMutation.isPending && statusMutation.variables === selectedConnector.id
                  }
                  onClick={() => refresh(selectedConnector)}
                >
                  {t({ en: 'Refresh status', zh: '刷新状态' })}
                </Button>
              ) : null}
              {canConnect(selectedConnector) &&
              !isConnected(selectedConnector) &&
              !isAwaitingAuthorization(selectedConnector) ? (
                <Button
                  leftSection={<Link2 size={16} />}
                  onClick={() => startConnect(selectedConnector)}
                >
                  {isRecoverableStatus(selectedConnector.connection?.status)
                    ? t({ en: 'Reconnect', zh: '重新连接' })
                    : t({ en: 'Connect', zh: '连接' })}
                </Button>
              ) : null}
              {!canConnect(selectedConnector) && !hasConnection(selectedConnector) ? (
                <Text size="sm" c="dimmed">
                  {t({
                    en: 'Connector service is not configured on this server.',
                    zh: '此服务器尚未配置连接器服务。',
                  })}
                </Text>
              ) : null}
              {hasConnection(selectedConnector) ? (
                <Button
                  variant="light"
                  color="red"
                  leftSection={<Unplug size={16} />}
                  onClick={() => {
                    disconnectMutation.reset();
                    setDisconnectTarget(selectedConnector);
                  }}
                >
                  {t({ en: 'Disconnect', zh: '断开连接' })}
                </Button>
              ) : null}
            </Group>
          </Stack>
        ) : null}
      </Modal>

      <Modal
        opened={Boolean(credentialTarget)}
        onClose={closeCredentialModal}
        title={
          credentialTarget
            ? `${t({ en: 'Connect', zh: '连接' })} ${credentialTarget.name}`
            : t({ en: 'Connect plugin', zh: '连接插件' })
        }
        centered
      >
        {credentialTarget ? (
          <form onSubmit={submitCredentials}>
            <Stack gap="md">
              <Text size="sm" c="dimmed">
                {authMethodDescription(credentialTarget, t)}
              </Text>
              {connectMutation.isError ? (
                <Alert color="red" icon={<AlertCircle size={18} />}>
                  {readableError(connectMutation.error, t)}
                </Alert>
              ) : null}
              {credentialFields.length === 0 ? (
                <Alert color="red" icon={<AlertCircle size={18} />}>
                  {t({
                    en: 'The server did not describe the credential fields for this connector.',
                    zh: '服务器未说明此连接器所需的凭据字段。',
                  })}
                </Alert>
              ) : (
                credentialFields.map((field) => (
                  <TextInput
                    key={field.key}
                    label={field.label}
                    description={field.help}
                    type={field.type === 'password' ? 'password' : field.type || 'text'}
                    required={field.required !== false}
                    autoComplete="off"
                    value={credentialValues[field.key] ?? ''}
                    onChange={(event) =>
                      setCredentialValues((current) => ({
                        ...current,
                        [field.key]: event.currentTarget.value,
                      }))
                    }
                  />
                ))
              )}
              <Group justify="flex-end" gap="sm">
                <Button variant="default" type="button" onClick={closeCredentialModal}>
                  {t({ en: 'Cancel', zh: '取消' })}
                </Button>
                <Button
                  type="submit"
                  loading={connectMutation.isPending}
                  disabled={credentialFields.length === 0 || !credentialsComplete}
                >
                  {t({ en: 'Connect', zh: '连接' })}
                </Button>
              </Group>
            </Stack>
          </form>
        ) : null}
      </Modal>

      <Modal
        opened={Boolean(disconnectTarget)}
        onClose={() => {
          disconnectMutation.reset();
          setDisconnectTarget(null);
        }}
        title={t({ en: 'Disconnect this app?', zh: '断开此应用的连接？' })}
        centered
      >
        <Stack gap="md">
          <Text size="sm">
            {disconnectTarget
              ? t({
                  en: `Socrates will remove the stored connection for “${disconnectTarget.name}”. You can reconnect later.`,
                  zh: `Socrates 将移除“${disconnectTarget.name}”的已保存连接。你可以稍后重新连接。`,
                })
              : null}
          </Text>
          {disconnectMutation.isError ? (
            <Alert color="red" icon={<AlertCircle size={18} />}>
              {readableError(disconnectMutation.error, t)}
            </Alert>
          ) : null}
          <Group justify="flex-end" gap="sm">
            <Button
              variant="default"
              onClick={() => {
                disconnectMutation.reset();
                setDisconnectTarget(null);
              }}
            >
              {t({ en: 'Cancel', zh: '取消' })}
            </Button>
            <Button
              color="red"
              loading={disconnectMutation.isPending}
              onClick={() => {
                if (disconnectTarget) disconnectMutation.mutate(disconnectTarget);
              }}
            >
              {t({ en: 'Disconnect', zh: '断开连接' })}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Container>
  );
}
