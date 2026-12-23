import { Menu } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { lazy, Suspense, useEffect, useRef } from 'react';
import { useLanguage } from '../../lib/language';
import { IconButton } from '../../ui/IconButton';
import { Skeleton } from '../../ui/Skeleton';
import {
  DownloadIcon,
  ExpandIcon,
  ExternalLinkIcon,
  LibraryIcon,
  SidebarIcon,
  XmarkIcon,
} from '../../ui/icons';
import { canOpenOriginal, downloadLibraryEntry } from '../library/preview/download';
import { inlineFileUrl } from '../library/utils';
import { filePresentation, type ConversationFile } from './conversationFiles';
import styles from './conversationFiles.module.css';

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
        <IconButton ref={trigger} aria-label={label} title={label}>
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
  docked,
  expanded,
  onExpand,
  onClose,
}: {
  file: ConversationFile;
  docked: boolean;
  expanded: boolean;
  onExpand: () => void;
  onClose: () => void;
}) {
  const t = useLanguage();
  const close = t({ en: 'Close file preview', zh: '关闭文件预览' });
  const download = t({ en: 'Download file', zh: '下载文件' });
  const original = t({ en: 'Open original in a new tab', zh: '在新标签页打开原文件' });
  const expand = expanded
    ? t({ en: 'Restore split view', zh: '恢复分栏' })
    : t({ en: 'Expand file preview', zh: '展开文件预览' });
  const dockElement = useRef<HTMLElement>(null);
  const canExpand = useMediaQuery('(min-width: 64em)');

  useEffect(() => {
    if (!docked) return;
    // The source menu has its own focus restoration; move focus after it closes.
    const frame = window.requestAnimationFrame(() =>
      dockElement.current?.focus({ preventScroll: true }),
    );
    return () => window.cancelAnimationFrame(frame);
  }, [docked, file.entry.key]);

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
        onClose={onClose}
      />
    </Suspense>
  );
  return (
    <aside
      ref={dockElement}
      tabIndex={-1}
      className={styles.dock}
      aria-label={t({ en: 'File preview', zh: '文件预览' })}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <header className={styles.bar}>
        <span className={styles.title} title={file.entry.name}>
          {file.entry.name}
        </span>
        <div className={styles.controls}>
          {canOpenOriginal(file.entry) && (
            <IconButton
              compact
              aria-label={original}
              title={original}
              onClick={() =>
                window.open(inlineFileUrl(file.entry.id), '_blank', 'noopener,noreferrer')
              }
            >
              <ExternalLinkIcon size={17} />
            </IconButton>
          )}
          <IconButton
            compact
            aria-label={download}
            title={download}
            onClick={() => downloadLibraryEntry(file.entry)}
          >
            <DownloadIcon size={17} />
          </IconButton>
          {canExpand && (
            <IconButton
              compact
              aria-label={expand}
              title={expand}
              aria-pressed={expanded}
              onClick={onExpand}
            >
              {expanded ? <SidebarIcon size={17} /> : <ExpandIcon size={17} />}
            </IconButton>
          )}
          <IconButton compact aria-label={close} title={close} onClick={onClose}>
            <XmarkIcon size={17} />
          </IconButton>
        </div>
      </header>
      <div className={styles.body}>{preview}</div>
    </aside>
  );
}
