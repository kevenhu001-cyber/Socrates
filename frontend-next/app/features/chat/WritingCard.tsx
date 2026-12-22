import { Alert, TextInput } from '@mantine/core';
import { Modal } from '../../ui/Modal';
import { useMediaQuery } from '@mantine/hooks';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { useCopyFeedback } from '../../lib/clipboard';
import { useLanguage } from '../../lib/language';
import { FileTextIcon } from '../../ui/icons';
import { LIBRARY_QUERY_KEY } from '../library/api';
import { createStudioDocument } from '../library/studio/studioApi';
import { studioPath, type WritingDocument } from '../library/studio/studioTypes';
import WritingEditor from '../library/studio/WritingEditor';
import editor from '../library/studio/WritingEditor.module.css';
import { useIncognito } from './incognito';
import { MarkdownDownload, OutcomeHeading } from './Outcome';
import styles from './outcome.module.css';

// The chat response is an immutable snapshot. Only an explicit save makes
// a private Studio copy; incognito drafts cannot be saved to Studio.
export default function WritingCard({ text }: { text: string }) {
  const t = useLanguage();
  const client = useQueryClient();
  const incognito = useIncognito((state) => state.on);
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const { copy, status } = useCopyFeedback();
  const [draft, setDraft] = useState<WritingDocument | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const body = text.replace(/\r\n?/g, '\n');
  const firstLine = body
    .trim()
    .split('\n', 1)[0]
    .replace(/^#{1,6}\s+/, '')
    .trim();
  const title =
    Array.from(firstLine).slice(0, 72).join('') || t({ en: 'Untitled document', zh: '未命名文稿' });
  const original: WritingDocument = { kind: 'writing', title, body };
  const save = useMutation({
    mutationFn: createStudioDocument,
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: LIBRARY_QUERY_KEY });
      setDraft(null);
    },
  });

  function close() {
    if (save.isPending) return;
    if (draft && (draft.body !== body || draft.title !== title)) setDiscarding(true);
    else setDraft(null);
  }

  return (
    <div className={styles.result} data-writing-result>
      <div className={styles.summary}>
        <OutcomeHeading icon={FileTextIcon} title={title}>
          <span role="status">
            {save.data ? (
              <Link to={studioPath(save.data.id)}>
                {t({ en: 'Open saved copy', zh: '打开已存副本' })}
              </Link>
            ) : (
              t({ en: 'Draft · Markdown', zh: '文稿 · Markdown' })
            )}
          </span>
        </OutcomeHeading>
        <div className={styles.actions}>
          <Button
            size="md"
            color="secondary"
            variant="soft"
            pill
            aria-haspopup="dialog"
            onClick={() => {
              if (save.isError) save.reset();
              setDiscarding(false);
              setDraft(original);
            }}
          >
            {t({ en: 'Edit', zh: '编辑' })}
          </Button>
          <MarkdownDownload title={title} body={body} />
        </div>
      </div>
      <Modal
        opened={Boolean(draft)}
        onClose={close}
        fullScreen={mobile}
        size="lg"
        title={t({ en: 'Edit draft', zh: '编辑文稿' })}
        closeButtonProps={{ 'aria-label': t({ en: 'Close', zh: '关闭' }) }}
      >
        {draft && (
          <div className={editor.dialog}>
            <TextInput
              value={draft.title}
              maxLength={255}
              disabled={save.isPending || discarding}
              aria-label={t({ en: 'Document name', zh: '文稿名称' })}
              onChange={(event) => setDraft({ ...draft, title: event.currentTarget.value })}
            />
            <WritingEditor
              value={draft}
              onChange={setDraft}
              disabled={save.isPending || discarding}
            >
              {!discarding && (
                <div className={editor.footer}>
                  <MarkdownDownload title={draft.title} body={draft.body} />
                  <Button
                    color="secondary"
                    variant="ghost"
                    size="sm"
                    pill
                    aria-live="polite"
                    disabled={!draft.body.trim()}
                    onClick={() => void copy(draft.body)}
                  >
                    {status === 'copied'
                      ? t({ en: 'Copied', zh: '已复制' })
                      : status === 'failed'
                        ? t({ en: 'Copy failed', zh: '复制失败' })
                        : t({ en: 'Copy', zh: '复制' })}
                  </Button>
                  {!incognito && (
                    <Button
                      color="primary"
                      size="sm"
                      pill
                      loading={save.isPending}
                      disabled={save.isPending || !draft.title.trim() || !draft.body.trim()}
                      onClick={() => save.mutate(draft)}
                    >
                      {t({ en: 'Save copy to Library', zh: '保存副本到资料空间' })}
                    </Button>
                  )}
                </div>
              )}
            </WritingEditor>
            {save.error && (
              <Alert color="red" role="alert">
                {save.error.message}
              </Alert>
            )}
            {discarding && (
              <div className={editor.footer} role="alert">
                <span>{t({ en: 'Discard unsaved edits?', zh: '放弃未保存的修改？' })}</span>
                <Button
                  color="secondary"
                  variant="ghost"
                  size="sm"
                  pill
                  onClick={() => setDraft(null)}
                >
                  {t({ en: 'Discard', zh: '放弃' })}
                </Button>
                <Button color="primary" size="sm" pill onClick={() => setDiscarding(false)}>
                  {t({ en: 'Keep editing', zh: '继续编辑' })}
                </Button>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
