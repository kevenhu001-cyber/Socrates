import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';
import { Typography } from '@heroui/react/typography';

import { Alert } from '../../ui/Alert';
import { TextInput } from '../../ui/Fields';
import { DirectoryEmpty, DirectorySearch, DirectorySegments } from '../workspace/DirectoryFrame';
import directory from '../workspace/directory.module.css';
import { useEffect, useMemo, useState, type ReactNode, type SubmitEvent } from 'react';
import { createPortal } from 'react-dom';

import { Badge } from '../../ui/Status';
import { Menu } from '../../ui/Menu';
import { Modal } from '../../ui/Modal';
import { useMediaQuery } from '@mantine/hooks';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useOutletContext, useSearchParams } from 'react-router';
import { useLanguage } from '../../lib/language';
import { warmRoute } from '../../lib/routeWarmup';
import { IconButton } from '../../ui/IconButton';
import { Skeleton, SkeletonGroup } from '../../ui/Skeleton';
import {
  AlertIcon,
  ArrowLeftIcon,
  ArrowUpRightIcon,
  ChevronDownIcon,
  EllipsisIcon,
  InfoIcon,
  PluginsIcon,
  PlusIcon,
  ReloadIcon,
  SearchIcon,
  SecurityIcon,
  UnlinkIcon,
} from '../../ui/icons';
import type { WorkspaceOutletContext } from '../../routes/workspace';
import { connectorMark, connectorMarkIsMono } from './connectorMarks';
import {
  CONNECTORS_QUERY_KEY,
  connectConnector,
  disconnectConnector,
  fetchConnectorStatus,
  fetchConnectors,
} from './api';
import { actionLabels } from './actionLabels';
import type { Connector, ConnectorAction, CredentialField, Translate } from './types';
import {
  actionTitle,
  authMethodDescription,
  authMethodLabel,
  connectionBadge,
  connectorAccount,
  dedupeConnectors,
  formatConnectionDate,
  hasConnection,
  hasChatActions,
  isAwaitingAuthorization,
  isConnected,
  isRecoverableStatus,
} from './utils';
import styles from './plugins.module.css';

type PluginsTab = 'all' | 'connected';

function readableError(error: unknown, t: Translate): string {
  return error instanceof Error && error.message
    ? error.message
    : t({ en: 'Something went wrong. Please try again.', zh: '出了点问题，请重试。' });
}

function connectorInitial(connector: Connector): string {
  return (connector.name || connector.id).trim().slice(0, 1).toUpperCase() || '?';
}

function ConnectorLogo({
  connector,
  large,
}: Readonly<{ connector: Connector; large?: boolean }>) {
  const key = connector.service || connector.id;
  const mark = connectorMark(key);
  return (
    <span
      className={styles.mark}
      data-large={large || undefined}
      data-mono={(mark && connectorMarkIsMono(key)) || undefined}
      aria-hidden
    >
      {mark ? (
        <img src={mark} loading={large ? 'eager' : 'lazy'} alt="" />
      ) : (
        connectorInitial(connector)
      )}
    </span>
  );
}

function toolLabel(action: ConnectorAction, t: Translate) {
  const en = actionTitle(action.name).replace(/([a-z])([A-Z])/g, '$1 $2');
  return t({ en, zh: actionLabels[action.name] || en });
}

function summary(connector: Connector, t: Translate) {
  /* Rows lead with what the connector can do; the individual tool names are
     one click away in the detail panel. Action names only stand in when the
     connector ships no description of its own. */
  if (connector.description) return connector.description;
  if (!connector.chatActions) return authMethodLabel(connector, t);
  if (!connector.chatActions.length)
    return t({ en: 'No chat tools · Manage connection', zh: '暂无对话工具，可管理连接' });
  return connector.chatActions
    .map((action) => toolLabel(action, t))
    .join(t({ en: ' · ', zh: '、' }));
}

function ConnectorRow({
  connector,
  t,
  connectable,
  connecting,
  refreshing,
  onOpen,
  onConnect,
  onRefresh,
}: Readonly<{
  connector: Connector;
  t: Translate;
  connectable: boolean;
  connecting: boolean;
  refreshing: boolean;
  onOpen: () => void;
  onConnect: () => void;
  onRefresh: () => void;
}>) {
  const status = connectionBadge(connector, t)?.label;
  const name = connector.name;
  const connected = isConnected(connector);
  let action = {
    Icon: InfoIcon,
    label: t({ en: `${name} unavailable, view details`, zh: `${name} 暂不可连接，查看详情` }),
    activate: onOpen,
  };
  if (connected) {
    action = {
      Icon: EllipsisIcon,
      label: t({ en: `Manage ${name}`, zh: `管理 ${name}` }),
      activate: onOpen,
    };
  } else if (isAwaitingAuthorization(connector)) {
    action = {
      Icon: ReloadIcon,
      label: t({ en: `Refresh ${name} status`, zh: `刷新 ${name} 状态` }),
      activate: onRefresh,
    };
  } else if (connectable) {
    action = {
      Icon: PlusIcon,
      label: isRecoverableStatus(connector.connection?.status)
        ? t({ en: `Reconnect ${name}`, zh: `重新连接 ${name}` })
        : t({ en: `Connect ${name}`, zh: `连接 ${name}` }),
      activate: onConnect,
    };
  }
  return (
    <li
      className={styles.row}
      data-connected={connected || undefined}
      data-status={connector.connection?.status}
    >
      <HeroButton variant="ghost" className={styles.rowDetails} onClick={onOpen}>
        <ConnectorLogo connector={connector} />
        <span className={styles.rowText}>
          <span className={styles.rowName}>
            <span className={styles.rowTitle}>{name}</span>
            {status && <small> · {status}</small>}
          </span>
          <span className={styles.description}>{summary(connector, t)}</span>
        </span>
      </HeroButton>
      <IconButton
        className={styles.rowAction}
        isPending={connecting || refreshing}
        onClick={action.activate}
        label={action.label}
        tooltip={action.label}
      >
        <action.Icon />
      </IconButton>
    </li>
  );
}

