import { Alert, TextInput } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { Components } from 'react-markdown';
import { Link } from 'react-router';
import { useCopyFeedback } from '../../lib/clipboard';
import { useLanguage } from '../../lib/language';
import { IconButton } from '../../ui/IconButton';
import { Modal } from '../../ui/Modal';
import { CheckIcon, CopyIcon, ExpandIcon, SuggestionArrowIcon } from '../../ui/icons';
import { LIBRARY_QUERY_KEY } from '../library/api';
import { createStudioDocument } from '../library/studio/studioApi';
import { studioPath, type WritingDocument } from '../library/studio/studioTypes';
import WritingEditor from '../library/studio/WritingEditor';
import editor from '../library/studio/WritingEditor.module.css';
import { setComposerText } from './Dictation';
import { useIncognito } from './incognito';
import { MarkdownDownload } from './Outcome';
import { RichText } from './RichText';
import styles from './writingCard.module.css';

const docComponents: Components = {
  strong: ({ children }) => <span className={styles.keyPhrase}>{children}</span>,
  mark: ({ children }) => <span className={styles.keyPhrase}>{children}</span>,
};

function plainTitle(line: string) {
  return line
    .trim()
    .replace(/^#{1,6}\s+/, '')
    .replace(/[*_`~]/g, '')
    .trim();
}

// The chat response is an immutable document snapshot. Only an explicit save
// makes a private Studio copy; incognito drafts cannot be saved to Studio.
export default function WritingCard({ text }: { text: string }) {
  const t = useLanguage();
  const client = useQueryClient();
  const incognito = useIncognito((state) => state.on);
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const { copy, status } = useCopyFeedback();
  const [draft, setDraft] = useState<WritingDocument | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const documentText = text.replace(/\r\n?/g, '\n').trim();
  const lines = documentText.split('\n');
  const firstIndex = lines.findIndex((line) => line.trim());
  const rawTitle = firstIndex >= 0 ? plainTitle(lines[firstIndex]!) : '';
  const title =
    Array.from(rawTitle).slice(0, 72).join('') || t({ en: 'Untitled document', zh: '未命名文稿' });
  const content = lines.slice(firstIndex + 1).join('\n').trim();
  const preview = content || documentText;
  const original: WritingDocument = { kind: 'writing', title, body: documentText };
  const save = useMutation({
    mutationFn: createStudioDocument,
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: LIBRARY_QUERY_KEY });
      setDraft(null);
    },
  });
  const suggestions = [
    {
      label: t({ en: 'Trim redundancy, keep the length', zh: '删减冗余表述并保持篇幅' }),
      prompt: t({
        en: 'Trim the redundant wording above while keeping roughly the same length.',
        zh: '请删减上面的冗余表述，同时尽量保持篇幅不变。',
      }),
    },
    {
      label: t({ en: 'Shorten long sentences for smoother flow', zh: '压缩长句并提升表达流畅度' }),
      prompt: t({
        en: 'Shorten the long sentences above and make the writing flow more smoothly.',
        zh: '请压缩上面的长句，让整体表达更流畅。',
      }),
    },
  ];

  function ask(prompt: string) {
    const composer = document.querySelector('[data-composer-root]');
    const textarea = composer?.querySelector('textarea');
    const existing = textarea instanceof HTMLTextAreaElement ? textarea.value.trim() : '';
    setComposerText(composer, existing ? existing + '\n\n' + prompt : prompt);
    window.requestAnimationFrame(() => {
      if (textarea instanceof HTMLTextAreaElement) textarea.focus();
    });
  }

  function editDocument() {
    setExpanded(false);
    if (save.isError) save.reset();
    setDiscarding(false);
    setDraft(original);
  }

  function close() {
    if (save.isPending) return;
    if (draft && (draft.body !== documentText || draft.title !== title)) setDiscarding(true);
    else setDraft(null);
  }

  return (
    <div className={styles.result} data-writing-result>
      <article className={styles.document} aria-label={title}>
        <header className={styles.docHeader}>
          <span className={styles.docLabel} dir="auto" title={title}>
            {title}
          </span>
          <div className={styles.docActions}>
            <IconButton
              aria-label={
                status === 'copied'
                  ? t({ en: 'Copied', zh: '已复制' })
                  : t({ en: 'Copy document', zh: '复制文稿' })
              }
              title={
                status === 'copied'
                  ? t({ en: 'Copied', zh: '已复制' })
                  : t({ en: 'Copy document', zh: '复制文稿' })
              }
              onClick={() => void copy(documentText)}
            >
              {status === 'copied' ? <CheckIcon size={18} /> : <CopyIcon size={18} />}
            </IconButton>
            <IconButton
              aria-label={t({ en: 'Expand document', zh: '展开文稿' })}
              title={t({ en: 'Expand document', zh: '展开文稿' })}
              onClick={() => setExpanded(true)}
            >
              <ExpandIcon size={18} />
            </IconButton>
          </div>
        </header>
        <div className={styles.docBody}>
          <RichText text={preview} components={docComponents} />
        </div>
      </article>
      <div className={styles.tray} role="group" aria-label={t({ en: 'Suggested edits', zh: '修改建议' })}>
        {suggestions.map((suggestion) => (
          <button
            key={suggestion.label}
            type="button"
            className={styles.suggestion}
            onClick={() => ask(suggestion.prompt)}
          >
            <SuggestionArrowIcon size={17} aria-hidden />
            <span>{suggestion.label}</span>
          </button>
        ))}
      </div>

      <Modal
        opened={expanded}
        onClose={() => setExpanded(false)}
        fullScreen={mobile}
        size="lg"
        title={title}
        closeButtonProps={{ 'aria-label': t({ en: 'Close', zh: '关闭' }) }}
      >
        <div className={styles.expanded}>
          <div className={styles.expandedBody}>
            <RichText text={preview} components={docComponents} />
          </div>
          <div className={styles.expandedFooter}>
            <Button
              size="md"
              color="secondary"
              variant="soft"
              pill
              onClick={editDocument}
              disabled={!documentText}
            >
              {t({ en: 'Edit', zh: '编辑' })}
            </Button>
            <Button
              size="md"
              color="secondary"
              variant="ghost"
              pill
              aria-live="polite"
              disabled={!documentText}
              onClick={() => void copy(documentText)}
            >
              {status === 'copied'
                ? t({ en: 'Copied', zh: '已复制' })
                : status === 'failed'
                  ? t({ en: 'Copy failed', zh: '复制失败' })
                  : t({ en: 'Copy', zh: '复制' })}
            </Button>
            <MarkdownDownload title={title} body={documentText} />
          </div>
        </div>
      </Modal>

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
            {save.data && (
              <div className={editor.footer} role="status">
                <Link to={studioPath(save.data.id)}>
                  {t({ en: 'Open saved copy', zh: '打开已存副本' })}
                </Link>
              </div>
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
