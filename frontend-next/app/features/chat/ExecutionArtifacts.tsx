import { Anchor, Button, Group, Stack, Text } from '@mantine/core';
import { lazy, Suspense, useRef, useState } from 'react';
import type { ToolArtifactRef } from '@socrates/core/toolModel';
import { useLanguage } from '../../lib/language';
import { getExecutionPreviewKind, isExecutionMarkup } from '../library/preview/executionFile';
import { libraryEntryIcon, rawFileUrl } from '../library/utils';
import type { LibraryEntry } from '../library/types';

const Preview = lazy(() => import('../library/FilePreviewModal')
  .then(({ FilePreviewModal }) => ({ default: FilePreviewModal })));

/* Files a code run stored come back as ordinary library entries so the same
   viewer (image/media/text/office branches) previews them; markup is the one
   generated-only path that needs the bounded raw fetch + static frame. */
export default function ExecutionArtifacts({ artifacts }: { artifacts: ToolArtifactRef[] }) {
  const t = useLanguage();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const entries: LibraryEntry[] = artifacts.map((file) => ({
    key: `execution:${file.id}`,
    id: file.id,
    source: 'file',
    name: file.name,
    kind: 'file',
    mimeType: file.mimeType,
  }));
  const selectedEntry = entries.find((entry) => entry.id === selectedId) ?? null;
  return <Stack gap="xs" component="section" aria-label={t({ en: 'Execution files', zh: '执行产物' })}>
    {entries.map((entry) => {
      const Icon = libraryEntryIcon(entry);
      const previewable = getExecutionPreviewKind(entry) !== 'unsupported' || isExecutionMarkup(entry);
      return <Group key={entry.key} wrap="wrap" justify="space-between" gap="xs">
        <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
          <Icon size={16} aria-hidden />
          <Text size="sm" style={{ overflowWrap: 'anywhere' }}>{entry.name}</Text>
        </Group>
        <Group gap={6} wrap="nowrap">
          {previewable && <Button size="xs" variant="light"
            onClick={(event) => { trigger.current = event.currentTarget; setSelectedId(entry.id); }}
            aria-label={t({ en: `Preview ${entry.name}`, zh: `预览 ${entry.name}` })}>
            {t({ en: 'Preview', zh: '预览' })}
          </Button>}
          <Anchor size="sm" href={rawFileUrl(entry.id)} download={entry.name} rel="noreferrer"
            aria-label={t({ en: `Download ${entry.name}`, zh: `下载 ${entry.name}` })}>
            {t({ en: 'Download', zh: '下载' })}
          </Anchor>
        </Group>
      </Group>;
    })}
    {selectedEntry && <Suspense fallback={<Text size="sm" c="dimmed">
      {t({ en: 'Loading files…', zh: '正在加载文件…' })}
    </Text>}>
      <Preview opened entry={selectedEntry} t={t} generated onClose={() => {
        const button = trigger.current;
        setSelectedId(null);
        window.requestAnimationFrame(() => {
          if (button?.isConnected && (!document.activeElement || document.activeElement === document.body)) {
            button.focus({ preventScroll: true });
          }
        });
      }} />
    </Suspense>}
  </Stack>;
}
