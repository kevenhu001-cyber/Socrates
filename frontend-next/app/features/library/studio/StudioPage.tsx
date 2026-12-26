import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';

import { Menu } from '../../../ui/Menu';
import { Alert } from '../../../ui/Alert';

import { Modal } from '../../../ui/Modal';
import { useHotkeys } from '@mantine/hooks';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Link, useBeforeUnload, useBlocker, useNavigate, useParams } from 'react-router';
import { useLanguage } from '../../../lib/language';
import { warmRoute } from '../../../lib/routeWarmup';

import {
  ArrowLeftIcon,
  ChatIcon,
  CheckCircleIcon,
  DownloadIcon,
  FileTextIcon,
} from '../../../ui/icons';
import { Skeleton } from '../../../ui/Skeleton';
import { LIBRARY_QUERY_KEY } from '../api';
import {
  parseStudioArtifact,
  readStudioTarget,
  saveStudioDocument,
  type StudioTarget,
} from './studioApi';
import type { StudioDocument } from './studioTypes';
import styles from './studio.module.css';
import { Spinner } from '../../../ui/Spinner';

const ChecklistEditor = lazy(() => import('./ChecklistEditor'));
const WordEditor = lazy(() => import('./WordEditor'));
const MarkdownEditor = lazy(() => import('./MarkdownEditor'));
const SlidesEditor = lazy(() => import('./SlidesEditor'));
const OfficeStudio = lazy(() => import('./OfficeStudio'));
const studioKey = (id: string) => ['studio', id] as const;

function errorMessage(error: unknown, t: ReturnType<typeof useLanguage>) {
  if (error instanceof Error) {
    if (error.message === 'STUDIO_TOO_LARGE')
      return t({
        en: 'This project is too large to save. Remove or replace an image and try again.',
        zh: '项目太大，暂时无法保存。请移除或替换图片后重试。',
      });
    return error.message;
  }
  return t({ en: 'Something went wrong.', zh: '操作没有成功。' });
}

function promptFor(doc: StudioDocument, t: ReturnType<typeof useLanguage>) {
  if (doc.kind === 'writing')
    return (
      t({
        en: 'Help me revise this draft. Keep the meaning and facts intact.\n\n',
        zh: '请帮我修改这份文稿，保留原意和事实。\n\n',
      }) + doc.body
    );
  if (doc.kind === 'checklist') {
    const text = doc.sections
      .map(
        (section) =>
          section.title +
          '\n' +
          section.items
            .map((item) => '- [' + (item.done ? 'x' : ' ') + '] ' + item.text)
            .join('\n'),
      )
      .join('\n\n');
    return (
      t({
        en: 'Help me improve this checklist. Preserve all completed items, and don’t invent tasks or due dates. Ask me about missing context before adding anything.\n\n',
        zh: '帮我完善这份清单。保留已勾选的事项，不要编造任务或截止日期；缺少上下文时先问我。\n\n',
      }) +
      doc.title +
      '\n\n' +
      text
    );
  }
  const text = doc.slides
    .map((slide, index) => {
      const body = slide.elements
        ? slide.elements
            .flatMap((element) =>
              element.kind === 'text' && element.text.trim() ? [element.text] : [],
            )
            .join('\n')
        : [slide.title, slide.body].filter(Boolean).join('\n');
      return index + 1 + '. ' + body;
    })
    .join('\n\n');
  return (
    t({
      en: 'Help me improve the structure and wording of this slide deck. Suggest specific edits without inventing facts.\n\n',
      zh: '帮我优化这套幻灯片的结构与表达，给出具体修改建议，不要编造事实。\n\n',
    }) +
    doc.title +
    '\n\n' +
    text
  );
}

