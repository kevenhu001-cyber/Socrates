import { Button as HeroButton } from '@heroui/react/button';
import { Link as HeroLink } from '@heroui/react/link';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { Alert } from '../../ui/Alert';
import { Checkbox } from '../../ui/ChoiceControls';
import { Menu } from '../../ui/Menu';
import { Modal } from '../../ui/Modal';
import { useLanguage } from '../../lib/language';
import { CONNECTORS_QUERY_KEY, fetchConnectors } from '../plugins/api';
import type { Connector } from '../plugins/types';
import {
  connectionBadge,
  dedupeConnectors,
  hasChatActions,
  isConnected,
} from '../plugins/utils';
import { connectorMark, connectorMarkIsMono } from '../plugins/connectorMarks';
import { ChevronDownIcon, PluginsIcon, XmarkIcon } from '../../ui/icons';
import { Spinner } from '../../ui/Spinner';
import workbenchStyles from './workbench.module.css';
import styles from './composerConnectors.module.css';

export function ConnectorIcon({ id, size = 18 }: { id: string; size?: number }) {
  const mark = connectorMark(id);
  return mark ? (
    <img
      src={mark}
      alt=""
      width={size}
      height={size}
      className={workbenchStyles.mark}
      data-mono={connectorMarkIsMono(id) || undefined}
    />
  ) : (
    <PluginsIcon size={size} aria-hidden="true" />
  );
}

export type ComposeConnector = Pick<Connector, 'id' | 'name'>;

function canUseInChat(connector: Connector) {
  return connector.available !== false && isConnected(connector) && hasChatActions(connector);
}

function useComposerConnectors(opened: boolean) {
  const query = useQuery({
    queryKey: CONNECTORS_QUERY_KEY,
    queryFn: fetchConnectors,
    enabled: opened,
  });
  const catalog = dedupeConnectors(query.data?.connectors ?? []);
  return { query, catalog, connected: catalog.filter(canUseInChat) };
}

/** A selected tool is real next-message context, not text inserted into the draft.
 * The menu switches its connector in place and never offers an unconnected tool. */
export function ComposerConnectorToken({
  connector,
  selected,
  onReplace,
  onRemove,
}: {
  connector: ComposeConnector;
  selected: readonly ComposeConnector[];
  onReplace: (previous: ComposeConnector, next: ComposeConnector) => void;
  onRemove: (connector: ComposeConnector) => void;
}) {
  const t = useLanguage();
  const [opened, setOpened] = useState(false);
  const { query, connected } = useComposerConnectors(opened);
  const alternatives = query.isSuccess
    ? connected.filter((item) => !selected.some(({ id }) => id === item.id))
    : [];
  const replaceLabel = t({ en: `Replace ${connector.name}`, zh: `替换 ${connector.name}` });
  return (
    <div className={styles.token} data-compose-connector={connector.id}>
      <Menu
        opened={opened}
        onChange={setOpened}
        position="top-start"
        width={240}
        offset={6}
        classNames={{ dropdown: styles.swapPopover }}
      >
        <Menu.Target>
          <HeroButton
            type="button"
            variant="ghost"
            size="sm"
            className={styles.tokenTrigger}
            aria-label={replaceLabel}
          >
            <ConnectorIcon id={connector.id} size={16} />
            <span className={styles.tokenName}>{connector.name}</span>
            <ChevronDownIcon size={12} />
          </HeroButton>
        </Menu.Target>
        <Menu.Dropdown aria-label={replaceLabel}>
          <Menu.Label className={styles.menuLabel}>
            {t({ en: 'Replace with', zh: '替换为' })}
          </Menu.Label>
          {query.isPending && (
            <Menu.Item disabled id="loading">
              {t({ en: 'Loading apps…', zh: '正在加载应用…' })}
            </Menu.Item>
          )}
          {query.isError && (
            <Menu.Item id="retry" closeMenuOnClick={false} onClick={() => void query.refetch()}>
              {t({ en: 'Could not load apps. Try again', zh: '无法加载应用，点击重试' })}
            </Menu.Item>
          )}
          {query.isSuccess && !alternatives.length && (
            <Menu.Item disabled id="empty">
              {t({ en: 'No other connected apps', zh: '没有其他已连接应用' })}
            </Menu.Item>
          )}
          {alternatives.map(({ id, name }) => (
            <Menu.Item
              key={id}
              id={id}
              textValue={name}
              leftSection={<ConnectorIcon id={id} />}
              onClick={() => onReplace(connector, { id, name })}
            >
              {name}
            </Menu.Item>
          ))}
          <Menu.Divider />
          <Menu.Item
            id="remove"
            leftSection={<XmarkIcon size={16} />}
            onClick={() => onRemove(connector)}
          >
            {t({ en: 'Remove app', zh: '移除应用' })}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
      <HeroButton
        type="button"
        variant="ghost"
        size="sm"
        className={styles.tokenRemove}
        aria-label={t({
          en: `Remove ${connector.name} from next message`,
          zh: `不在下一条消息中使用 ${connector.name}`,
        })}
        onPress={() => onRemove(connector)}
      >
        <XmarkIcon size={12} />
      </HeroButton>
    </div>
  );
}

