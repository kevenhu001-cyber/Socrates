import { useEffect, useState, type FormEvent } from 'react';
import {
  Alert,
  Button,
  Group,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import { Modal } from '../../ui/Modal';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertIcon } from '../../ui/icons';
import { saveProject } from './api';
import type { Project, ProjectInput, ProjectMemoryMode, Translate } from './types';

interface ProjectFormModalProps {
  opened: boolean;
  initialName?: string;
  project: Project | null;
  t: Translate;
  onClose: () => void;
}

function readableError(error: unknown, t: Translate): string {
  return error instanceof Error && error.message
    ? error.message
    : t({ en: 'Could not save this project. Please try again.', zh: '无法保存项目，请重试。' });
}

export function ProjectFormModal({ opened, project, t, onClose, initialName = '' }: ProjectFormModalProps) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [memoryMode, setMemoryMode] = useState<ProjectMemoryMode>('default');
  const [color, setColor] = useState('#c69a2d');

  const mutation = useMutation({
    mutationFn: (input: ProjectInput) => saveProject(project?.id ?? null, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      onClose();
    },
  });
  const resetMutation = mutation.reset;

  useEffect(() => {
    if (!opened) return;
    setName(project?.name ?? initialName);
    setDescription(project?.description ?? '');
    setSystemPrompt(project?.systemPrompt ?? '');
    setMemoryMode(project?.memoryMode === 'project-only' ? 'project-only' : 'default');
    setColor(project?.color || '#c69a2d');
    resetMutation();
  }, [opened, project, resetMutation, initialName]);

  function close() {
    mutation.reset();
    onClose();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    mutation.mutate({
      name: trimmed,
      description: description.trim() || null,
      systemPrompt: systemPrompt.trim() || null,
      color,
      memoryMode,
    });
  }

  return (
    <Modal
      opened={opened}
      onClose={close}
      title={
        project
          ? t({ en: 'Edit project', zh: '编辑项目' })
          : t({ en: 'Create project', zh: '创建项目' })
      }
      centered
      size="lg"
    >
      <form onSubmit={submit}>
        <Stack gap="md">
          <Text size="sm" c="dimmed">
            {t({
              en: 'Keep related chats, files, and instructions together.',
              zh: '把相关的对话、文件和指令放在一起。',
            })}
          </Text>
          {mutation.isError ? (
            <Alert
              color="red"
              icon={<AlertIcon size={18} />}
              title={t({ en: 'Save failed', zh: '保存失败' })}
            >
              {readableError(mutation.error, t)}
            </Alert>
          ) : null}
          <TextInput
            label={t({ en: 'Name', zh: '名称' })}
            placeholder={t({ en: 'Research, writing, a course…', zh: '科研、写作、一门课程…' })}
            value={name}
            maxLength={80}
            required
            data-autofocus
            onChange={(event) => setName(event.currentTarget.value)}
          />
          <TextInput
            label={t({ en: 'Description', zh: '描述' })}
            description={t({ en: 'Optional', zh: '可选' })}
            placeholder={t({ en: 'What are you working toward?', zh: '你希望完成什么？' })}
            value={description}
            maxLength={180}
            onChange={(event) => setDescription(event.currentTarget.value)}
          />
          <Textarea
            label={t({ en: 'Instructions', zh: '指令' })}
            description={t({ en: 'Optional', zh: '可选' })}
            placeholder={t({
              en: 'How should Socrates approach work in this project?',
              zh: 'Socrates 在这个项目中应如何工作？',
            })}
            value={systemPrompt}
            autosize
            minRows={3}
            maxRows={8}
            onChange={(event) => setSystemPrompt(event.currentTarget.value)}
          />
          <Select
            label={t({ en: 'Memory scope', zh: '记忆范围' })}
            description={t({
              en: 'Applies to new conversations in this project.',
              zh: '应用于此项目中的新对话。',
            })}
            value={memoryMode}
            allowDeselect={false}
            data={[
              {
                value: 'default',
                label: t({ en: 'Personal and project memories', zh: '个人与项目记忆' }),
              },
              {
                value: 'project-only',
                label: t({ en: 'Only this project’s memories', zh: '仅此项目的记忆' }),
              },
            ]}
            onChange={(value) =>
              setMemoryMode(value === 'project-only' ? 'project-only' : 'default')
            }
          />
          <TextInput
            label={t({ en: 'Color', zh: '颜色' })}
            type="color"
            value={color}
            onChange={(event) => setColor(event.currentTarget.value)}
            w={120}
          />
          <Group justify="flex-end" gap="sm" mt="xs">
            <Button variant="light" onClick={close} type="button">
              {t({ en: 'Cancel', zh: '取消' })}
            </Button>
            <Button type="submit" loading={mutation.isPending} disabled={!name.trim()}>
              {project
                ? t({ en: 'Save changes', zh: '保存更改' })
                : t({ en: 'Create project', zh: '创建项目' })}
            </Button>
          </Group>
          <Text size="xs" c="dimmed">
            {t({
              en: 'Deleting a project later also removes its chats, files, artifacts, and memories.',
              zh: '之后删除项目时，也会移除它的对话、文件、产物和记忆。',
            })}
          </Text>
        </Stack>
      </form>
    </Modal>
  );
}