function StudioWorkspace({ id, document }: { id: string; document: StudioDocument }) {
  const t = useLanguage();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [draft, setDraft] = useState(document);
  const [saved, setSaved] = useState(document);
  const dirty = draft !== saved;
  const save = useMutation({
    mutationFn: async (next: StudioDocument): Promise<StudioTarget> => {
      const artifact = await saveStudioDocument(id, next);
      const document = parseStudioArtifact(artifact);
      if (!document) {
        throw new Error(
          t({ en: 'Could not verify the saved project.', zh: '未能确认已保存的项目。' }),
        );
      }
      return { kind: 'artifact', artifact, document };
    },
    onSuccess: (target, sent) => {
      setSaved(sent);
      client.setQueryData<StudioTarget>(studioKey(id), target);
      void client.invalidateQueries({ queryKey: LIBRARY_QUERY_KEY });
    },
  });
  const exportFile = useMutation({
    mutationFn: (next: StudioDocument) =>
      import('./studioExport').then(({ downloadStudioDocument }) => downloadStudioDocument(next)),
  });
  const { mutate, isPending, isError } = save;
  useEffect(() => {
    if (!dirty || isPending || isError) return;
    const timer = window.setTimeout(() => mutate(draft), 1250);
    return () => window.clearTimeout(timer);
  }, [dirty, draft, isError, isPending, mutate]);

  useBeforeUnload(
    useCallback(
      (event) => {
        if (!dirty) return;
        event.preventDefault();
        event.returnValue = '';
      },
      [dirty],
    ),
  );
  const blocker = useBlocker(dirty);
  useEffect(() => {
    if (!dirty && blocker.state === 'blocked') blocker.proceed();
  }, [blocker, dirty]);
  useHotkeys(
    [
      [
        'mod+s',
        (event) => {
          event.preventDefault();
          if (dirty && !isPending) mutate(draft);
        },
      ],
    ],
    [],
  );

  const fileType = draft.kind === 'writing' && draft.format === 'word' ? 'DOCX' : 'Markdown';
  const title = draft.title.trim() || t({ en: 'Untitled', zh: '未命名' });
  const status = isError
    ? t({ en: 'Not saved', zh: '尚未保存' })
    : isPending
      ? t({ en: 'Saving…', zh: '正在保存…' })
      : dirty
        ? t({ en: 'Unsaved changes', zh: '有未保存的修改' })
        : t({ en: 'Saved', zh: '已保存' });

  return (
    <section className={styles.studio} data-studio-kind={draft.kind}>
      {draft.kind !== 'slides' && (
        <header className={styles.topbar}>
          <Link
            to="/library"
            className={styles.back}
            aria-label={t({ en: 'Back to library', zh: '返回资料空间' })}
          >
            <ArrowLeftIcon size={18} />
          </Link>
          <span className={styles.fileTitle} title={title}>
            <FileTextIcon size={17} />
            {draft.kind !== 'checklist' ? (
              <input
                type="text"
                aria-label={t({ en: 'Document name', zh: '文稿名称' })}
                maxLength={255}
                value={draft.title}
                onChange={(event) => setDraft({ ...draft, title: event.currentTarget.value })}
              />
            ) : (
              <strong>{title}</strong>
            )}
          </span>
          <span className={styles.status} role="status">
            {status}
          </span>
          <div className={styles.actions}>
            <HeroButton
              variant="ghost"
              size="sm"
              aria-label={t({ en: 'Continue in chat', zh: '在对话中继续' })}
              onPress={() => navigate('/', { state: { composePrompt: promptFor(draft, t) } })}
            >
              <ChatIcon size={16} />
              <span>{t({ en: 'Ask Socrates', zh: '询问 Socrates' })}</span>
            </HeroButton>
            <HeroButton
              variant="secondary"
              size="sm"
              isPending={exportFile.isPending}
              onPress={() => exportFile.mutate(draft)}
              aria-label={t({ en: 'Export ' + fileType, zh: '导出 ' + fileType })}
            >
              {exportFile.isPending ? <HeroSpinner size="sm" color="current" /> : null}
              <DownloadIcon size={16} />
              <span>{fileType}</span>
            </HeroButton>
            <HeroButton
              size="sm"
              isPending={isPending}
              isDisabled={!dirty}
              onPress={() => mutate(draft)}
            >
              {isPending ? <HeroSpinner size="sm" color="current" /> : null}
              {t({ en: 'Save', zh: '保存' })}
            </HeroButton>
          </div>
        </header>
      )}

      {(save.error || exportFile.error) && (
        <Alert className={styles.notice} color="red" role="alert">
          {errorMessage(save.error || exportFile.error, t)}
        </Alert>
      )}

      <div className={styles.surface}>
        <Suspense
          fallback={
            <div
              className={styles.loading}
              role="status"
              aria-label={t({ en: 'Loading editor', zh: '正在加载编辑器' })}
            >
              <Skeleton style={{ height: 180 }} />
            </div>
          }
        >
          {draft.kind === 'checklist' ? (
            <ChecklistEditor value={draft} onChange={setDraft} />
          ) : draft.kind === 'writing' && draft.format === 'word' ? (
            <WordEditor value={draft} onChange={setDraft} />
          ) : draft.kind === 'writing' ? (
            <MarkdownEditor value={draft} onChange={setDraft} />
          ) : (
            <SlidesEditor
              value={draft}
              onChange={setDraft}
              documentControls={
                <div className={styles.deckDocument}>
                  <Link
                    to="/library"
                    className={`${styles.back} ${styles.deckBack}`}
                    aria-label={t({ en: 'Back to library', zh: '返回资料空间' })}
                  >
                    <ArrowLeftIcon size={16} />
                  </Link>
                  <label className={styles.deckTitle} title={title}>
                    <FileTextIcon size={16} />
                    <input
                      type="text"
                      aria-label={t({ en: 'Presentation name', zh: '演示文稿名称' })}
                      placeholder={t({ en: 'Untitled', zh: '未命名' })}
                      maxLength={255}
                      value={draft.title}
                      onChange={(event) => setDraft({ ...draft, title: event.currentTarget.value })}
                    />
                  </label>
                  <span
                    className={styles.deckStatus}
                    data-error={isError || undefined}
                    role="status"
                    title={status}
                  >
                    {!isError && !isPending && !dirty ? (
                      <CheckCircleIcon size={16} aria-label={status} />
                    ) : (
                      status
                    )}
                  </span>
                </div>
              }
              fileControls={
                <Menu position="bottom-end" offset={8}>
                  <Menu.Target>
                    <HeroButton
                      variant="secondary"
                      size="sm"
                      className={styles.deckExport}
                      aria-label={t({ en: 'Presentation file actions', zh: '文稿操作' })}
                      isPending={exportFile.isPending}
                    >
                      {exportFile.isPending ? <HeroSpinner size="sm" color="current" /> : null}
                      <DownloadIcon size={17} />
                      <span>{t({ en: 'Export', zh: '导出' })}</span>
                    </HeroButton>
                  </Menu.Target>
                  <Menu.Dropdown>
                    <Menu.Item
                      leftSection={<DownloadIcon size={16} />}
                      disabled={exportFile.isPending}
                      onClick={() => exportFile.mutate(draft)}
                    >
                      {t({ en: 'Export PPTX', zh: '导出 PPTX' })}
                    </Menu.Item>
                    <Menu.Item
                      disabled={!dirty || isPending}
                      leftSection={<FileTextIcon size={16} />}
                      onClick={() => mutate(draft)}
                    >
                      {isError
                        ? t({ en: 'Retry save', zh: '重新保存' })
                        : t({ en: 'Save now', zh: '立即保存' })}
                    </Menu.Item>
                  </Menu.Dropdown>
                </Menu>
              }
            />
          )}
        </Suspense>
      </div>

      <Modal
        opened={blocker.state === 'blocked'}
        onClose={() => blocker.state === 'blocked' && blocker.reset()}
        title={t({ en: 'Unsaved changes', zh: '有未保存的修改' })}
        centered
      >
        <p>{t({ en: 'Save this project before leaving?', zh: '是否先保存这个项目再离开？' })}</p>
        {save.error && <Alert color="red">{errorMessage(save.error, t)}</Alert>}
        <div className={styles.leave}>
          <HeroButton
            variant="ghost"
            size="sm"
            onPress={() => blocker.state === 'blocked' && blocker.reset()}
          >
            {t({ en: 'Keep editing', zh: '继续编辑' })}
          </HeroButton>
          <HeroButton
            variant="secondary"
            size="sm"
            isDisabled={isPending}
            onPress={() => blocker.state === 'blocked' && blocker.proceed()}
          >
            {t({ en: 'Leave without saving', zh: '不保存离开' })}
          </HeroButton>
          <HeroButton size="sm" isPending={isPending} onPress={() => mutate(draft)}>
            {isPending ? <HeroSpinner size="sm" color="current" /> : null}
            {t({ en: 'Save and leave', zh: '保存并离开' })}
          </HeroButton>
        </div>
      </Modal>
    </section>
  );
}

