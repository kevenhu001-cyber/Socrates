import { Alert, Anchor, Button, Checkbox, Group, Stack, Text } from '@mantine/core';
import { Modal } from '../../ui/Modal';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useLanguage } from '../../lib/language';
import { CONNECTORS_QUERY_KEY, fetchConnectors } from '../plugins/api';
import type { Connector } from '../plugins/types';
import { dedupeConnectors, hasChatActions, isConnected } from '../plugins/utils';

import { PluginsIcon } from '../../ui/icons';
import { Spinner } from '../../ui/Spinner';
import styles from './workbench.module.css';
import { connectorMark, connectorMarkIsMono } from '../plugins/connectorMarks';

export function ConnectorIcon({ id }: { id: string }) {
  const mark = connectorMark(id);
  return mark ? (
    <img
      src={mark}
      alt=""
      width={18}
      height={18}
      className={styles.mark}
      data-mono={connectorMarkIsMono(id) || undefined}
    />
  ) : (
    <PluginsIcon size={16} />
  );
}

export type ComposeConnector = Pick<Connector, 'id' | 'name'>;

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
  const query = useQuery({
    queryKey: CONNECTORS_QUERY_KEY,
    queryFn: fetchConnectors,
    enabled: opened,
  });
  const connected = dedupeConnectors(query.data?.connectors ?? [])
    .filter(isConnected)
    .filter(hasChatActions);
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t({ en: 'Connected apps', zh: '已连接的应用' })}
    >
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          {t({
            en: 'Ask Socrates to use these apps when relevant to your next message. This does not change app permissions.',
            zh: '让 Socrates 在回答下一条消息时参考相关应用。这不会更改应用权限。',
          })}
        </Text>
        {query.isPending && (
          <Spinner label={t({ en: 'Loading connected apps', zh: '正在加载已连接的应用' })} />
        )}
        {query.isError && (
          <Alert color="red">
            {t({ en: 'Could not load connected apps.', zh: '无法加载已连接的应用。' })}
            <Button variant="subtle" onClick={() => void query.refetch()}>
              {t({ en: 'Try again', zh: '重试' })}
            </Button>
          </Alert>
        )}
        {query.isSuccess && !connected.length && (
          <Text size="sm">{t({ en: 'No connected apps yet.', zh: '尚未连接应用。' })}</Text>
        )}
        {connected.map(({ id, name }) => (
          <Checkbox
            key={id}
            label={
              <Group gap="xs">
                <ConnectorIcon id={id} />
                {name}
              </Group>
            }
            checked={selected.some((item) => item.id === id)}
            onChange={() => onToggle({ id, name })}
          />
        ))}
        <Group justify="space-between">
          <Anchor component={Link} to="/plugins" size="sm">
            {t({ en: 'Manage apps', zh: '管理应用' })}
          </Anchor>
          <Button onClick={onClose}>{t({ en: 'Done', zh: '完成' })}</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
