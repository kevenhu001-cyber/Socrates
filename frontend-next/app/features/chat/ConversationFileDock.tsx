import { Menu } from '../../ui/Menu';
import { lazy, Suspense, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../../lib/language';
import { useFullscreenDialog } from '../../lib/useFullscreenDialog';
import { IconButton } from '../../ui/IconButton';
import { Skeleton } from '../../ui/Skeleton';
import { DownloadIcon, ExternalLinkIcon, LibraryIcon, XmarkIcon } from '../../ui/icons';
import { canOpenOriginal, downloadLibraryEntry } from '../library/preview/download';
import { inlineFileUrl } from '../library/utils';
import { filePresentation, type ConversationFile } from './conversationFiles';
import styles from './conversationFiles.module.css';
import type { MessageActionHandlers } from './sessionContext';

const Preview = lazy(() =>
  import('../library/FilePreviewModal').then(({ FilePreviewModal }) => ({
    default: FilePreviewModal,
  })),
);

export function ConversationOutputsMenu({
  files,
  onPreview,
}: {
  files: readonly ConversationFile[];
  onPreview: (file: ConversationFile, origin?: HTMLElement) => void;
}) {
  const t = useLanguage();
  const trigger = useRef<HTMLButtonElement>(null);
  if (!files.length) return null;
  const label = t({ en: 'Conversation outputs', zh: '对话输出' });

  return (
    <Menu position="bottom-end" width={272} offset={8}>
      <Menu.Target>
        <IconButton ref={trigger} label={label} tooltip={label}>
          <LibraryIcon size={20} />
        </IconButton>
      </Menu.Target>
      <Menu.Dropdown className={styles.outputMenu}>
        <Menu.Label>{t({ en: 'Outputs', zh: '输出' })}</Menu.Label>
        {files.map((file) => {
          const { Icon, color, label: typeLabel } = filePresentation(file.entry, t);
          return (
            <Menu.Item
              key={file.entry.key}
              className={styles.outputItem}
              aria-label={file.entry.name}
              leftSection={<Icon size={17} style={{ color }} />}
              rightSection={<span className={styles.fileType}>{typeLabel}</span>}
              onClick={() => onPreview(file, trigger.current ?? undefined)}
            >
              <span title={file.entry.name}>{file.entry.name}</span>
            </Menu.Item>
          );
        })}
      </Menu.Dropdown>
    </Menu>
  );
}

export function ConversationFileDock({
  file,
  onClose,
  quotePdf,
}: {
  file: ConversationFile;
  onClose: () => void;
  quotePdf?: MessageActionHandlers['quotePdf'];
}) {
  const t = useLanguage();
  const close = t({ en: 'Close file preview', zh: '关闭文件预览' });
  const download = t({ en: 'Download file', zh: '下载文件' });
  const original = t({ en: 'Open original in a new tab', zh: '在新标签页打开原文件' });
  const trapFocus = useFullscreenDialog(true, undefined, onClose);
  const presentation = filePresentation(file.entry, t);
  const KindIcon = presentation.Icon;

  const preview = (
    <Suspense
      fallback={
        <div
          className={styles.loading}
          role="status"
          aria-label={t({ en: 'Loading file preview', zh: '正在加载文件预览' })}
        >
          <Skeleton style={{ height: '100%' }} />
        </div>
      }
    >
      <Preview
        key={file.entry.key}
        opened
        entry={file.entry}
        t={t}
        generated={file.generated}
        embedded
        contained
        onClose={onClose}
        onQuote={quotePdf ? (page, text) => {
          if (quotePdf(file.entry.name, page, text)) onClose();
        } : undefined}
      />
    </Suspense>
  );
  return createPortal(
    <aside
      ref={trapFocus}
      tabIndex={-1}
      className={styles.dock}
      role="dialog"
      aria-modal="true"
      aria-label={t({ en: 'File preview', zh: '文件预览' })}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <header className={styles.bar}>
        <span className={styles.identity}>
          <span
            className={styles.kind}
            style={{ color: presentation.color }}
            aria-hidden="true"
          >
            <KindIcon size={18} />
          </span>
          <span className={styles.titles}>
            <span className={styles.title} title={file.entry.name}>
              {file.entry.name}
            </span>
            <span className={styles.meta}>{presentation.metadata}</span>
          </span>
        </span>
        <div className={styles.controls}>
          {canOpenOriginal(file.entry) && (
            <IconButton
              compact
              label={original}
              tooltip={original}
              onClick={() =>
                window.open(inlineFileUrl(file.entry.id), '_blank', 'noopener,noreferrer')
              }
            >
              <ExternalLinkIcon size={17} />
            </IconButton>
          )}
          <IconButton
            compact
            label={download}
            tooltip={download}
            onClick={() => downloadLibraryEntry(file.entry)}
          >
            <DownloadIcon size={17} />
          </IconButton>
          <IconButton compact label={close} tooltip={close} onClick={onClose}>
            <XmarkIcon size={17} />
          </IconButton>
        </div>
      </header>
      <div className={styles.body} tabIndex={-1} data-autofocus>
        {preview}
      </div>
    </aside>,
    document.body,
  );
}