function PluginListSkeleton({ label }: Readonly<{ label: string }>) {
  return (
    <SkeletonGroup className={styles.loadingGrid} role="status" aria-label={label}>
      {Array.from({ length: 6 }, (_, index) => (
        <div className={styles.loadingRow} aria-hidden="true" key={index}>
          <Skeleton className={styles.loadingMark} />
          <div className={styles.loadingText}>
            <Skeleton className={styles.loadingTitle} />
            <Skeleton className={styles.loadingLine} data-width="88" />
            <Skeleton className={styles.loadingLine} data-width="62" />
          </div>
        </div>
      ))}
    </SkeletonGroup>
  );
}

function returnStatusColor(status: string | undefined): 'green' | 'red' | 'yellow' {
  if (status === 'connected') return 'green';
  if (isRecoverableStatus(status)) return 'red';
  return 'yellow';
}

function returnStatusTitle(status: string | undefined, t: Translate): string {
  if (status === 'connected') return t({ en: 'Connector connected', zh: '连接器已连接' });
  if (isRecoverableStatus(status)) {
    return t({ en: 'Connector authorization failed', zh: '连接器授权失败' });
  }
  return t({ en: 'Waiting for connector authorization', zh: '等待连接器授权' });
}

function returnStatusMessage(
  pending: boolean,
  status: string | undefined,
  t: Translate,
): string {
  if (pending) {
    return t({ en: 'Checking the pending connection…', zh: '正在检查待处理的连接…' });
  }
  if (status === 'connected') {
    return t({ en: 'The app is ready to use in chat.', zh: '此应用已可在对话中使用。' });
  }
  if (isRecoverableStatus(status)) {
    return t({
      en: 'Authorization did not complete. Try connecting again.',
      zh: '授权未完成，请重新连接。',
    });
  }
  return t({
    en: 'Finish the authorization in the service, then refresh the status.',
    zh: '请在服务中完成授权，然后刷新状态。',
  });
}

function connectorConnectError({
  connectFailed,
  connectError,
  connectConnectorId,
  hasCredentialTarget,
  statusFailed,
  statusError,
  statusConnectorId,
  connectorId,
  t,
}: Readonly<{
  connectFailed: boolean;
  connectError: unknown;
  connectConnectorId: string | undefined;
  hasCredentialTarget: boolean;
  statusFailed: boolean;
  statusError: unknown;
  statusConnectorId: string | undefined;
  connectorId: string;
  t: Translate;
}>): string | null {
  if (connectFailed && !hasCredentialTarget && connectConnectorId === connectorId) {
    return readableError(connectError, t);
  }
  if (statusFailed && statusConnectorId === connectorId) {
    return readableError(statusError, t);
  }
  return null;
}

function connectButtonLabel(status: string | undefined, t: Translate): string {
  return isRecoverableStatus(status)
    ? t({ en: 'Reconnect', zh: '重新连接' })
    : t({ en: 'Connect', zh: '连接' });
}

function connectorAboutText(
  connector: Connector,
  actions: readonly ConnectorAction[] | undefined,
  t: Translate,
): string {
  if (actions?.length) {
    return t({
      zh: `通过 ${connector.name}，你可以在对话里${summary(connector, t)}。`,
      en: `In chat, use ${connector.name} to ${actions.map((a) => toolLabel(a, t).toLowerCase()).join(', ')}.`,
    });
  }
  if (actions) {
    return t({
      zh: '此应用暂未提供对话工具。你仍然可以在下方管理已有连接。',
      en: 'No chat tools are available. You can still manage this connection below.',
    });
  }
  return (
    connector.description ||
    t({
      en: 'The server did not report which tools are available.',
      zh: '服务器尚未提供工具清单。',
    })
  );
}

function ReturnConnectorAlert({
  isError,
  isPending,
  isFetching,
  status,
  onRefresh,
  t,
}: Readonly<{
  isError: boolean;
  isPending: boolean;
  isFetching: boolean;
  status: string | undefined;
  onRefresh: () => void;
  t: Translate;
}>) {
  return (
    <Alert
      color={isError ? 'red' : returnStatusColor(status)}
      icon={<AlertIcon size={18} />}
      title={
        isError
          ? t({ en: 'Could not check the connection', zh: '无法检查连接' })
          : returnStatusTitle(status, t)
      }
    >
      <div
        className="flex"
        style={{
          gap: '0.75rem',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
        }}
      >
        <Typography.Paragraph size="sm">
          {returnStatusMessage(isPending, status, t)}
        </Typography.Paragraph>
        <HeroButton
          variant="secondary"
          size="sm"
          isPending={isFetching}
          onPress={onRefresh}
        >
          {isFetching ? (
            <HeroSpinner size="sm" color="current" />
          ) : (
            <ReloadIcon size={16} />
          )}
          {t({ en: 'Refresh status', zh: '刷新状态' })}
        </HeroButton>
      </div>
    </Alert>
  );
}

