import { Alert, Group, Stack, Text } from '@mantine/core';
import { Modal } from '../../ui/Modal';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { RadioGroup } from '@openai/apps-sdk-ui/components/RadioGroup';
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
      <Stack gap="sm">
        <Text size="sm" c="dimmed" truncate>
          {row.title || row.topic || t({ en: 'Untitled conversation', zh: '未命名对话' })}
        </Text>
        {projects.isPending ? (
          <Spinner label={t({ en: 'Loading projects', zh: '正在加载项目' })} />
        ) : projects.error ? (
          <Alert color="red">
            {t({ en: 'Could not load projects.', zh: '项目加载失败。' })}{' '}
            <Button
              color="secondary"
              size="sm"
              variant="ghost"
              onClick={() => void projects.refetch()}
            >
              {t({ en: 'Retry', zh: '重试' })}
            </Button>
          </Alert>
        ) : !choices.length && !row.projectId ? (
          <Text size="sm">
            {t({ en: 'No projects yet.', zh: '还没有项目。' })}{' '}
            <Link to="/projects" onClick={close}>
              {t({ en: 'Create a project', zh: '创建项目' })}
            </Link>
          </Text>
        ) : (
          <RadioGroup
            aria-label={t({ en: 'Destination', zh: '目标项目' })}
            direction="col"
            value={destination}
            onChange={setDestination}
            disabled={move.isPending}
          >
            <RadioGroup.Item value="none" block>
              {t({ en: 'No project', zh: '不归入项目' })}
            </RadioGroup.Item>
            {choices.map((project) => (
              <RadioGroup.Item key={project.id} value={project.id} block>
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
        <Group justify="flex-end" gap="xs">
          <Button color="secondary" variant="ghost" onClick={close}>
            {t({ en: 'Cancel', zh: '取消' })}
          </Button>
          <Button
            color="primary"
            disabled={destination === current || !projects.data}
            loading={move.isPending}
            onClick={() => move.mutate()}
          >
            {t({ en: 'Move', zh: '移动' })}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