export function ComposerConnectors({
  opened,
  onClose,
  selected,
  onToggle,
}: {
  opened: boolean;
  onClose: () => void;
  selected: readonly ComposeConnector[];
  onToggle: (connector: ComposeConnector) => void;
}) {
  const t = useLanguage();
  const { query, catalog, connected } = useComposerConnectors(opened);
  // Catalog entries with no connection stay in the actual apps directory, not
  // a second exhaustive picker. Existing unavailable/expired connections are
  // surfaced explicitly so the user can restore access without fake selection.
  const attention = query.isSuccess
    ? catalog.filter((item) =>
        !canUseInChat(item) && item.connection?.status &&
        item.connection.status !== 'disconnected' &&
        (item.connection.status !== 'connected' || item.available === false || !hasChatActions(item)),
      )
    : [];
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t({ en: 'Connected apps', zh: '已连接的应用' })}
      size={420}
      classNames={{ content: styles.picker, body: styles.pickerBody }}
    >
      <p className={styles.pickerHint}>
        {t({
          en: 'Choose apps Socrates may use for your next message.',
          zh: '选择下一条消息可以使用的应用。',
        })}
      </p>
      {query.isPending && (
        <Spinner label={t({ en: 'Loading connected apps', zh: '正在加载已连接的应用' })} />
      )}
      {query.isError && (
        <Alert color="red">
          {t({ en: 'Could not load connected apps.', zh: '无法加载已连接的应用。' })}
          <HeroButton variant="ghost" onPress={() => void query.refetch()}>
            {t({ en: 'Try again', zh: '重试' })}
          </HeroButton>
        </Alert>
      )}
      {query.isSuccess && !connected.length && (
        <div className={styles.emptyState}>
          <PluginsIcon size={22} />
          <strong>{t({ en: 'No apps available', zh: '暂无可用应用' })}</strong>
          <span>{t({
            en: 'Connect an app in the apps directory to use it here.',
            zh: '前往应用管理连接应用，即可在这里使用。',
          })}</span>
        </div>
      )}
      {query.isSuccess && connected.length > 0 && (
        <div className={styles.appList}>
          {connected.map(({ id, service, name }) => (
            <Checkbox
              key={id}
              aria-label={name}
              className={styles.appRow}
              label={
                <span className={styles.appIdentity}>
                  <span className={styles.appMark}><ConnectorIcon id={service || id} size={20} /></span>
                  <span className={styles.appText}>
                    <span className={styles.appName}>{name}</span>
                    <span className={styles.appStatus}>{t({ en: 'Connected', zh: '已连接' })}</span>
                  </span>
                </span>
              }
              checked={selected.some((item) => item.id === id)}
              onChange={() => onToggle({ id, name })}
            />
          ))}
        </div>
      )}
      {attention.length > 0 && (
        <div className={styles.attentionList}>
          <p className={styles.sectionLabel}>{t({ en: 'Unavailable', zh: '暂不可用' })}</p>
          {attention.map((item) => (
            <div className={styles.attentionRow} key={item.id}>
              <span className={styles.appMark}><ConnectorIcon id={item.service || item.id} size={20} /></span>
              <span className={styles.appText}>
                <span className={styles.appName}>{item.name}</span>
                <span className={styles.appStatus}>{!hasChatActions(item) && isConnected(item)
                  ? t({ en: 'No chat actions', zh: '不支持对话工具' })
                  : item.available === false && isConnected(item)
                    ? t({ en: 'Unavailable', zh: '不可用' })
                    : connectionBadge(item, t)?.label ?? t({ en: 'Unavailable', zh: '不可用' })}</span>
              </span>
            </div>
          ))}
        </div>
      )}
      <p className={styles.permissionHint}>{t({
        en: 'Selection only affects the next message. App permissions stay unchanged.',
        zh: '只影响下一条消息，不会更改应用权限。',
      })}</p>
      <div className={styles.pickerFooter}>
        <HeroLink href="/plugins" className={styles.manageLink}>
          {t({ en: 'Manage apps', zh: '管理应用' })}
        </HeroLink>
        <HeroButton type="button" onPress={onClose} className={styles.done}>
          {t({ en: 'Done', zh: '完成' })}
        </HeroButton>
      </div>
    </Modal>
  );
}