function PluginsHeader({
  mobile,
  search,
  connectionCandidates,
  loading,
  onSelect,
  t,
}: Readonly<{
  mobile: boolean;
  search: ReactNode;
  connectionCandidates: readonly Connector[];
  loading: boolean;
  onSelect: (id: string) => void;
  t: Translate;
}>) {
  let emptyLabel: string;
  if (loading) emptyLabel = t({ en: 'Loading plugins…', zh: '正在加载插件…' });
  else emptyLabel = t({ en: 'No plugins to connect', zh: '没有可连接的插件' });
  return (
    <header className={styles.header} data-directory-header>
      <Typography.Heading level={1} className={styles.title}>
        {t({ en: 'Plugins', zh: '插件' })}
      </Typography.Heading>
      {!mobile && search}
      <div className={styles.headerActions}>
        <Menu position="bottom-end" width={256} classNames={{ dropdown: styles.addMenu }}>
          <Menu.Target>
            <HeroButton
              variant="secondary"
              size="lg"
              className={styles.addPlugin}
              aria-label={t({ en: 'Add plugin', zh: '添加插件' })}
            >
              {t({ en: 'Add', zh: '添加' })}
              <ChevronDownIcon size={20} aria-hidden />
            </HeroButton>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Label>{t({ en: 'Connect a plugin', zh: '连接插件' })}</Menu.Label>
            {connectionCandidates.map((connector) => (
              <Menu.Item key={connector.id} onClick={() => onSelect(connector.id)}>
                {connector.name}
              </Menu.Item>
            ))}
            {!connectionCandidates.length && <Menu.Label>{emptyLabel}</Menu.Label>}
          </Menu.Dropdown>
        </Menu>
      </div>
    </header>
  );
}

function PluginsErrorAlerts({
  status,
  connect,
  disconnect,
  hasCredentialTarget,
  hasSelectedConnector,
  hasDisconnectTarget,
  t,
}: Readonly<{
  status: { failed: boolean; error: unknown };
  connect: { failed: boolean; error: unknown };
  disconnect: { failed: boolean; error: unknown };
  hasCredentialTarget: boolean;
  hasSelectedConnector: boolean;
  hasDisconnectTarget: boolean;
  t: Translate;
}>) {
  return (
    <>
      {status.failed ? (
        <Alert color="red" icon={<AlertIcon size={18} />}>
          {readableError(status.error, t)}
        </Alert>
      ) : null}
      {connect.failed && !hasCredentialTarget && !hasSelectedConnector ? (
        <Alert color="red" icon={<AlertIcon size={18} />}>
          {readableError(connect.error, t)}
        </Alert>
      ) : null}
      {disconnect.failed && !hasDisconnectTarget ? (
        <Alert color="red" icon={<AlertIcon size={18} />}>
          {readableError(disconnect.error, t)}
        </Alert>
      ) : null}
    </>
  );
}

function PluginsRefetchAlert({
  onRetry,
  t,
}: Readonly<{ onRetry: () => void; t: Translate }>) {
  return (
    <Alert
      color="red"
      role="alert"
      title={t({
        en: 'Could not refresh. Showing your last loaded results.',
        zh: '刷新失败，仍显示上次加载的结果。',
      })}
    >
      <HeroButton variant="secondary" size="sm" onPress={onRetry}>
        {t({ en: 'Retry', zh: '重试' })}
      </HeroButton>
    </Alert>
  );
}

function PluginsLoadError({
  error,
  onRetry,
  t,
}: Readonly<{ error: unknown; onRetry: () => void; t: Translate }>) {
  return (
    <Alert
      color="red"
      icon={<AlertIcon size={18} />}
      title={t({ en: 'Could not load plugins', zh: '无法加载插件' })}
    >
      <div className="flex flex-col" style={{ gap: '0.5rem', alignItems: 'flex-start' }}>
        <Typography.Paragraph size="sm">{readableError(error, t)}</Typography.Paragraph>
        <HeroButton variant="secondary" size="sm" onPress={onRetry}>
          {t({ en: 'Retry', zh: '重试' })}
        </HeroButton>
      </div>
    </Alert>
  );
}

function NoPluginsAvailable({ t }: Readonly<{ t: Translate }>) {
  return (
    <DirectoryEmpty
      icon={<PluginsIcon size={24} />}
      title={t({ en: 'No plugins available', zh: '暂无可用插件' })}
      description={t({
        en: 'No plugins with chat tools are available. Manage existing apps in My connections.',
        zh: '当前没有提供对话工具的插件。已有连接可在“我的连接”中管理。',
      })}
    />
  );
}

