import { Alert, Group, Stack, Text, TextInput } from '@mantine/core';
import { Modal } from '../../ui/Modal';
import { useDebouncedValue } from '@mantine/hooks';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import { SearchIcon } from '../../ui/icons';
import { Spinner } from '../../ui/Spinner';
import type { FilesResponse, LibraryEntry } from '../library/types';
import { entryTypeLabel, formatBytes, libraryEntryIcon } from '../library/utils';
import type { StoredAttachment } from './messages';
import styles from './attachmentLibraryPicker.module.css';

type PickerProps = Readonly<{
  userId?: string;
  opened: boolean;
  onClose: () => void;
  onAdd: (file: StoredAttachment) => Promise<boolean>;
}>;

export function AttachmentLibraryPicker({ opened, onClose, userId, onAdd }: PickerProps) {
  const t = useLanguage();
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const [addFailed, setAddFailed] = useState(false);
  const term = search.trim().normalize('NFC');
  const [query] = useDebouncedValue(term, 180);
  const currentQuery = term ? query : '';
  const results = useInfiniteQuery({
    queryKey: ['attachment-picker', userId, currentQuery],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => {
      const params = new URLSearchParams({ limit: '24' });
      if (currentQuery) params.set('q', currentQuery);
      if (pageParam) params.set('cursor', pageParam);
      return api<FilesResponse>('/api/v2/files?' + params, { signal });
    },
    getNextPageParam: (page) => page.nextCursor || undefined,
    enabled: opened && term === currentQuery,
  });
  const loading = results.isPending || term !== currentQuery;
  const files = loading ? [] : (results.data?.pages.flatMap((page) => page.files) ?? []);
  const searchError = term === currentQuery && results.isError;
  const close = () => {
    setSearch('');
    setAddFailed(false);
    onClose();
  };
  return (
    <Modal
      opened={opened}
      onClose={close}
      title={t({ en: 'Add from library', zh: '从资料空间添加' })}
    >
      <Stack gap="sm">
        <TextInput
          value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
          autoComplete="off"
          maxLength={255}
          data-autofocus
          leftSection={<SearchIcon size={16} />}
          aria-label={t({ en: 'Search files', zh: '搜索文件' })}
          placeholder={t({ en: 'Search files', zh: '搜索文件' })}
        />
        {addFailed && (
          <Alert color="red" role="alert">
            {t({ en: 'Could not add this file. Try again.', zh: '未能添加此文件，请重试。' })}
          </Alert>
        )}
        <div className={styles.results} aria-busy={loading || results.isFetchingNextPage}>
          {loading && (
            <Group justify="center" p="sm">
              <Spinner label={t({ en: 'Loading files', zh: '正在加载文件' })} />
            </Group>
          )}
          {searchError && (
            <Alert color="red" role="alert">
              {t({ en: 'Could not load files.', zh: '无法加载文件。' })}{' '}
              <Button
                size="xs"
                variant="ghost"
                color="secondary"
                onClick={() =>
                  void (results.isFetchNextPageError ? results.fetchNextPage() : results.refetch())
                }
              >
                {t({ en: 'Retry', zh: '重试' })}
              </Button>
            </Alert>
          )}
          {!loading && !searchError && !files.length && (
            <Text c="dimmed" size="sm" p="sm">
              {term
                ? t({ en: 'No matching files', zh: '没有匹配的文件' })
                : t({ en: 'No saved files', zh: '还没有已保存的文件' })}
            </Text>
          )}
          {files.map((file) => {
            const entry: LibraryEntry = { ...file, source: 'file', key: file.id };
            const Icon = libraryEntryIcon(entry);
            return (
              <button
                type="button"
                key={file.id}
                className={styles.file}
                disabled={adding}
                onClick={async () => {
                  setAdding(true);
                  setAddFailed(false);
                  try {
                    const added = await onAdd({
                      id: file.id,
                      fileId: file.id,
                      name: file.name,
                      mime: file.mimeType,
                      size: file.size,
                      kind: file.kind,
                    });
                    if (added) close();
                    else setAddFailed(true);
                  } catch {
                    setAddFailed(true);
                  } finally {
                    setAdding(false);
                  }
                }}
              >
                <Icon size={20} />
                <span className={styles.metadata}>
                  <span className={styles.name} title={file.name}>
                    {file.name}
                  </span>
                  <span className={styles.details}>
                    {entryTypeLabel(entry, t)} · {formatBytes(file.size)}
                  </span>
                </span>
              </button>
            );
          })}
          {!loading && !searchError && results.hasNextPage && (
            <Group justify="center" p="xs">
              <Button
                size="sm"
                color="secondary"
                variant="ghost"
                disabled={results.isFetchingNextPage}
                onClick={() => void results.fetchNextPage()}
              >
                {results.isFetchingNextPage
                  ? t({ en: 'Loading…', zh: '加载中…' })
                  : t({ en: 'Load more', zh: '加载更多' })}
              </Button>
            </Group>
          )}
        </div>
      </Stack>
    </Modal>
  );
}
