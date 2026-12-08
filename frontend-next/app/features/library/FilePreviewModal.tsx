import {
  Alert,
  Badge,
  Button,
  Code,
  Group,
  Image,
  Loader,
  Modal,
  ScrollArea,
  Stack,
  Text,
} from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, Download } from 'lucide-react';
import { fetchFileContent } from './api';
import type { LibraryEntry, Translate } from './types';
import {
  entryTypeLabel,
  formatBytes,
  formatLibraryDate,
  getPreviewKind,
  inlineFileUrl,
  rawFileUrl,
} from './utils';

interface FilePreviewModalProps {
  opened: boolean;
  entry: LibraryEntry | null;
  t: Translate;
  onClose: () => void;
}

function readableError(error: unknown, t: Translate): string {
  return error instanceof Error && error.message
    ? error.message
    : t({ en: 'Could not preview this file.', zh: '无法预览此文件。' });
}

export function FilePreviewModal({ opened, entry, t, onClose }: FilePreviewModalProps) {
  const kind = entry ? getPreviewKind(entry) : 'unsupported';
  const contentQuery = useQuery({
    queryKey: ['library', 'file-content', entry?.id],
    queryFn: () => {
      if (!entry) return Promise.reject(new Error('No file selected'));
      return fetchFileContent(entry.id);
    },
    enabled: opened && Boolean(entry) && entry?.source === 'file' && kind === 'text',
  });

  let body = null;
  if (entry) {
    if (entry.source === 'artifact') {
      body = (
        <Stack gap="xs">
          <ScrollArea.Autosize style={{ maxHeight: '65vh' }}>
            <Code block style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              {entry.sourceText ||
                t({ en: 'This artifact has no source text.', zh: '此产物没有源文本。' })}
            </Code>
          </ScrollArea.Autosize>
          {entry.language ? (
            <Text size="xs" c="dimmed">
              {t({ en: 'Language', zh: '语言' })}: {entry.language}
            </Text>
          ) : null}
        </Stack>
      );
    } else if (kind === 'image') {
      body = (
        <Image
          src={inlineFileUrl(entry.id)}
          alt={entry.name}
          fit="contain"
          radius="sm"
          style={{ width: '100%', maxHeight: '65vh' }}
        />
      );
    } else if (kind === 'video') {
      body = (
        <video
          controls
          preload="metadata"
          src={inlineFileUrl(entry.id)}
          style={{ width: '100%', maxHeight: '65vh' }}
        >
          {t({ en: 'Your browser cannot play this video.', zh: '你的浏览器无法播放此视频。' })}
        </video>
      );
    } else if (kind === 'audio') {
      body = (
        <audio
          controls
          preload="metadata"
          src={inlineFileUrl(entry.id)}
          style={{ width: '100%' }}
        />
      );
    } else if (kind === 'pdf') {
      body = (
        <iframe
          title={entry.name}
          src={inlineFileUrl(entry.id)}
          style={{ width: '100%', height: '70vh', border: 0 }}
        />
      );
    } else if (kind === 'text') {
      if (contentQuery.isPending) {
        body = (
          <Group justify="center" py="xl">
            <Loader />
          </Group>
        );
      } else if (contentQuery.isError) {
        body = (
          <Alert color="red" icon={<AlertCircle size={18} />}>
            {readableError(contentQuery.error, t)}
          </Alert>
        );
      } else if (contentQuery.data) {
        body = (
          <Stack gap="xs">
            <ScrollArea.Autosize style={{ maxHeight: '65vh' }}>
              <Code block style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {contentQuery.data.text ||
                  t({ en: 'This file contains no readable text.', zh: '此文件没有可读文本。' })}
              </Code>
            </ScrollArea.Autosize>
            {contentQuery.data.truncated ? (
              <Text size="xs" c="dimmed">
                {t({
                  en: 'Only the first part of this file is shown. Download the original for everything.',
                  zh: '仅显示文件的前一部分。下载原文件以查看全部内容。',
                })}
              </Text>
            ) : null}
          </Stack>
        );
      }
    } else {
      body = (
        <Alert color="gray" icon={<AlertCircle size={18} />}>
          {t({
            en: 'This file type cannot be previewed here. Download the original to open it.',
            zh: '此文件类型无法在此预览。请下载原文件后打开。',
          })}
        </Alert>
      );
    }
  }

  return (
    <Modal
      opened={opened && Boolean(entry)}
      onClose={onClose}
      title={entry?.name ?? t({ en: 'Preview', zh: '预览' })}
      centered
      size="xl"
    >
      {entry ? (
        <Stack gap="md">
          <Group gap="xs">
            <Badge variant="light">
              {entry.source === 'file'
                ? t({ en: 'File', zh: '文件' })
                : t({ en: 'Artifact', zh: '产物' })}
            </Badge>
            <Badge variant="light" color="gray">
              {entryTypeLabel(entry, t)}
            </Badge>
            {entry.source === 'file' ? (
              <Text size="xs" c="dimmed">
                {formatBytes(entry.size)}
              </Text>
            ) : entry.version ? (
              <Text size="xs" c="dimmed">
                {t({ en: 'Version', zh: '版本' })} {entry.version}
              </Text>
            ) : null}
            <Text size="xs" c="dimmed">
              {formatLibraryDate(entry.updatedAt || entry.uploadedAt, t)}
            </Text>
          </Group>

          {body}

          <Group justify="space-between" gap="sm">
            <div>
              {entry.source === 'file' ? (
                <Button
                  component="a"
                  href={rawFileUrl(entry.id)}
                  download={entry.name}
                  variant="light"
                  leftSection={<Download size={16} />}
                >
                  {t({ en: 'Download original', zh: '下载原文件' })}
                </Button>
              ) : null}
            </div>
            <Button variant="default" onClick={onClose}>
              {t({ en: 'Close', zh: '关闭' })}
            </Button>
          </Group>
        </Stack>
      ) : null}
    </Modal>
  );
}
