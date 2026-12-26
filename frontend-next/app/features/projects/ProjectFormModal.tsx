import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Surface } from '@heroui/react/surface';

import { Alert } from '../../ui/Alert';

import { Select } from '../../ui/Select';
import { Textarea, TextInput } from '../../ui/Fields';
import { Modal } from '../../ui/Modal';
import { IconButton } from '../../ui/IconButton';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertIcon, BulbRaysIcon, ChevronDownIcon, ProjectsIcon } from '../../ui/icons';
import { saveProject } from './api';
import type { Project, ProjectInput, ProjectMemoryMode, Translate } from './types';
import styles from './ProjectFormModal.module.css';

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

export function ProjectFormModal({
  opened,
  project,
  t,
  onClose,
  initialName = '',
}: ProjectFormModalProps) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [memoryMode, setMemoryMode] = useState<ProjectMemoryMode>('default');
  const [color, setColor] = useState<string | null>(null);
  const moreRef = useRef<HTMLDetailsElement | null>(null);
  const colorInputRef = useRef<HTMLInputElement | null>(null);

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
    setColor(project?.color || null);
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
      size={512}
    >
      <form className={styles.form} onSubmit={submit}>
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
          label={t({ en: 'Project name', zh: '项目名称' })}
          placeholder={t({ en: 'Copenhagen Trip', zh: '哥本哈根之旅' })}
          value={name}
          maxLength={80}
          required
          data-autofocus
          onChange={(event) => setName(event.currentTarget.value)}
          leftSection={
            <IconButton
              compact
              aria-label={t({ en: 'Change project color', zh: '更改项目颜色' })}
              onClick={() => {
                if (moreRef.current) moreRef.current.open = true;
                requestAnimationFrame(() => colorInputRef.current?.focus());
              }}
            >
              <ProjectsIcon size={20} style={{ color: color ?? undefined }} />
            </IconButton>
          }
        />
        <Surface variant="secondary" className={styles.note}>
          <BulbRaysIcon size={20} aria-hidden />
          <p>
            {t({
              en: 'Projects keep chats, files, and custom instructions in one place. Use them for ongoing work, or just to keep things tidy.',
              zh: '项目功能可将聊天、文件和自定义指令集中保存。可将其用于持续进行的工作，或仅用于保持内容整洁有序。',
            })}
          </p>
        </Surface>
        <details className={styles.more} ref={moreRef}>
          <summary className={styles.moreSummary}>
            <span>{t({ en: 'More options', zh: '更多选项' })}</span>
            <ChevronDownIcon size={14} aria-hidden />
          </summary>
          <div className={styles.moreFields}>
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
            <TextInput
              label={t({ en: 'Color', zh: '颜色' })}
              type="color"
              value={color ?? '#c69a2d'}
              w={96}
              ref={colorInputRef}
              onChange={(event) => setColor(event.currentTarget.value)}
            />
          </div>
        </details>
        <div className={styles.footer}>
          <Select
            className={styles.memory}
            aria-label={t({ en: 'Memory scope', zh: '记忆范围' })}
            value={memoryMode}
            allowDeselect={false}
            data={[
              {
                value: 'default',
                label: t({ en: 'Default memory', zh: '默认记忆' }),
              },
              {
                value: 'project-only',
                label: t({ en: 'Project memory only', zh: '仅项目记忆' }),
              },
            ]}
            onChange={(value) =>
              setMemoryMode(value === 'project-only' ? 'project-only' : 'default')
            }
          />
          <HeroButton type="submit" isPending={mutation.isPending} isDisabled={!name.trim()}>
            {mutation.isPending ? <HeroSpinner size="sm" color="current" /> : null}
            {project
              ? t({ en: 'Save changes', zh: '保存更改' })
              : t({ en: 'Create project', zh: '创建项目' })}
          </HeroButton>
        </div>
      </form>
    </Modal>
  );
}
