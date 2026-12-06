import { Icon } from '../../icons/Icon';
import { Info } from 'lucide-react';
import { Button } from '../../ui/v3/button';
import { i18n, MoreIcon, PlusIcon } from './workspaceUi';
import { ConnectorMark } from './ConnectorMark';
import { detailText, pluginDescription } from './pluginDetailContent';
import type { useWorkspaceDispatch } from './workspace.hooks';
import type { PluginItem } from './types';
import { isRecoverableConnection } from './pluginDirectory.data';

interface PluginDirectoryCardProps {
  plugin: PluginItem;
  configured: boolean;
  dispatch: ReturnType<typeof useWorkspaceDispatch>;
  onSelect: (id: string) => void;
}

function PluginConnectionAction({
  plugin,
  configured,
  dispatch,
}: Readonly<Omit<PluginDirectoryCardProps, 'onSelect'>>) {
  const status = plugin.connection?.status;
  if (status === 'connected') {
    const label = i18n('plugins.manage', 'Manage');
    return (
      <Button
        type="button"
        variant="outline"
        size="default"
        className="plugin-directory-icon-action rounded-full"
        aria-label={label + ' ' + plugin.name}
        title={label}
        onClick={() => dispatch.openPluginForm(plugin.id)}
      >
        <MoreIcon />
        <span className="plugin-directory-action-label">{label}</span>
      </Button>
    );
  }
  if (status === 'initiated') {
    const label = i18n('plugins.refreshStatus', 'Refresh status');
    return (
      <Button
        type="button"
        variant="outline"
        size="default"
        className="plugin-directory-icon-action rounded-full"
        aria-label={label + ' ' + plugin.name}
        title={label}
        onClick={() => dispatch.refreshPlugin(plugin.id)}
      >
        <Icon name="regenerate" size={16} />
        <span className="plugin-directory-action-label">{label}</span>
      </Button>
    );
  }

  /* OpenConnector apps use the hosted runtime. Legacy apps require the
     gateway; unavailable catalog entries remain disabled until configured. */
  const isOpenConnector = plugin.id.startsWith('oc_');
  const connectable = plugin.available !== false && (isOpenConnector || configured);
  const recovering = connectable && isRecoverableConnection(status);
  const label = !connectable
    ? i18n('plugins.unavailable', 'Unavailable')
    : recovering
      ? i18n('plugins.reconnect', 'Reconnect')
      : i18n('plugins.connect', 'Connect');
  const needsCredentials = plugin.authType === 'api_key' || plugin.authType === 'custom_credential';
  const onClick = needsCredentials
    ? () => dispatch.openPluginForm(plugin.id)
    : () => dispatch.connectPlugin(plugin.id);
  return (
    <Button
      type="button"
      variant="outline"
      size="default"
      className="plugin-directory-icon-action rounded-full"
      data-connection-action={recovering ? 'reconnect' : undefined}
      disabled={!connectable}
      aria-label={label + ' ' + plugin.name}
      title={connectable ? label : i18n('plugins.serverSetupNeeded', 'Unavailable')}
      onClick={onClick}
    >
      {recovering ? (
        <Icon name="regenerate" size={16} />
      ) : connectable ? (
        <PlusIcon />
      ) : (
        <Info size={16} aria-hidden="true" />
      )}
      <span className="plugin-directory-action-label">{label}</span>
    </Button>
  );
}

export function PluginDirectoryCard({
  plugin,
  configured,
  dispatch,
  onSelect,
}: Readonly<PluginDirectoryCardProps>) {
  const status = plugin.connection?.status;
  const connectionLabel =
    status === 'connected'
      ? i18n('plugins.connected', 'Connected')
      : status === 'initiated'
        ? detailText('Awaiting authorization', '等待授权')
        : status === 'expired'
          ? i18n('plugins.expired', 'Expired')
          : isRecoverableConnection(status)
            ? i18n('plugins.detail.failed', 'Connection failed')
            : null;
  const description = pluginDescription(plugin);
  return (
    <article className="connector-row plugin-directory-row" data-connector-id={plugin.id}>
      <Button
        type="button"
        variant="ghost"
        size="surface"
        className="plugin-directory-card-main justify-start whitespace-normal"
        onClick={() => onSelect(plugin.id)}
        aria-label={plugin.name}
        aria-description={connectionLabel || undefined}
      >
        <span className={'workspace-row-icon connector-icon connector-' + plugin.id}>
          <ConnectorMark id={plugin.id} name={plugin.name} />
        </span>
        <span className="workspace-row-copy">
          <span className="plugin-directory-card-title-row">
            <strong>{plugin.name}</strong>
            {connectionLabel ? (
              <span className="plugin-directory-card-status" data-connection-status={status}>
                {connectionLabel}
              </span>
            ) : null}
          </span>
          <span className="plugin-directory-card-desc">{description}</span>
        </span>
      </Button>
      <PluginConnectionAction plugin={plugin} configured={configured} dispatch={dispatch} />
    </article>
  );
}