function NoMatchingPlugins({
  tab,
  query,
  onBrowse,
  onClear,
  t,
}: Readonly<{
  tab: PluginsTab;
  query: string;
  onBrowse: () => void;
  onClear: () => void;
  t: Translate;
}>) {
  const connectedEmpty = tab === 'connected' && !query.trim();
  let title: string;
  let description: string;
  let action: ReactNode;
  if (connectedEmpty) {
    title = t({ en: 'No connected apps yet', zh: '还没有已连接的应用' });
    description = t({
      en: 'Browse all apps and connect one to use it in a chat.',
      zh: '浏览全部应用并连接一个，即可在对话中使用。',
    });
    action = (
      <HeroButton variant="secondary" onPress={onBrowse}>
        {t({ en: 'Browse all apps', zh: '浏览全部应用' })}
      </HeroButton>
    );
  } else {
    title = t({ en: 'No matching plugins', zh: '没有匹配的插件' });
    description = t({ en: 'Try a different search.', zh: '请尝试其他关键词。' });
    action = (
      <HeroButton variant="secondary" onPress={onClear}>
        {t({ en: 'Clear search', zh: '清除搜索' })}
      </HeroButton>
    );
  }
  return (
    <DirectoryEmpty
      icon={<SearchIcon size={24} />}
      title={title}
      description={description}
      action={action}
    />
  );
}

function PluginsList({
  visibleConnectors,
  tab,
  query,
  fetching,
  connectionsLabel,
  renderConnector,
  t,
}: Readonly<{
  visibleConnectors: readonly Connector[];
  tab: PluginsTab;
  query: string;
  fetching: boolean;
  connectionsLabel: string;
  renderConnector: (connector: Connector) => ReactNode;
  t: Translate;
}>) {
  let title: string;
  if (query.trim()) title = t({ en: 'Search results', zh: '搜索结果' });
  else if (tab === 'connected') title = connectionsLabel;
  else title = t({ en: 'Browse plugins', zh: '浏览插件' });
  return (
    <>
      <div className={styles.resultsHead}>
        <Typography.Heading level={2} className={styles.sectionTitle}>
          {title}
        </Typography.Heading>
        <span className={styles.count} aria-hidden="true">
          {visibleConnectors.length}
        </span>
      </div>
      <ul className={styles.list} aria-busy={fetching || undefined}>
        {visibleConnectors.map((connector) => renderConnector(connector))}
      </ul>
    </>
  );
}

function PluginsResults({
  pending,
  error,
  refetchError,
  fetching,
  hasData,
  connectors,
  visibleConnectors,
  tab,
  query,
  connectionsLabel,
  onRetry,
  onBrowse,
  onClear,
  renderConnector,
  t,
}: Readonly<{
  pending: boolean;
  error: unknown;
  refetchError: boolean;
  fetching: boolean;
  hasData: boolean;
  connectors: readonly Connector[];
  visibleConnectors: readonly Connector[];
  tab: PluginsTab;
  query: string;
  connectionsLabel: string;
  onRetry: () => void;
  onBrowse: () => void;
  onClear: () => void;
  renderConnector: (connector: Connector) => ReactNode;
  t: Translate;
}>) {
  let content: ReactNode;
  if (pending) {
    content = <PluginListSkeleton label={t({ en: 'Loading plugins', zh: '正在加载插件' })} />;
  } else if (error && !hasData) {
    content = <PluginsLoadError error={error} onRetry={onRetry} t={t} />;
  } else if (tab === 'all' && !connectors.some(hasChatActions)) {
    content = <NoPluginsAvailable t={t} />;
  } else if (visibleConnectors.length === 0) {
    content = (
      <NoMatchingPlugins
        tab={tab}
        query={query}
        onBrowse={onBrowse}
        onClear={onClear}
        t={t}
      />
    );
  } else {
    content = (
      <PluginsList
        visibleConnectors={visibleConnectors}
        tab={tab}
        query={query}
        fetching={fetching}
        connectionsLabel={connectionsLabel}
        renderConnector={renderConnector}
        t={t}
      />
    );
  }
  return (
    <div className={styles.results}>
      {refetchError && hasData && <PluginsRefetchAlert onRetry={onRetry} t={t} />}
      {content}
    </div>
  );
}

function CredentialModal({
  target,
  fields,
  values,
  complete,
  pending,
  failed,
  error,
  onChange,
  onSubmit,
  onClose,
  t,
}: Readonly<{
  target: Connector | null;
  fields: readonly CredentialField[];
  values: Record<string, string>;
  complete: boolean;
  pending: boolean;
  failed: boolean;
  error: unknown;
  onChange: (key: string, value: string) => void;
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void;
  onClose: () => void;
  t: Translate;
}>) {
  let title: string;
  if (target) title = `${t({ en: 'Connect', zh: '连接' })} ${target.name}`;
  else title = t({ en: 'Connect plugin', zh: '连接插件' });
  return (
    <Modal opened={Boolean(target)} onClose={onClose} title={title} centered>
      {target ? (
        <form onSubmit={onSubmit}>
          <div className="flex flex-col" style={{ gap: '1rem' }}>
            <Typography.Paragraph size="sm" color="muted">
              {authMethodDescription(target, t)}
            </Typography.Paragraph>
            {failed ? (
              <Alert color="red" icon={<AlertIcon size={18} />}>
                {readableError(error, t)}
              </Alert>
            ) : null}
            {fields.length === 0 ? (
              <Alert color="red" icon={<AlertIcon size={18} />}>
                {t({
                  en: 'The server did not describe the credential fields for this connector.',
                  zh: '服务器未说明此连接器所需的凭据字段。',
                })}
              </Alert>
            ) : (
              fields.map((field) => (
                <TextInput
                  key={field.key}
                  label={field.label}
                  description={field.help}
                  type={field.type === 'password' ? 'password' : field.type || 'text'}
                  required={field.required !== false}
                  autoComplete="off"
                  value={values[field.key] ?? ''}
                  onChange={(event) => onChange(field.key, event.currentTarget.value)}
                />
              ))
            )}
            <div
              className="flex items-center flex-wrap"
              style={{ gap: '0.75rem', justifyContent: 'flex-end' }}
            >
              <HeroButton variant="secondary" type="button" onPress={onClose}>
                {t({ en: 'Cancel', zh: '取消' })}
              </HeroButton>
              <HeroButton
                type="submit"
                isPending={pending}
                isDisabled={fields.length === 0 || !complete}
              >
                {pending ? <HeroSpinner size="sm" color="current" /> : null}
                {t({ en: 'Connect', zh: '连接' })}
              </HeroButton>
            </div>
          </div>
        </form>
      ) : null}
    </Modal>
  );
}

