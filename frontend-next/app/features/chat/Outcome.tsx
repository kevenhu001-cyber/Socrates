import type { ReactNode } from 'react';
import { useLanguage } from '../../lib/language';
import { IconButton } from '../../ui/IconButton';
import { DownloadIcon, type UiIcon } from '../../ui/icons';
import { toast } from '../../ui/toast';
import { downloadStudioDocument } from '../library/studio/studioExport';
import styles from './outcome.module.css';

// Phrasing content only: this heading also lives inside a summary or file button.
export function OutcomeHeading({
  icon: Icon,
  color,
  title,
  children,
}: {
  icon: UiIcon;
  color?: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <>
      <span className={styles.mark} style={color ? { color } : undefined}>
        <Icon size={20} />
      </span>
      <span className={styles.caption}>
        <strong className={styles.name} dir="auto" title={title}>
          {title}
        </strong>
        {children != null && children !== '' && <span className={styles.meta}>{children}</span>}
      </span>
    </>
  );
}

export function MarkdownDownload({ title, body }: { title: string; body: string }) {
  const t = useLanguage();
  const label = t({ en: 'Download Markdown', zh: '下载 Markdown' });
  function download() {
    void downloadStudioDocument({ kind: 'writing', title, body }).catch(() => {
      toast({
        tone: 'error',
        message: t({ en: 'Could not prepare the download.', zh: '无法生成下载文件。' }),
      });
    });
  }
  return (
    <IconButton label={label} tooltip={label} isDisabled={!body.trim()} onClick={download}>
      <DownloadIcon size={18} />
    </IconButton>
  );
}
