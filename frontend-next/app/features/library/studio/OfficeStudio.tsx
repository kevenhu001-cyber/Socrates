import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';

import { Alert } from '../../../ui/Alert';

import { Modal } from '../../../ui/Modal';
import { useHotkeys } from '@mantine/hooks';
import { useResolvedAppearance } from '../../../lib/display';

import { useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useBlocker, useBeforeUnload, useNavigate } from 'react-router';
import { useLanguage } from '../../../lib/language';
import {
  ArrowLeftIcon,
  ChatIcon,
  CheckCircleIcon,
  DownloadIcon,
  FileTextIcon,
} from '../../../ui/icons';
import { Skeleton } from '../../../ui/Skeleton';
import { Spinner } from '../../../ui/Spinner';
import { LIBRARY_QUERY_KEY } from '../api';
import { WritingAssistant } from './WritingAssistant';
import {
  DOCX_MIME,
  PPTX_MIME,
  XLSX_MIME,
  getOfficeFileBytes,
  getOfficeFileText,
  isDocxMime,
  saveOfficeFile,
  type OfficeEditorHandle,
  type OfficeFileMeta,
} from './officeApi';
import { capturePptxAiTarget } from './officePptxAi';
import styles from './studio.module.css';
import './officeTheme.css';
import '@docx-editor.dev/react/styles.css';
import '@pptx-editor.dev/react/styles.css';

const OfficeDocxSurface = lazy(() =>
  import('./OfficeDocxSurface').then((m) => ({ default: m.OfficeDocxSurface })),
);
const OfficePptxSurface = lazy(() =>
  import('./OfficePptxSurface').then((m) => ({ default: m.OfficePptxSurface })),
);
const OfficeXlsxSurface = lazy(() =>
  import('./OfficeXlsxSurface').then((m) => ({ default: m.OfficeXlsxSurface })),
);

const EXT = { [DOCX_MIME]: '.docx', [PPTX_MIME]: '.pptx', [XLSX_MIME]: '.xlsx' } as const;
const stripExt = (name: string) => name.replace(/\.(docx|pptx|xlsx)$/i, '');

interface DocxFacade {
  query?: (q: { type: 'selectedText' }) => unknown;
  exec?: (c: { type: 'pasteWithoutFormatting'; text: string }) => { ok: boolean; reason?: string };
}