function DisconnectModal({
  target,
  pending,
  failed,
  error,
  onClose,
  onConfirm,
  t,
}: Readonly<{
  target: Connector | null;
  pending: boolean;
  failed: boolean;
  error: unknown;
  onClose: () => void;
  onConfirm: () => void;
  t: Translate;
}>) {
  return (
    <Modal
      opened={Boolean(target)}
      onClose={onClose}
      title={t({ en: 'Disconnect this app?', zh: '断开此应用的连接？' })}
      centered
    >
      <div className="flex flex-col" style={{ gap: '1rem' }}>
        <Typography.Paragraph size="sm">
          {target
            ? t({
                en: `Socrates will remove the stored connection for “${target.name}”. You can reconnect later.`,
                zh: `Socrates 将移除“${target.name}”的已保存连接。你可以稍后重新连接。`,
              })
            : null}
        </Typography.Paragraph>
        {failed ? (
          <Alert color="red" icon={<AlertIcon size={18} />}>
            {readableError(error, t)}
          </Alert>
        ) : null}
        <div
          className="flex items-center flex-wrap"
          style={{ gap: '0.75rem', justifyContent: 'flex-end' }}
        >
          <HeroButton variant="secondary" onPress={onClose}>
            {t({ en: 'Cancel', zh: '取消' })}
          </HeroButton>
          <HeroButton variant="danger" isPending={pending} onPress={onConfirm}>
            {pending ? <HeroSpinner size="sm" color="current" /> : null}
            {t({ en: 'Disconnect', zh: '断开连接' })}
          </HeroButton>
        </div>
      </div>
    </Modal>
  );
}

export { ignoreViewOnlySearch as shouldRevalidate } from '../../lib/routeWarmup';

export function clientLoader({ request }: { request: Request }) {
  return warmRoute(request, (client) =>
    client.query({ queryKey: CONNECTORS_QUERY_KEY, queryFn: fetchConnectors }).catch(() => undefined),
  );
}

