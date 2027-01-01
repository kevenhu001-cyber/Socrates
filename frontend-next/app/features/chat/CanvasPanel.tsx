import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';
import { Typography } from '@heroui/react/typography';
import { useMediaQuery } from '@mantine/hooks';
import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { Alert } from '../../ui/Alert';
import { Drawer } from '../../ui/Drawer';
import { Textarea } from '../../ui/Fields';
import { IconButton } from '../../ui/IconButton';
import { useLanguage } from '../../lib/language';
import { XmarkIcon } from '../../ui/icons';
import styles from './chat.module.css';

/* Canvas: a per-conversation live Markdown document beside the chat. Editing
   and preview share the same text; on desktop the panel docks beside the
   transcript and pushes it, on phones it is a full-height sheet. The draft
   persists on-device; it can be sent to the composer or saved to the library. */
export function CanvasPanel({
  opened,
  onClose,
  text,
  onChange,
  saved,
  saving,
  saveError,
  incognito,
  onAsk,
  onSave,
}: Readonly<{
  opened: boolean;
  onClose: () => void;
  text: string;
  onChange: (value: string) => void;
  saved: boolean;
  saving: boolean;
  saveError: Error | null;
  incognito: boolean;
  onAsk: () => void;
  onSave: () => void;
}>) {
  const t = useLanguage();
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const [preview, setPreview] = useState(false);
  const body = (
    <div className={styles.canvasStack}>
      <div className={styles.canvasToolbar}>
        <HeroButton
          variant={preview ? 'ghost' : 'secondary'}
          size="sm"
          aria-pressed={!preview}
          onPress={() => setPreview(false)}
        >
          {t({ en: 'Write', zh: '编辑' })}
        </HeroButton>
        <HeroButton
          variant={preview ? 'secondary' : 'ghost'}
          size="sm"
          aria-pressed={preview}
          onPress={() => setPreview(true)}
        >
          {t({ en: 'Preview', zh: '预览' })}
        </HeroButton>
      </div>
      {preview ? (
        <div className={styles.canvasPreview} aria-live="polite">
          {text.trim() ? (
            <ReactMarkdown
              remarkPlugins={[remarkGfm, remarkMath]}
              rehypePlugins={[rehypeKatex]}
            >
              {text}
            </ReactMarkdown>
          ) : (
            <p className={styles.canvasPreviewEmpty}>
              {t({ en: 'Nothing to preview yet.', zh: '还没有可预览的内容。' })}
            </p>
          )}
        </div>
      ) : (
        <Textarea
          variant="unstyled"
          aria-label={t({ en: 'Draft', zh: '草稿' })}
          autosize
          minRows={10}
          maxRows={30}
          value={text}
          placeholder={t({ en: 'Write or paste a draft here…', zh: '在这里写作或粘贴草稿…' })}
          onChange={(e) => onChange(e.currentTarget.value)}
        />
      )}
      {saveError && <Alert color="red">{saveError.message}</Alert>}
      {saved && (
        <output className="text-sm text-success">
          {t({ en: 'Saved to your library.', zh: '已存入资料空间。' })}
        </output>
      )}
      <div className={styles.canvasActions}>
        <HeroButton variant="ghost" size="sm" isDisabled={!text.trim()} onPress={onAsk}>
          {t({ en: 'Ask AI about this', zh: '向 AI 提问' })}
        </HeroButton>
        <HeroButton
          size="sm"
          isDisabled={!text.trim() || incognito}
          isPending={saving}
          onPress={onSave}
        >
          {saving ? <HeroSpinner size="sm" color="current" /> : null}
          {t({ en: 'Save to library', zh: '存入资料空间' })}
        </HeroButton>
      </div>
    </div>
  );
  if (mobile) {
    return (
      <Drawer
        opened={opened}
        onClose={onClose}
        position="right"
        size="lg"
        title={t({ en: 'Canvas', zh: '画布' })}
      >
        {body}
      </Drawer>
    );
  }
  return (
    <div className={styles.canvasTrack} inert={!opened} aria-hidden={!opened || undefined}>
      <aside className={styles.canvasPanel} aria-label={t({ en: 'Canvas', zh: '画布' })}>
        <header className={styles.canvasHeader}>
          <Typography.Paragraph size="sm" style={{ fontWeight: 600 }}>
            {t({ en: 'Canvas', zh: '画布' })}
          </Typography.Paragraph>
          <IconButton compact onClick={onClose} label={t({ en: 'Close canvas', zh: '关闭画布' })}>
            <XmarkIcon size={16} />
          </IconButton>
        </header>
        <div className={styles.canvasBody}>{body}</div>
      </aside>
    </div>
  );
}
