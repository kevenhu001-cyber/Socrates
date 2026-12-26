import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Alert, Button, Select, Textarea, TextInput } from '@mantine/core';
import { Modal } from '../../ui/Modal';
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

export function ProjectFormModal({ opened, project, t, onClose, initialName = '' }: ProjectFormModalProps) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [memoryMode, setMemoryMode] = useState<ProjectMemoryMode>('default');
  const [color, setColor] = useState<string | null>(null);
  const nameId = useId();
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
      centered
      transitionProps={{ duration: 0, exitDuration: 0 }}
      size={512}
      classNames={{
        content: styles.content,
        header: styles.header,
        title: styles.title,
        body: styles.body,
        close: styles.close,
        overlay: styles.overlay,
        inner: styles.inner,
      }}
      closeButtonProps={{ 'aria-label': t({ en: 'Close', zh: '关闭' }) }}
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
        <div className={styles.field}>
          <label className={styles.label} htmlFor={nameId}>
            {t({ en: 'Project name', zh: '项目名称' })}
          </label>
          <div className={styles.nameShell}>
            <button
              type="button"
              className={styles.nameIconButton}
              aria-label={t({ en: 'Change project color', zh: '更改项目颜色' })}
              title={t({ en: 'Change project color', zh: '更改项目颜色' })}
              onClick={() => {
                if (moreRef.current) moreRef.current.open = true;
                requestAnimationFrame(() => colorInputRef.current?.focus());
              }}
            >
              <ProjectsIcon size={20} style={{ color: color ?? undefined }} />
            </button>
            <input
              id={nameId}
              className={styles.nameControl}
              placeholder={t({ en: 'Copenhagen Trip', zh: '哥本哈根之旅' })}
              value={name}
              maxLength={80}
              required
              data-autofocus
              onChange={(event) => setName(event.currentTarget.value)}
            />
          </div>
        </div>
        <div className={styles.note}>
          <span className={styles.noteIcon}>
            <BulbRaysIcon size={20} aria-hidden />
          </span>
          <p>
            {t({
              en: 'Projects keep chats, files, and custom instructions in one place. Use them for ongoing work, or just to keep things tidy.',
              zh: '项目功能可将聊天、文件和自定义指令集中保存。可将其用于持续进行的工作，或仅用于保持内容整洁有序。',
            })}
          </p>
        </div>
        <details className={styles.more} ref={moreRef}>
          <summary className={styles.moreSummary}>
            <span>{t({ en: 'More options', zh: '更多选项' })}</span>
            <ChevronDownIcon size={14} aria-hidden />
          </summary>
          <div className={styles.moreFields}>
            <TextInput
              classNames={{
                label: styles.label,
                description: styles.description,
                input: styles.input,
              }}
              label={t({ en: 'Description', zh: '描述' })}
              description={t({ en: 'Optional', zh: '可选' })}
              placeholder={t({ en: 'What are you working toward?', zh: '你希望完成什么？' })}
              value={description}
              maxLength={180}
              onChange={(event) => setDescription(event.currentTarget.value)}
            />
            <Textarea
              classNames={{
                label: styles.label,
                description: styles.description,
                input: styles.input,
              }}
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
              classNames={{ label: styles.label, input: styles.colorInput }}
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
            classNames={{
              input: styles.memoryInput,
              section: styles.memorySection,
              dropdown: styles.memoryDropdown,
            }}
            aria-label={t({ en: 'Memory scope', zh: '记忆范围' })}
            value={memoryMode}
            allowDeselect={false}
            variant="unstyled"
            rightSection={<ChevronDownIcon size={14} aria-hidden />}
            rightSectionPointerEvents="none"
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
          <Button
            type="submit"
            className={styles.submit}
            loading={mutation.isPending}
            disabled={!name.trim()}
          >
            {project
              ? t({ en: 'Save changes', zh: '保存更改' })
              : t({ en: 'Create project', zh: '创建项目' })}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