export default function PluginsPage() {
  const t = useLanguage();
  const queryClient = useQueryClient();
  const mobileHeaderSlot = useOutletContext<WorkspaceOutletContext | undefined>()?.mobileHeaderSlot;
  const mobile = useMediaQuery('(max-width: 47.999em)', undefined, {
    getInitialValueInEffect: false,
  });
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedId = searchParams.get('app');
  function setSelectedId(id: string | null) {
    const params = new URLSearchParams(searchParams);
    if (id) params.set('app', id);
    else params.delete('app');
    setSearchParams(params, { replace: !id });
  }
  const returnConnectorId = searchParams.get('connector');
  const [tab, setTab] = useState<PluginsTab>('all');
  const [query, setQuery] = useState('');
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

  const visibleConnectors = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return connectors.filter((connector) => {
      if (tab === 'connected' ? !hasConnection(connector) : !hasChatActions(connector))
        return false;
      if (!needle) return true;
      const searchable = [
        connector.name,
        connector.id,
        summary(connector, t),
        ...(connector.chatActions ? [] : [connector.description]),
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
  }, [connectors, query, tab, t]);

  const selectedConnector = selectedId
    ? (connectors.find(
        (connector) =>
          connector.id === selectedId && (hasChatActions(connector) || hasConnection(connector)),
      ) ?? null)
    : null;
  const credentialFields = credentialTarget?.credentialInput?.fields ?? [];
  const credentialsComplete = credentialFields.every(
    (field) => field.required === false || Boolean(credentialValues[field.key]?.trim()),
  );

  function canConnect(connector: Connector): boolean {
    return configured && connector.available !== false && hasChatActions(connector);
  }

  function startConnect(connector: Connector) {
    connectMutation.reset();
    if (connector.authType === 'api_key' || connector.authType === 'custom_credential') {
      setCredentialValues({});
      setCredentialTarget(connector);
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

  function submitCredentials(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!credentialTarget || !credentialsComplete) return;
    connectMutation.mutate({
      connector: credentialTarget,
      values: credentialValues,
      apiKey: credentialValues.apiKey,
    });
  }

  const returnStatus = returnStatusData?.connection?.status;

  function closeDetail() {
    connectMutation.reset();
    setSelectedId(null);
  }

  const detail = selectedConnector && (
    <ConnectorDetail
      connector={selectedConnector}
      connectable={canConnect(selectedConnector)}
      connecting={connectMutation.isPending}
      connectError={connectorConnectError({
        connectFailed: connectMutation.isError,
        connectError: connectMutation.error,
        connectConnectorId: connectMutation.variables?.connector.id,
        hasCredentialTarget: Boolean(credentialTarget),
        statusFailed: statusMutation.isError,
        statusError: statusMutation.error,
        statusConnectorId: statusMutation.variables,
        connectorId: selectedConnector.id,
        t,
      })}
      refreshing={statusMutation.isPending && statusMutation.variables === selectedConnector.id}
      onBack={closeDetail}
      onConnect={() => startConnect(selectedConnector)}
      onRefresh={() => refresh(selectedConnector)}
      onDisconnect={() => {
        disconnectMutation.reset();
        setDisconnectTarget(selectedConnector);
      }}
      onPrompt={(prompt) => void navigate('/', { state: { composePrompt: prompt } })}
      t={t}
    />
  );
  const search = (
    <DirectorySearch
      className={styles.headerSearch}
      label={t({ en: 'Search plugins', zh: '搜索插件' })}
      value={query}
      onChange={setQuery}
    />
  );
  const connectionsLabel = t({ en: 'My connections', zh: '我的连接' });
  const manageMenu = (
    <Menu position="bottom-end" width={200}>
      <Menu.Target>
        <HeroButton
          variant="ghost"
          type="button"
          className={styles.manageButton}
          aria-label={t({ en: 'Plugin settings', zh: '插件设置' })}
        >
          <span>{t({ en: 'Manage', zh: '管理' })}</span>
          <ArrowUpRightIcon size={15} aria-hidden />
        </HeroButton>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item
          leftSection={<ReloadIcon size={16} />}
          onClick={() => void connectorsQuery.refetch()}
        >
          {t({ en: 'Refresh plugins', zh: '刷新插件' })}
        </Menu.Item>
        <Menu.Item
          leftSection={<PluginsIcon size={16} />}
          onClick={() => {
            setQuery('');
            setTab('connected');
          }}
        >
          {connectionsLabel}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
  const connectionCandidates = connectors.filter(
    (connector) =>
      canConnect(connector) && !isConnected(connector) && !isAwaitingAuthorization(connector),
  );
  const heading = (
    <PluginsHeader
      mobile={mobile}
      search={search}
      connectionCandidates={connectionCandidates}
      loading={connectorsQuery.isFetching}
      onSelect={setSelectedId}
      t={t}
    />
  );
  return (
    <div className={`${directory.page} ${styles.page}`} data-plugins-index>
      {detail && !mobile ? (
        detail
      ) : (
        <div
          className={['flex flex-col', styles.body].filter(Boolean).join(' ')}
          style={{ gap: 8 }}
        >
          {mobile && mobileHeaderSlot ? createPortal(heading, mobileHeaderSlot) : heading}
          {mobile && <div className={styles.mobileSearch}>{search}</div>}

          {data && !configured ? (
            <Alert
              color="yellow"
              icon={<AlertIcon size={18} />}
              title={t({ en: 'Connector service is not configured', zh: '连接器服务尚未配置' })}
            >
              {t({
                en: 'The server has no connector gateway credentials, so apps cannot be connected right now. The catalog is still shown for reference.',
                zh: '服务器没有连接网关凭据，因此暂时无法连接应用。目录仍会显示以供参考。',
              })}
            </Alert>
          ) : null}

          {returnConnectorId ? (
            <ReturnConnectorAlert
              isError={returnStatusQuery.isError}
              isPending={returnStatusQuery.isPending}
              isFetching={returnStatusQuery.isFetching}
              status={returnStatus}
              onRefresh={() => void returnStatusQuery.refetch()}
              t={t}
            />
          ) : null}

          <PluginsErrorAlerts
            status={{ failed: statusMutation.isError, error: statusMutation.error }}
            connect={{ failed: connectMutation.isError, error: connectMutation.error }}
            disconnect={{ failed: disconnectMutation.isError, error: disconnectMutation.error }}
            hasCredentialTarget={Boolean(credentialTarget)}
            hasSelectedConnector={Boolean(selectedConnector)}
            hasDisconnectTarget={Boolean(disconnectTarget)}
            t={t}
          />

          <div className={styles.toolbar}>
            <DirectorySegments
              value={tab}
              onChange={(value) => setTab(value)}
              aria-label={t({ en: 'Plugin directory', zh: '插件目录' })}
            >
              <DirectorySegments.Option value="all">
                {t({ en: 'All apps', zh: '目录' })}
              </DirectorySegments.Option>
              <DirectorySegments.Option value="connected">
                {connectionsLabel}
              </DirectorySegments.Option>
            </DirectorySegments>
            {manageMenu}
          </div>

          <PluginsResults
            pending={connectorsQuery.isPending}
            error={connectorsQuery.error}
            refetchError={connectorsQuery.isRefetchError}
            fetching={connectorsQuery.isFetching}
            hasData={Boolean(data)}
            connectors={connectors}
            visibleConnectors={visibleConnectors}
            tab={tab}
            query={query}
            connectionsLabel={connectionsLabel}
            onRetry={() => void connectorsQuery.refetch()}
            onBrowse={() => setTab('all')}
            onClear={() => setQuery('')}
            renderConnector={(connector) => (
              <ConnectorRow
                key={connector.id}
                connector={connector}
                t={t}
                connectable={canConnect(connector)}
                connecting={
                  connectMutation.isPending &&
                  connectMutation.variables?.connector.id === connector.id
                }
                refreshing={
                  statusMutation.isPending && statusMutation.variables === connector.id
                }
                onOpen={() => setSelectedId(connector.id)}
                onConnect={() => startConnect(connector)}
                onRefresh={() => refresh(connector)}
              />
            )}
            t={t}
          />
        </div>
      )}

      {mobile && (
        <Modal
          opened={Boolean(detail)}
          fullScreen
          onClose={closeDetail}
          withCloseButton={false}
          aria-label={selectedConnector?.name}
          classNames={{ content: styles.detailModal, body: styles.detailSheet }}
        >
          {detail}
        </Modal>
      )}

      <CredentialModal
        target={credentialTarget}
        fields={credentialFields}
        values={credentialValues}
        complete={credentialsComplete}
        pending={connectMutation.isPending}
        failed={connectMutation.isError}
        error={connectMutation.error}
        onChange={(key, value) =>
          setCredentialValues((current) => ({ ...current, [key]: value }))
        }
        onSubmit={submitCredentials}
        onClose={closeCredentialModal}
        t={t}
      />

      <DisconnectModal
        target={disconnectTarget}
        pending={disconnectMutation.isPending}
        failed={disconnectMutation.isError}
        error={disconnectMutation.error}
        onClose={() => {
          disconnectMutation.reset();
          setDisconnectTarget(null);
        }}
        onConfirm={() => {
          if (disconnectTarget) disconnectMutation.mutate(disconnectTarget);
        }}
        t={t}
      />
    </div>
  );
}

// Examples are anchored to reviewed tools, never to a provider's wider API.
const examples: Record<string, { zh: string; en: string }> = {
  'github.get_current_user': {
    zh: '我现在连接的是哪个 GitHub 账号？',
    en: 'Which GitHub account is connected?',
  },
  'gitlab.get_current_user': {
    zh: '帮我核对 GitLab 账号的用户名和个人资料。',
    en: 'Check my connected GitLab username and profile.',
  },
  'gmail.search_threads': {
    zh: '在 Gmail 中找出最近的会议邀请，按日期整理。',
    en: 'Find recent meeting invitations in Gmail and sort them by date.',
  },
  'qq_mail.search_threads': {
    zh: '在 QQ 邮箱里搜索与报销相关的邮件，列出待办事项。',
    en: 'Search QQ Mail for reimbursement threads and summarize my next steps.',
  },
  'google_calendar.list_events': {
    zh: '根据明天的 Google 日历，找出适合专心工作的一小时。',
    en: 'Find a free hour for focused work in my Google Calendar tomorrow.',
  },
  'todoist.list_tasks': {
    zh: '把 Todoist 里今天到期的任务按优先级排好。',
    en: 'Prioritize my Todoist tasks due today.',
  },
  'amap.search_places': {
    zh: '用高德地图找几家西安交通大学附近的咖啡馆。',
    en: 'Find coffee shops near Xi’an Jiaotong University with Amap.',
  },
  'zhihu.hot_list': {
    zh: '今天知乎热榜上有哪些科技话题？',
    en: 'Which tech topics are trending on Zhihu today?',
  },
};

function ConnectorDetail({
  connector,
  connectable,
  connecting,
  connectError,
  refreshing,
  onBack,
  onConnect,
  onRefresh,
  onDisconnect,
  onPrompt,
  t,
}: Readonly<{
  connector: Connector;
  connectable: boolean;
  connecting: boolean;
  connectError: string | null;
  refreshing: boolean;
  onBack: () => void;
  onConnect: () => void;
  onRefresh: () => void;
  onDisconnect: () => void;
  onPrompt: (prompt: string) => void;
  t: Translate;
}>) {
  const { name, chatActions: actions } = connector;
  const connected = isConnected(connector);
  const badge = connectionBadge(connector, t);
  const ready = connected && connector.available !== false && Boolean(actions?.length);
  const showConnect = connectable && !connected && !isAwaitingAuthorization(connector);
  const prompts =
    actions?.slice(0, 3).map((action) => {
      const example = examples[action.name];
      if (example) return t(example);
      const label = toolLabel(action, t);
      return t({
        zh: `用 ${name} ${label}，缺少必要信息时先问我。`,
        en: `Use ${name} to ${label.toLowerCase()}. Ask me for missing details first.`,
      });
    }) ?? [];
  let primaryAction: ReactNode = null;
  if (showConnect) {
    primaryAction = (
      <HeroButton isPending={connecting} onPress={onConnect}>
        {connecting ? <HeroSpinner size="sm" color="current" /> : null}
        {connectButtonLabel(connector.connection?.status, t)}
      </HeroButton>
    );
  } else if (ready) {
    primaryAction = (
      <HeroButton onPress={() => onPrompt(prompts[0])}>
        {t({ en: 'Try now', zh: '立即试用' })}
      </HeroButton>
    );
  }

  return (
    <>
      <nav className={styles.crumb} aria-label={t({ en: 'Plugin navigation', zh: '插件导航' })}>
        <HeroButton variant="ghost" onClick={onBack} data-autofocus>
          <ArrowLeftIcon size={18} />
          {t({ en: 'Plugins', zh: '插件' })}
        </HeroButton>
        <span aria-hidden>/</span>
        <span aria-current="page">{name}</span>
      </nav>
      <article className={styles.detail}>
        <div className={styles.detailHead}>
          <ConnectorLogo connector={connector} large />
          <div className={styles.detailHeadText}>
            <Typography.Heading level={1} className={styles.title}>
              {name}
            </Typography.Heading>
            <Typography.Paragraph size="sm" color="muted">
              {summary(connector, t)}
            </Typography.Paragraph>
          </div>
          {primaryAction}
        </div>

        {connectError && (
          <Alert color="red" icon={<AlertIcon size={18} />}>
            {connectError}
          </Alert>
        )}
        {prompts.length > 0 && (
          <section
            className={styles.promptList}
            aria-label={t({ en: 'Try asking', zh: '试着这样问' })}
          >
            {prompts.map((prompt) =>
              ready ? (
                <HeroButton
                  variant="ghost"
                  key={prompt}
                  className={styles.promptRow}
                  onClick={() => onPrompt(prompt)}
                >
                  <span>{prompt}</span>
                  <ArrowUpRightIcon size={17} aria-hidden />
                </HeroButton>
              ) : (
                <div className={styles.promptRow} key={prompt}>
                  {prompt}
                </div>
              ),
            )}
          </section>
        )}

        <section className={styles.detailSection}>
          <Typography.Heading level={2} className={styles.sectionTitle}>
            {t({ en: 'About', zh: '关于' })}
          </Typography.Heading>
          <p>{connectorAboutText(connector, actions, t)}</p>
          {actions?.length ? (
            <p>
              {ready
                ? t({
                    en: 'Choose an example to place it in your draft. Review and edit it before sending.',
                    zh: '选择上方示例，即可将问题填入输入框。你可以先修改，再决定是否发送。',
                  })
                : t({
                    en: 'Once connected, mention this app and the details of your request in chat.',
                    zh: '连接后，在对话里提到应用名，并说明你想查询的内容。',
                  })}
            </p>
          ) : null}
        </section>

        <section className={styles.detailSection}>
          <div className={styles.toolHeader}>
            <Typography.Heading level={2} className={styles.sectionTitle}>
              {t({ en: 'Available tools', zh: '可用工具' })}{' '}
              {actions && <span>{actions.length}</span>}
            </Typography.Heading>
            {badge ? (
              <Badge variant="light" color={badge.color} radius="xl">
                {badge.label}
              </Badge>
            ) : (
              <Typography.Paragraph size="sm" color="muted">
                {t({ en: 'Not connected', zh: '未连接' })}
              </Typography.Paragraph>
            )}
          </div>
          {actions?.map((action) => (
            <div key={action.name} className={styles.tool}>
              <strong>{toolLabel(action, t)}</strong>
              <Typography.Paragraph size="sm" color="muted">
                {action.description}
              </Typography.Paragraph>
            </div>
          ))}
          {!actions && (
            <Typography.Paragraph size="sm" color="muted">
              {t({ en: 'Tool list unavailable', zh: '工具清单暂不可用' })}
            </Typography.Paragraph>
          )}
        </section>

        <section className={styles.detailSection}>
          <Typography.Heading level={2} className={styles.sectionTitle}>
            {t({ en: 'Connection and permissions', zh: '连接与权限' })}
          </Typography.Heading>
          <div className={styles.privacyRow}>
            <SecurityIcon size={16} aria-hidden />
            <Typography.Paragraph size="sm" color="muted">
              {authMethodDescription(connector, t)}
            </Typography.Paragraph>
          </div>
          {hasConnection(connector) && (
            <>
              {connectorAccount(connector) && (
                <Typography.Paragraph size="sm">
                  {t({ en: 'Account', zh: '账户' })}: {connectorAccount(connector)}
                </Typography.Paragraph>
              )}
              {connector.connection?.updatedAt && (
                <Typography.Paragraph size="sm" color="muted">
                  {t({ en: 'Updated', zh: '更新时间' })}:{' '}
                  {formatConnectionDate(connector.connection.updatedAt, t)}
                </Typography.Paragraph>
              )}
              {connector.connection?.lastError && (
                <Alert color="red" icon={<AlertIcon size={18} />}>
                  {connector.connection.lastError}
                </Alert>
              )}
              <div className="flex items-center flex-wrap" style={{ gap: '0.75rem' }}>
                <HeroButton
                  variant="secondary"
                  size="sm"
                  isPending={refreshing}
                  onPress={onRefresh}
                >
                  {refreshing ? (
                    <HeroSpinner size="sm" color="current" />
                  ) : (
                    <ReloadIcon size={16} />
                  )}
                  {t({ en: 'Refresh status', zh: '刷新状态' })}
                </HeroButton>
                <HeroButton variant="danger-soft" size="sm" onPress={onDisconnect}>
                  {<UnlinkIcon size={16} />}
                  {t({ en: 'Disconnect', zh: '断开连接' })}
                </HeroButton>
              </div>
            </>
          )}
          {!connectable && hasChatActions(connector) && (
            <Typography.Paragraph size="sm" color="muted">
              {t({
                en: 'This service is unavailable on this server.',
                zh: '当前服务器暂未提供此服务。',
              })}
            </Typography.Paragraph>
          )}
        </section>
      </article>
    </>
  );
}