export default function OfficeStudio({ file }: { file: OfficeFileMeta }) {
  const t = useLanguage();
  const navigate = useNavigate();
  const client = useQueryClient();
  const colorScheme = useResolvedAppearance();
  const docx = isDocxMime(file.mimeType);
  const xlsx = file.mimeType === XLSX_MIME;
  const ext = EXT[file.mimeType as keyof typeof EXT] ?? '';

  const [bytes, setBytes] = useState<Uint8Array>();
  const [loadError, setLoadError] = useState('');
  const [name, setName] = useState(stripExt(file.name));
  const [dirty, setDirty] = useState(false);
  const [pendingEdit, setPendingEdit] = useState(false);
  const hasChanges = dirty || pendingEdit;
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const [savedTick, setSavedTick] = useState(false);
  const editorRef = useRef<OfficeEditorHandle>(null);
  const readyAt = useRef(0);
  const nameRef = useRef(name);
  const dirtyRef = useRef(false);
  const pendingEditRef = useRef(false);
  const revision = useRef(0);
  const saveInFlight = useRef(false);

  const noteEdit = useCallback(() => {
    revision.current += 1;
    dirtyRef.current = true;
    setDirty(true);
    setSavedTick(false);
  }, []);

  const notePendingEdit = useCallback((pending: boolean) => {
    pendingEditRef.current = pending;
    setPendingEdit(pending);
  }, []);

  const editName = useCallback(
    (next: string) => {
      if (nameRef.current === next) return;
      nameRef.current = next;
      setName(next);
      noteEdit();
    },
    [noteEdit],
  );

  /* Vendor initialization may emit change notifications. The native XLSX
     editor only emits actual mutations and bypasses this vendor-only gate. */
  const markDirty = useCallback(() => {
    if (!saveInFlight.current && readyAt.current && Date.now() - readyAt.current < 1000) return;
    noteEdit();
  }, [noteEdit]);

  useEffect(() => {
    let live = true;
    getOfficeFileBytes(file.id)
      .then((data) => {
        if (live) {
          readyAt.current = Date.now();
          setBytes(data);
        }
      })
      .catch((error) => {
        if (live) setLoadError(error instanceof Error ? error.message : String(error));
      });
    return () => {
      live = false;
    };
  }, [file.id]);

  const save = useCallback(async () => {
    if (!editorRef.current || saveInFlight.current) return;
    editorRef.current.commitPendingEdit?.();
    const handle = editorRef.current;
    if (!handle) return;
    saveInFlight.current = true;
    const snapshotRevision = revision.current;
    const snapshotName = nameRef.current.trim() || stripExt(file.name) || 'Untitled';
    setSaving(true);
    setSaveError('');
    setSavedTick(false);
    try {
      const out = await handle.save();
      if (!out || !out.byteLength)
        throw new Error(
          t({ en: 'The editor returned an empty document.', zh: '编辑器返回了空文档。' }),
        );
      const meta = await saveOfficeFile(file.id, snapshotName + ext, file.mimeType, out);
      // Edits made during serialization or upload belong to the next save.
      if (revision.current === snapshotRevision) {
        nameRef.current = stripExt(meta.name);
        setName(nameRef.current);
        dirtyRef.current = false;
        setDirty(false);
        setSavedTick(true);
      }
      void client.invalidateQueries({ queryKey: LIBRARY_QUERY_KEY });
      void client.invalidateQueries({ queryKey: ['studio', file.id] });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : String(error));
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }
  }, [client, ext, file.id, file.mimeType, file.name, t]);

  const download = useCallback(async () => {
    setDownloadError('');
    const clean = !dirtyRef.current && !pendingEditRef.current;
    try {
      // A clean file can be downloaded without a working renderer. Reuse
      // its loaded source, or fetch the persisted bytes after a save.
      let out: Uint8Array | null | undefined;
      if (clean) {
        out = bytes && !savedTick ? bytes : await getOfficeFileBytes(file.id);
      } else {
        editorRef.current?.commitPendingEdit?.();
        out = await editorRef.current?.save();
      }
      if (!out || (!clean && !out.byteLength)) throw new Error('Document unavailable');
      const blob = new Blob([out.buffer as ArrayBuffer], { type: file.mimeType });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = (nameRef.current.trim() || 'document') + ext;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1_000);
    } catch {
      // Never silently replace unsaved edits with a download of the old file.
      setDownloadError(clean
        ? t({ en: 'Could not download this file. Try again.', zh: '无法下载此文件，请重试。' })
        : t({ en: 'Could not download the edited file. Save your changes and try again.', zh: '无法下载已编辑的文件。请保存修改后重试。' }));
    }
  }, [bytes, ext, file.id, file.mimeType, savedTick, t]);

  const askSocrates = useCallback(async () => {
    let text = '';
    try {
      const result = await getOfficeFileText(file.id);
      text = result.text ?? '';
    } catch {
      /* empty-catch: intentional — document context is best-effort */
    }
    if (text.length > 28000) text = text.slice(0, 28000) + '\n…';
    const prompt =
      t({
        en: 'Help me with this document. You can suggest edits, answer questions about it, or rewrite sections — I will apply changes in the editor.\n\nDocument text:\n',
        zh: '请帮我处理这份文档。你可以给出修改建议、回答相关问题或改写段落——我会在编辑器里应用修改。\n\n文档内容：\n',
      }) + text;
    void navigate('/', { state: { composePrompt: prompt } });
  }, [file.id, navigate, t]);

  const captureAi = useCallback(() => {
    if (!docx) {
      return capturePptxAiTarget(editorRef.current?.getEditor(), {
        notReady: t({ en: 'Editor is not ready.', zh: '编辑器尚未就绪。' }),
        refused: t({ en: 'The editor refused this edit.', zh: '编辑器拒绝了这次修改。' }),
        changed: t({
          en: 'The document changed since the text was captured. Capture it again.',
          zh: '文档在抓取文字后已被修改，请重新抓取。',
        }),
      });
    }
    const facade = editorRef.current?.getEditor() as DocxFacade | null;
    let text = '';
    try {
      const result = facade?.query?.({ type: 'selectedText' });
      if (typeof result === 'string') text = result;
    } catch {
      /* empty-catch: intentional — no selection is readable */
    }
    return {
      text,
      apply: (proposal: string) => {
        if (!facade?.exec)
          throw new Error(t({ en: 'Editor is not ready.', zh: '编辑器尚未就绪。' }));
        const result = facade.exec({ type: 'pasteWithoutFormatting', text: proposal });
        if (result && result.ok === false) {
          throw new Error(
            result.reason ||
              t({ en: 'The editor refused this edit.', zh: '编辑器拒绝了这次修改。' }),
          );
        }
      },
    };
  }, [docx, t]);

  useHotkeys(
    [
      [
        'mod+s',
        (event) => {
          event.preventDefault();
          void save();
        },
      ],
    ],
    [],
  );

  useBeforeUnload(
    useCallback((event) => {
      if (!dirtyRef.current && !pendingEditRef.current) return;
      event.preventDefault();
      event.returnValue = '';
    }, []),
  );
  const blocker = useBlocker(hasChanges);
  useEffect(() => {
    if (!hasChanges && blocker.state === 'blocked') blocker.proceed();
  }, [blocker, hasChanges]);

  const title = name.trim() || t({ en: 'Untitled', zh: '未命名' });
  const fileType = docx ? 'DOCX' : xlsx ? 'XLSX' : 'PPTX';
  const status = saving
    ? t({ en: 'Saving…', zh: '正在保存…' })
    : saveError
      ? t({ en: 'Not saved', zh: '尚未保存' })
      : hasChanges
        ? t({ en: 'Unsaved changes', zh: '有未保存的修改' })
        : savedTick
          ? t({ en: 'Saved', zh: '已保存' })
          : t({ en: 'Saved', zh: '已保存' });

  return (
    <section className={`${styles.studio} officeScope`} data-studio-kind="office">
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
          <input
            type="text"
            aria-label={t({ en: 'Document name', zh: '文稿名称' })}
            maxLength={255}
            value={name}
            placeholder={t({ en: 'Untitled', zh: '未命名' })}
            onChange={(event) => editName(event.currentTarget.value)}
          />
        </span>
        <span className={styles.status} role="status">
          {!saving && !saveError && (hasChanges || savedTick) ? (
            hasChanges ? (
              status
            ) : (
              <CheckCircleIcon size={15} aria-label={status} />
            )
          ) : (
            status
          )}
        </span>
        <div className={styles.actions}>
          <HeroButton
            variant="ghost"
            size="sm"
            aria-label={t({ en: 'Continue in chat', zh: '在对话中继续' })}
            onPress={() => void askSocrates()}
          >
            <ChatIcon size={16} />
            <span>{t({ en: 'Ask Socrates', zh: '询问 Socrates' })}</span>
          </HeroButton>
          {!xlsx && <WritingAssistant capture={captureAi} format="word" />}
          <HeroButton variant="secondary" size="sm" onPress={() => void download()}>
            <DownloadIcon size={16} />
            <span>{fileType}</span>
          </HeroButton>
          <HeroButton
            size="sm"
            isPending={saving}
            isDisabled={!hasChanges && !saveError}
            onPress={() => void save()}
          >
            {saving ? <HeroSpinner size="sm" color="current" /> : null}
            {t({ en: 'Save', zh: '保存' })}
          </HeroButton>
        </div>
      </header>

      {saveError && (
        <Alert className={styles.notice} color="red" role="alert">
          {saveError}
        </Alert>
      )}
      {downloadError && (
        <Alert className={styles.notice} color="red" role="alert">
          {downloadError}
        </Alert>
      )}
      {loadError && (
        <Alert className={styles.notice} color="red" role="alert">
          {t({ en: 'Could not open this file.', zh: '无法打开这个文件。' })} {loadError}
        </Alert>
      )}

      <div className={styles.surface}>
        <Suspense
          fallback={
            <div className="flex items-center justify-center" style={{ ...{ height: '100%' } }}>
              <Spinner size="md" label={t({ en: 'Loading editor', zh: '正在加载编辑器' })} />
            </div>
          }
        >
          {!bytes ? (
            loadError ? null : (
              <div
                className={styles.loading}
                role="status"
                aria-label={t({ en: 'Loading editor', zh: '正在加载编辑器' })}
              >
                <Skeleton style={{ height: '100%' }} />
              </div>
            )
          ) : xlsx ? (
            <OfficeXlsxSurface
              ref={editorRef}
              bytes={bytes}
              title={title}
              colorMode={colorScheme === 'dark' ? 'dark' : 'light'}
              chinese={document.documentElement.lang.startsWith('zh')}
              onChange={noteEdit}
              onPendingChange={notePendingEdit}
              onRequestSave={() => void save()}
            />
          ) : docx ? (
            <OfficeDocxSurface
              ref={editorRef}
              bytes={bytes}
              title={title}
              colorMode={colorScheme === 'dark' ? 'dark' : 'light'}
              chinese={document.documentElement.lang.startsWith('zh')}
              onChange={markDirty}
              onTitleChange={(next) => editName(stripExt(next))}
              onRequestSave={() => void save()}
            />
          ) : (
            <OfficePptxSurface
              ref={editorRef}
              bytes={bytes}
              title={title}
              colorMode={colorScheme === 'dark' ? 'dark' : 'light'}
              chinese={document.documentElement.lang.startsWith('zh')}
              onChange={markDirty}
              onRequestSave={() => void save()}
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
        <p>{t({ en: 'Save this file before leaving?', zh: '是否先保存再离开？' })}</p>
        {saveError && <Alert color="red">{saveError}</Alert>}
        <div className={styles.leave}>
          <HeroButton
            variant="ghost"
            onClick={() => blocker.state === 'blocked' && blocker.reset()}
          >
            {t({ en: 'Keep editing', zh: '继续编辑' })}
          </HeroButton>
          <HeroButton
            variant="secondary"
            size="sm"
            isDisabled={saving}
            onPress={() => blocker.state === 'blocked' && blocker.proceed()}
          >
            {t({ en: 'Leave without saving', zh: '不保存离开' })}
          </HeroButton>
          <HeroButton size="sm" isPending={saving} onPress={() => void save()}>
            {saving ? <HeroSpinner size="sm" color="current" /> : null}
            {t({ en: 'Save and leave', zh: '保存并离开' })}
          </HeroButton>
        </div>
      </Modal>
    </section>
  );
}
