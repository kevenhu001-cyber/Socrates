import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';
import { Typography } from '@heroui/react/typography';

import { Alert } from '../../ui/Alert';

import { RadioGroup } from '../../ui/ChoiceControls';
import { Modal } from '../../ui/Modal';

import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import type { SessionRow } from '../chat/sessionQueries';
import { fetchProjects } from '../projects/api';
import { Spinner } from '../../ui/Spinner';

export const sidebarProjects = (user: string) =>
  queryOptions({
    queryKey: ['projects', user, 'sidebar'],
    queryFn: fetchProjects,
    staleTime: 60_000,
  });

export function MoveConversation({
  row,
  user,
  close,
}: {
  row: SessionRow;
  user: string;
  close: () => void;
}) {
  const t = useLanguage();
  const client = useQueryClient();
  const projects = useQuery(sidebarProjects(user));
  const current = row.projectId || 'none';
  const [destination, setDestination] = useState(current);
  const move = useMutation({
    mutationFn: () =>
      api(`/api/v2/sessions/${encodeURIComponent(row.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ projectId: destination === 'none' ? null : destination }),
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['sessions', user] });
      void client.invalidateQueries({ queryKey: ['sessions', 'recent'] });
      void client.invalidateQueries({ queryKey: ['conversation', user, row.id] });
      close();
    },
  });
  const choices = projects.data?.projects ?? [];
  return (
    <Modal
      opened
      onClose={close}
      size="sm"
      title={t({ en: 'Move to project', zh: '移至项目' })}
      closeButtonProps={{ 'aria-label': t({ en: 'Close', zh: '关闭' }) }}
    >
      <div className="flex flex-col" style={{ gap: '0.75rem' }}>
        <Typography.Paragraph size="sm" color="muted" truncate>
          {row.title || row.topic || t({ en: 'Untitled conversation', zh: '未命名对话' })}
        </Typography.Paragraph>
        {projects.isPending ? (
          <Spinner label={t({ en: 'Loading projects', zh: '正在加载项目' })} />
        ) : projects.error ? (
          <Alert color="red">
            {t({ en: 'Could not load projects.', zh: '项目加载失败。' })}{' '}
            <HeroButton variant="ghost" size="sm" onPress={() => void projects.refetch()}>
              {t({ en: 'Retry', zh: '重试' })}
            </HeroButton>
          </Alert>
        ) : !choices.length && !row.projectId ? (
          <Typography.Paragraph size="sm">
            {t({ en: 'No projects yet.', zh: '还没有项目。' })}{' '}
            <Link to="/projects" onClick={close}>
              {t({ en: 'Create a project', zh: '创建项目' })}
            </Link>
          </Typography.Paragraph>
        ) : (
          <RadioGroup
            aria-label={t({ en: 'Destination', zh: '目标项目' })}
            direction="col"
            value={destination}
            onChange={setDestination}
            disabled={move.isPending}
          >
            <RadioGroup.Item value="none">
              {t({ en: 'No project', zh: '不归入项目' })}
            </RadioGroup.Item>
            {choices.map((project) => (
              <RadioGroup.Item key={project.id} value={project.id}>
                {project.name}
              </RadioGroup.Item>
            ))}
          </RadioGroup>
        )}
        {move.error && (
          <Alert color="red" role="alert">
            {t({
              en: 'Could not move the conversation. Check your connection and try again.',
              zh: '无法移动对话，请检查网络连接后重试。',
            })}
          </Alert>
        )}
        <div
          className="flex items-center flex-wrap"
          style={{ gap: '0.5rem', justifyContent: 'flex-end' }}
        >
          <HeroButton variant="ghost" onPress={close}>
            {t({ en: 'Cancel', zh: '取消' })}
          </HeroButton>
          <HeroButton
            isDisabled={destination === current || !projects.data}
            isPending={move.isPending}
            onPress={() => move.mutate()}
          >
            {move.isPending ? <HeroSpinner size="sm" color="current" /> : null}
            {t({ en: 'Move', zh: '移动' })}
          </HeroButton>
        </div>
      </div>
    </Modal>
  );
}