export { ignoreViewOnlySearch as shouldRevalidate } from '../../../lib/routeWarmup';

export function clientLoader({
  request,
  params,
}: {
  request: Request;
  params: { documentId?: string };
}) {
  const id = params.documentId;
  return warmRoute(request, (client) =>
    id
      ? client.prefetchQuery({
          queryKey: studioKey(id),
          queryFn: ({ signal }) => readStudioTarget(id, signal),
        })
      : undefined,
  );
}

export default function StudioPage() {
  const t = useLanguage();
  const { documentId = '' } = useParams();
  const query = useQuery({
    queryKey: studioKey(documentId),
    queryFn: ({ signal }) => readStudioTarget(documentId, signal),
    enabled: Boolean(documentId),
  });
  if (query.isLoading)
    return (
      <div className={['flex items-center justify-center', styles.state].filter(Boolean).join(' ')}>
        <Spinner size="md" label={t({ en: 'Loading your project', zh: '正在加载项目' })} />
      </div>
    );
  const target = query.data;
  if (target?.kind === 'office')
    return (
      <Suspense fallback={null}>
        <OfficeStudio key={documentId} file={target.file} />
      </Suspense>
    );
  const document = target?.kind === 'artifact' ? target.document : null;
  if (!document)
    return (
      <div className={['flex items-center justify-center', styles.state].filter(Boolean).join(' ')}>
        <Alert color="red" title={t({ en: 'Could not open this project', zh: '无法打开这个项目' })}>
          {query.error && <p>{errorMessage(query.error, t)}</p>}
          <Link to="/library">{t({ en: 'Back to library', zh: '返回资料空间' })}</Link>
        </Alert>
      </div>
    );
  return <StudioWorkspace key={documentId} id={documentId} document={document} />;
}
