import { ComposerPrimitive, useAui, useAuiEvent, useAuiState } from '@assistant-ui/react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { useState } from 'react';
import { useLanguage } from '../../lib/language';
import { XmarkIcon } from '../../ui/icons';
import { ComposerAttachmentCard } from './ComposerAttachmentCard';
import type { useConversation } from './useConversation';
import styles from './chat.module.css';
import feedback from './attachmentFeedback.module.css';
import composerUi from './composerUi.module.css';

export function ComposerAttachmentList({
  uploads,
  queueing,
}: Readonly<{
  uploads: ReturnType<typeof useConversation>['uploads'];
  queueing: boolean;
}>) {
  const t = useLanguage();
  const aui = useAui();
  const draft = useAuiState((state) => state.composer.attachments);
  const submission = useAuiState((state) => state.composer.submission);
  const [notice, setNotice] = useState('');
  useAuiEvent('composer.attachmentAddError', ({ message, messageId }) => {
    if (!messageId) setNotice(message);
  });
  useAuiEvent('composer.send', ({ messageId }) => {
    if (!messageId) setNotice('');
  });

  if (!submission && !draft.length && !notice) return null;
  const failures = draft
    .map((file) => uploads.progress.get(file.id))
    .filter((item) => item?.state === 'failed');
  const blocked = failures.some((failure) => !failure.retryable);

  // A send detaches its files and text from the editable draft. Keep the
  // submitted group visible without mistaking a new draft for part of it.
  return (
    <div
      className={`${feedback.tray} ${composerUi.previewAttachmentGroup}`}
      data-slot="input-group-addon"
      data-align="block-start"
    >
      {submission?.text && (
        <div className={feedback.pending} dir="auto">
          {submission.text}
        </div>
      )}
      <div
        className={styles.attachmentList}
        data-slot="attachment-group"
        role="list"
        aria-label={t({ en: 'Attachments', zh: '附件' })}
      >
        {[...(submission?.attachments ?? []), ...draft].map((file, index) => {
          const submitting = index < (submission?.attachments.length ?? 0);
          const result = uploads.progress.get(file.id);
          const state =
            result?.state ??
            (submitting && file.status.type !== 'complete' ? 'uploading' : 'ready');
          return (
            <ComposerAttachmentCard
              key={file.id}
              file={file}
              state={state}
              size={uploads.files.get(file.id)?.size}
              error={result?.state === 'failed' ? result.error : undefined}
              onRemove={
                submitting
                  ? undefined
                  : () => void aui.composer.attachment({ id: file.id }).remove()
              }
            />
          );
        })}
      </div>
      {failures.length > 0 && (
        <div className={feedback.row}>
          <span>
            {blocked
              ? t({ en: 'Remove rejected files to send.', zh: '请先移除不支持的附件。' })
              : queueing
                ? t({
                    en: 'Retry the upload by queueing this message.',
                    zh: '排队发送可以重试上传。',
                  })
                : t({ en: 'Message not sent', zh: '消息未发送' })}
          </span>
          {!blocked && !queueing && (
            <ComposerPrimitive.Send asChild>
              <Button color="secondary" variant="soft" size="sm" pill type="button">
                {t({ en: 'Retry and send', zh: '重试并发送' })}
              </Button>
            </ComposerPrimitive.Send>
          )}
        </div>
      )}
      {notice && (
        <div className={feedback.row}>
          <span role="alert">{notice}</span>
          <Button
            color="secondary"
            variant="ghost"
            size="sm"
            uniform
            pill
            type="button"
            aria-label={t({ en: 'Dismiss attachment error', zh: '关闭附件提示' })}
            onClick={() => setNotice('')}
          >
            <XmarkIcon size={16} />
          </Button>
        </div>
      )}
    </div>
  );
}
