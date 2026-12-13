import { ComposerPrimitive, useAui, useAuiEvent, useAuiState } from '@assistant-ui/react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { useState } from 'react';
import { useLanguage } from '../../lib/language';
import { XmarkIcon } from '../../ui/icons';
import { ComposerAttachmentCard } from './ComposerAttachmentCard';
import type { useConversation } from './useConversation';
import styles from './chat.module.css';
import feedback from './attachmentFeedback.module.css';

export function ComposerAttachmentList({ uploads }: Readonly<{ uploads: ReturnType<typeof useConversation>['uploads'] }>) {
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
  const failures = draft.map((file) => uploads.progress.get(file.id)).filter((item) => item?.state === 'failed');
  const blocked = failures.some((failure) => !failure.retryable);

  // A send detaches its files and text from the editable draft. Keep the
  // submitted group visible without mistaking a new draft for part of it.
  return <div className={feedback.tray}>
    {submission?.text && <div className={feedback.pending} dir="auto">{submission.text}</div>}
    <div className={styles.attachmentList}>
      {[...(submission?.attachments ?? []), ...draft].map((file, index) => {
        const submitting = index < (submission?.attachments.length ?? 0);
        const result = uploads.progress.get(file.id);
        const state = result?.state ?? (submitting && file.status.type !== 'complete' ? 'uploading' : 'ready');
        return <ComposerAttachmentCard key={file.id} file={file} state={state}
          size={uploads.files.get(file.id)?.size}
          error={result?.state === 'failed' ? result.error : undefined}
          onRemove={submitting ? undefined : () => void aui.composer.attachment({ id: file.id }).remove()} />;
      })}
    </div>
    {failures.length > 0 && <div className={feedback.row}>
      <span>{blocked ? t({ en: 'Remove rejected files to send.', zh: '请先移除不支持的附件。' })
        : t({ en: 'Message not sent', zh: '消息未发送' })}</span>
      {!blocked && <ComposerPrimitive.Send asChild>
        <Button color="secondary" variant="soft" size="sm" pill type="button">
          {t({ en: 'Retry and send', zh: '重试并发送' })}
        </Button>
      </ComposerPrimitive.Send>}
    </div>}
    {notice && <div className={feedback.row}>
      <span role="alert">{notice}</span>
      <Button color="secondary" variant="ghost" size="sm" uniform pill type="button"
        aria-label={t({ en: 'Dismiss attachment error', zh: '关闭附件提示' })} onClick={() => setNotice('')}>
        <XmarkIcon size={16} />
      </Button>
    </div>}
  </div>;
}
