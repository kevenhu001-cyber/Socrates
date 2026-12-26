import { Button as HeroButton } from '@heroui/react/button';
import { Link as HeroLink } from '@heroui/react/link';
import { Typography } from '@heroui/react/typography';

import { Alert } from '../../ui/Alert';

import { Checkbox } from '../../ui/ChoiceControls';
import { Modal } from '../../ui/Modal';
import { useQuery } from '@tanstack/react-query';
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
      <div className="flex flex-col" style={{ gap: '1rem' }}>
        <Typography.Paragraph size="sm" color="muted">
          {t({
            en: 'Ask Socrates to use these apps when relevant to your next message. This does not change app permissions.',
            zh: '让 Socrates 在回答下一条消息时参考相关应用。这不会更改应用权限。',
          })}
        </Typography.Paragraph>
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
          <Typography.Paragraph size="sm">
            {t({ en: 'No connected apps yet.', zh: '尚未连接应用。' })}
          </Typography.Paragraph>
        )}
        {connected.map(({ id, name }) => (
          <Checkbox
            key={id}
            label={
              <div className="flex items-center flex-wrap" style={{ gap: '0.5rem' }}>
                <ConnectorIcon id={id} />
                {name}
              </div>
            }
            checked={selected.some((item) => item.id === id)}
            onChange={() => onToggle({ id, name })}
          />
        ))}
        <div
          className="flex items-center flex-wrap gap-4"
          style={{ justifyContent: 'space-between' }}
        >
          <HeroLink href="/plugins" className={['text-sm', undefined].filter(Boolean).join(' ')}>
            {t({ en: 'Manage apps', zh: '管理应用' })}
          </HeroLink>
          <HeroButton onPress={onClose}>{t({ en: 'Done', zh: '完成' })}</HeroButton>
        </div>
      </div>
    </Modal>
  );
}
