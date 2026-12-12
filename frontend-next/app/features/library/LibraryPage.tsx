import { DirectoryEmpty, DirectoryHeader, DirectorySearch, DirectorySegments } from '../workspace/DirectoryFrame';
import directory from '../workspace/directory.module.css';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import styles from './library.module.css';
import { useMemo, useState, type FormEvent } from 'react';
import {
  Alert,
  Card,
  FileButton,
  Group,
  Image,
  Menu,
  Modal,
  SimpleGrid,
  Skeleton,
  Stack,
  Table,
  Text,
  TextInput,
  ThemeIcon,
  UnstyledButton,
} from '@mantine/core';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useLanguage } from '../../lib/language';
import { IconButton } from '../../ui/IconButton';
import {
  AlertIcon, DownloadIcon, EllipsisIcon, LibraryIcon, PencilIcon, PreviewIcon, SearchIcon, ShareIcon, TrashIcon, UploadIcon,
} from '../../ui/icons';
import { FIRST_LIBRARY_PAGE, LIBRARY_QUERY_KEY, deleteEntry, fetchLibraryPage, renameEntry, uploadFile } from './api';
import { ArtifactShare } from './ArtifactShare';
import { FilePreviewModal } from './FilePreviewModal';
import type { ArtifactItem, FileItem, LibraryEntry, Translate } from './types';
import {
  entryTypeLabel,
  formatBytes,
  formatLibraryDate,
  inlineFileUrl,
  isImageEntry,
  libraryEntryIcon,
  rawFileUrl,
} from './utils';

type LibraryTab = 'all' | 'files' | 'artifacts' | 'images';
type ViewMode = 'list' | 'grid';

function readableError(error: unknown, t: Translate): string {
  return error instanceof Error && error.message
    ? error.message
    : t({ en: 'Something went wrong. Please try again.', zh: '出了点问题，请重试。' });
}


function toFileEntry(file: FileItem, t: Translate): LibraryEntry {
  return {
    key: `file:${file.id}`,
    source: 'file',
    id: file.id,
    name: file.name || t({ en: 'Untitled file', zh: '未命名文件' }),
    kind: file.kind || 'file',
    size: file.size,
    mimeType: file.mimeType,
    uploadedAt: file.uploadedAt,
  };
}

function toArtifactEntry(artifact: ArtifactItem, t: Translate): LibraryEntry {
  return {
    key: `artifact:${artifact.id}`,
    source: 'artifact',
    id: artifact.id,
    name: artifact.title || t({ en: 'Untitled artifact', zh: '未命名产物' }),
    kind: artifact.type || 'artifact',
    updatedAt: artifact.updatedAt,
    language: artifact.language,
    sourceText: artifact.source,
    version: artifact.version,
    visibility: artifact.visibility,
    shareToken: artifact.shareToken,
  };
}

function entryTimestamp(entry: LibraryEntry): number {
  const timestamp = Date.parse(entry.updatedAt || entry.uploadedAt || '');
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function UploadButton({
  label,
  loading,
  onFiles,
}: {
  label: string;
  loading: boolean;
  onFiles: (payload: File | File[] | null) => void;
}) {
  return (
    <FileButton multiple onChange={onFiles}>
      {(props) => (
        <Button {...props} color="primary" pill size="lg" loading={loading}>
          <UploadIcon size={16} />
          {label}
        </Button>
      )}
    </FileButton>
  );
}

function EntryMenu({
  entry,
  t,
  onPreview,
  onRename,
  onShare,
  onDelete,
}: {
  entry: LibraryEntry;
  t: Translate;
  onPreview: () => void;
  onRename: () => void;
  onShare?: () => void;
  onDelete: () => void;
}) {
  return (
    <Menu position="bottom-end" withinPortal>
      <Menu.Target>
        <IconButton compact
          aria-label={`${entry.name}: ${t({ en: 'Item actions', zh: '条目操作' })}`}
        >
          <EllipsisIcon size={18} />
        </IconButton>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item leftSection={<PreviewIcon size={16} />} onClick={onPreview}>
          {t({ en: 'Preview', zh: '预览' })}
        </Menu.Item>
        <Menu.Item leftSection={<PencilIcon size={16} />} onClick={onRename}>
          {t({ en: 'Rename', zh: '重命名' })}
        </Menu.Item>
        {onShare ? (
          <Menu.Item leftSection={<ShareIcon size={16} />} onClick={onShare}>
            {t({ en: 'Share', zh: '分享' })}
          </Menu.Item>
        ) : null}
        {entry.source === 'file' ? (
          <Menu.Item
            component="a"
            href={rawFileUrl(entry.id)}
            download={entry.name}
            leftSection={<DownloadIcon size={16} />}
          >
            {t({ en: 'Download original', zh: '下载原文件' })}
          </Menu.Item>
        ) : null}
        <Menu.Divider />
        <Menu.Item leftSection={<TrashIcon size={16} />} color="red" onClick={onDelete}>
          {t({ en: 'Delete', zh: '删除' })}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

function EntryIcon({ entry }: { entry: LibraryEntry }) {
  const Icon = libraryEntryIcon(entry);
  return (
    <ThemeIcon className={directory.resultIcon} size={36} radius="md" variant="light" color="gray">
      <Icon size={18} />
    </ThemeIcon>
  );
}

export default function LibraryPage() {
  const t = useLanguage();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<LibraryTab>('all');
  const [view, setView] = useState<ViewMode>('list');
  const [query, setQuery] = useState('');
  const [previewTarget, setPreviewTarget] = useState<LibraryEntry | null>(null);
  const [renameTarget, setRenameTarget] = useState<LibraryEntry | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<LibraryEntry | null>(null);
  const [shareTarget, setShareTarget] = useState<LibraryEntry | null>(null);

  const libraryQuery = useInfiniteQuery({
    queryKey: LIBRARY_QUERY_KEY,
    initialPageParam: FIRST_LIBRARY_PAGE,
    queryFn: ({ pageParam, signal }) => fetchLibraryPage(pageParam, signal),
    getNextPageParam: (lastPage) => (lastPage.filesCursor || lastPage.artifactsCursor)
      ? { filesCursor: lastPage.filesCursor, artifactsCursor: lastPage.artifactsCursor }
      : undefined,
  });

  const uploadMutation = useMutation({
    mutationFn: (files: File[]) => Promise.all(files.map((file) => uploadFile(file))),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEY });
    },
  });

  const renameMutation = useMutation({
    mutationFn: ({ entry, name }: { entry: LibraryEntry; name: string }) =>
      renameEntry(entry.source, entry.id, name),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEY });
      setRenameTarget(null);
      setRenameValue('');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (entry: LibraryEntry) => deleteEntry(entry.source, entry.id),
    onSuccess: (_result, entry) => {
      void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEY });
      setDeleteTarget(null);
      if (previewTarget?.key === entry.key) setPreviewTarget(null);
    },
  });

  const entries = useMemo(() => {
    const pages = libraryQuery.data?.pages;
    if (!pages) return [];
    return [
      ...pages.flatMap((page) => page.files.map((file) => toFileEntry(file, t))),
      ...pages.flatMap((page) => page.artifacts.map((artifact) => toArtifactEntry(artifact, t))),
    ].sort((left, right) => entryTimestamp(right) - entryTimestamp(left));
  }, [libraryQuery.data, t]);

  const counts = useMemo(
    () => ({
      all: entries.length,
      files: entries.filter((entry) => entry.source === 'file').length,
      artifacts: entries.filter((entry) => entry.source === 'artifact').length,
      images: entries.filter((entry) => isImageEntry(entry)).length,
    }),
    [entries],
  );

  const visibleEntries = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return entries.filter((entry) => {
      if (tab === 'files' && entry.source !== 'file') return false;
      if (tab === 'artifacts' && entry.source !== 'artifact') return false;
      if (tab === 'images' && !isImageEntry(entry)) return false;
      if (!needle) return true;
      return [entry.name, entry.kind, entry.language]
        .filter((value): value is string => Boolean(value))
        .join(' ')
        .toLowerCase()
        .includes(needle);
    });
  }, [entries, query, tab]);

  function handleFiles(payload: File | File[] | null) {
    const files = payload ? (Array.isArray(payload) ? payload : [payload]) : [];
    if (files.length) uploadMutation.mutate(files);
  }

  function openRename(entry: LibraryEntry) {
    renameMutation.reset();
    setRenameValue(entry.name);
    setRenameTarget(entry);
  }

  function closeRename() {
    renameMutation.reset();
    setRenameTarget(null);
    setRenameValue('');
  }

  function submitRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!renameTarget) return;
    const name = renameValue.trim();
    if (!name) return;
    renameMutation.mutate({ entry: renameTarget, name });
  }

  const uploadLabel = t({ en: 'Upload files', zh: '上传文件' });

  return (
    <div className={directory.page} data-phone-directory>
      <Stack gap="lg">
        <DirectoryHeader
          title={t({ en: 'Library', zh: '资料库' })}
          action={<UploadButton label={uploadLabel} loading={uploadMutation.isPending} onFiles={handleFiles} />}
        />
        <div className={directory.phoneSheet}>

        {/* Filters are page chrome, not data: hiding them until entries
            exist inserted the whole toolbar above the list the moment the
            first page arrived, pushing content down at the worst instant. */}
        <div className={directory.toolbar}>
            <DirectorySearch label={t({ en: 'Search library', zh: '搜索资料库' })} value={query} onChange={setQuery} />
            <DirectorySegments value={view} onChange={setView}
              aria-label={t({ en: 'Library layout', zh: '资料库布局' })}>
              <DirectorySegments.Option value="list">{t({ en: 'List', zh: '列表' })}</DirectorySegments.Option>
              <DirectorySegments.Option value="grid">{t({ en: 'Grid', zh: '网格' })}</DirectorySegments.Option>
            </DirectorySegments>
          </div>
          <DirectorySegments
            value={tab} onChange={(value) => setTab(value)}
            aria-label={t({ en: 'Library filter', zh: '资料库筛选' })}>
            <DirectorySegments.Option value="all">
              {t({ en: 'All', zh: '全部' })}
              {!libraryQuery.hasNextPage && <span className={directory.filterCount}> {counts.all}</span>}
            </DirectorySegments.Option>
            <DirectorySegments.Option value="files">
              {t({ en: 'Files', zh: '文件' })}
              {!libraryQuery.hasNextPage && <span className={directory.filterCount}> {counts.files}</span>}
            </DirectorySegments.Option>
            <DirectorySegments.Option value="artifacts">
              {t({ en: 'Artifacts', zh: '产物' })}
              {!libraryQuery.hasNextPage && <span className={directory.filterCount}> {counts.artifacts}</span>}
            </DirectorySegments.Option>
            <DirectorySegments.Option value="images">
              {t({ en: 'Images', zh: '图片' })}
              {!libraryQuery.hasNextPage && <span className={directory.filterCount}> {counts.images}</span>}
            </DirectorySegments.Option>
          </DirectorySegments>

        {uploadMutation.isError ? (
          <Alert
            color="red"
            icon={<AlertIcon size={18} />}
            title={t({ en: 'Upload failed', zh: '上传失败' })}
          >
            {readableError(uploadMutation.error, t)}
          </Alert>
        ) : null}

        {libraryQuery.isRefetchError && (
          <Alert color="red" icon={<AlertIcon size={18} />} role="alert"
            title={t({ en: 'Could not refresh the library', zh: '无法刷新资料库' })}>
            <Button size="sm" color="secondary" variant="soft" pill loading={libraryQuery.isFetching}
              onClick={() => void libraryQuery.refetch()}>
              {t({ en: 'Retry refresh', zh: '重试刷新' })}
            </Button>
          </Alert>
        )}

        {libraryQuery.isPending ? (
          view === 'list' ? (
            <Stack gap="sm">
              <Skeleton height={64} radius="md" />
              <Skeleton height={64} radius="md" />
              <Skeleton height={64} radius="md" />
              <Skeleton height={64} radius="md" />
            </Stack>
          ) : (
            <SimpleGrid cols={{ base: 1, xs: 2, sm: 3, md: 4 }} spacing="sm">
              <Skeleton height={170} radius="md" />
              <Skeleton height={170} radius="md" />
              <Skeleton height={170} radius="md" />
              <Skeleton height={170} radius="md" />
            </SimpleGrid>
          )
        ) : libraryQuery.isLoadingError ? (
          <Alert
            color="red"
            icon={<AlertIcon size={18} />}
            title={t({ en: 'Could not load the library', zh: '无法加载资料库' })}
          >
            <Stack gap="xs" align="flex-start">
              <Text size="sm">{readableError(libraryQuery.error, t)}</Text>
              <Button size="sm" color="secondary" variant="soft" pill onClick={() => void libraryQuery.refetch()}>
                {t({ en: 'Retry', zh: '重试' })}
              </Button>
            </Stack>
          </Alert>
        ) : entries.length === 0 ? (
          <DirectoryEmpty
            icon={<LibraryIcon size={24} />}
            title={t({ en: 'Your library is empty', zh: '资料库还是空的' })}
            description={t({
              en: 'Upload a document, image, or dataset. Files and generated artifacts will appear here.',
              zh: '上传文档、图片或数据集。文件和生成的产物都会显示在这里。',
            })}
          />
        ) : visibleEntries.length === 0 ? (
          <DirectoryEmpty
            icon={<SearchIcon size={24} />}
            title={t({ en: 'No matching items', zh: '没有匹配的内容' })}
            description={libraryQuery.hasNextPage ? t({
              en: 'Search only covers loaded items. Load more to continue, or change your filters.',
              zh: '搜索仅包含已加载的内容。请加载更多或更改筛选条件。',
            }) : t({
              en: 'Try a different search or switch back to all items.',
              zh: '请尝试其他关键词，或切换回全部内容。',
            })}
            action={
              <Button
                color="secondary" variant="outline" pill
                onClick={() => {
                  setQuery('');
                  setTab('all');
                }}
              >
                {t({ en: 'Clear filters', zh: '清除筛选' })}
              </Button>
            }
          />
        ) : view === 'list' ? (
          <Table className={directory.itemTable} verticalSpacing="sm" highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>{t({ en: 'Name', zh: '名称' })}</Table.Th>
                <Table.Th>{t({ en: 'Date', zh: '日期' })}</Table.Th>
                <Table.Th>{t({ en: 'Size', zh: '大小' })}</Table.Th>
                <Table.Th aria-label={t({ en: 'Actions', zh: '操作' })} />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {visibleEntries.map((entry) => (
                <Table.Tr key={entry.key}>
                  <Table.Td>
                    <UnstyledButton className={styles.previewRow} onClick={() => setPreviewTarget(entry)}>
                      <EntryIcon entry={entry} />
                      <span className={styles.itemLabel}>
                        <Text component="span" fw={500} lineClamp={1}>
                          {entry.name}
                        </Text>
                        <Text component="span" size="xs" c="dimmed" lineClamp={1}>
                          {entryTypeLabel(entry, t)}
                          <span className={directory.mobileMeta}>
                            {' · '}{formatLibraryDate(entry.updatedAt || entry.uploadedAt, t)}
                            {entry.source === 'file' ? ` · ${formatBytes(entry.size)}` : entry.version ? ` · v${entry.version}` : ''}
                          </span>
                        </Text>
                      </span>
                    </UnstyledButton>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm" c="dimmed">
                      {formatLibraryDate(entry.updatedAt || entry.uploadedAt, t)}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm" c="dimmed">
                      {entry.source === 'file'
                        ? formatBytes(entry.size)
                        : entry.version
                          ? `v${entry.version}`
                          : '—'}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <EntryMenu
                      entry={entry}
                      t={t}
                      onPreview={() => setPreviewTarget(entry)}
                      onRename={() => openRename(entry)}
                      onShare={entry.source === 'artifact' ? () => setShareTarget(entry) : undefined}
                      onDelete={() => {
                        deleteMutation.reset();
                        setDeleteTarget(entry);
                      }}
                    />
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        ) : (
          <SimpleGrid cols={{ base: 1, xs: 2, sm: 3, md: 4 }} spacing="sm">
            {visibleEntries.map((entry) => {
              const Icon = libraryEntryIcon(entry);
              return (
                <Card key={entry.key} withBorder radius="md" padding="sm">
                  <Stack gap="sm">
                    <Group justify="space-between" align="flex-start" wrap="nowrap">
                      {isImageEntry(entry) ? (
                        <Image
                          src={inlineFileUrl(entry.id)}
                          alt={entry.name}
                          h={110}
                          fit="cover"
                          radius="sm"
                          style={{ flex: 1 }}
                        />
                      ) : (
                        <Group justify="center" style={{ flex: 1 }} py="md">
                          <ThemeIcon size={48} radius="lg" variant="light" color="gray">
                            <Icon size={24} />
                          </ThemeIcon>
                        </Group>
                      )}
                      <EntryMenu
                        entry={entry}
                        t={t}
                        onPreview={() => setPreviewTarget(entry)}
                        onRename={() => openRename(entry)}
                        onShare={entry.source === 'artifact' ? () => setShareTarget(entry) : undefined}
                        onDelete={() => {
                          deleteMutation.reset();
                          setDeleteTarget(entry);
                        }}
                      />
                    </Group>
                    <UnstyledButton
                      onClick={() => setPreviewTarget(entry)}
                      style={{ textAlign: 'left', minWidth: 0 }}
                    >
                      <Text fw={500} lineClamp={2}>
                        {entry.name}
                      </Text>
                      <Text size="xs" c="dimmed" lineClamp={1}>
                        {entryTypeLabel(entry, t)} ·{' '}
                        {entry.source === 'file'
                          ? formatBytes(entry.size)
                          : `v${entry.version ?? 1}`}
                      </Text>
                    </UnstyledButton>
                  </Stack>
                </Card>
              );
            })}
          </SimpleGrid>
        )}
        {libraryQuery.isFetchNextPageError && (
          <Alert color="red" icon={<AlertIcon size={18} />} role="alert">
            {t({ en: 'Could not load more items.', zh: '无法加载更多内容。' })}
          </Alert>
        )}
        {libraryQuery.hasNextPage && (
          <Group justify="center" mt="md">
            <Button color="secondary" variant="soft" pill loading={libraryQuery.isFetchingNextPage}
              disabled={libraryQuery.isFetching && !libraryQuery.isFetchingNextPage}
              onClick={() => void libraryQuery.fetchNextPage()}>
              {libraryQuery.isFetchNextPageError ? t({ en: 'Retry loading more', zh: '重试加载更多' }) : t({ en: 'Load more', zh: '加载更多' })}
            </Button>
          </Group>
        )}
        </div>
      </Stack>

      <FilePreviewModal
        opened={Boolean(previewTarget)}
        entry={previewTarget}
        t={t}
        onClose={() => setPreviewTarget(null)}
      />

      <Modal
        opened={Boolean(renameTarget)}
        onClose={closeRename}
        title={t({ en: 'Rename', zh: '重命名' })}
        centered
      >
        <form onSubmit={submitRename}>
          <Stack gap="md">
            {renameMutation.isError ? (
              <Alert color="red" icon={<AlertIcon size={18} />}>
                {readableError(renameMutation.error, t)}
              </Alert>
            ) : null}
            <TextInput
              label={t({ en: 'Name', zh: '名称' })}
              value={renameValue}
              maxLength={255}
              required
              data-autofocus
              onChange={(event) => setRenameValue(event.currentTarget.value)}
            />
            <Group justify="flex-end" gap="sm">
              <Button color="secondary" variant="outline" pill type="button" onClick={closeRename}>
                {t({ en: 'Cancel', zh: '取消' })}
              </Button>
              <Button
                type="submit"
                color="primary"
                pill
                loading={renameMutation.isPending}
                disabled={!renameValue.trim()}
              >
                {t({ en: 'Save name', zh: '保存名称' })}
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>

      <Modal
        opened={Boolean(deleteTarget)}
        onClose={() => {
          deleteMutation.reset();
          setDeleteTarget(null);
        }}
        title={t({ en: 'Delete this item?', zh: '删除此项目？' })}
        centered
      >
        <Stack gap="md">
          <Text size="sm">
            {deleteTarget
              ? t({
                  en: `“${deleteTarget.name}” will be permanently deleted. This cannot be undone.`,
                  zh: `“${deleteTarget.name}”将被永久删除。此操作无法撤销。`,
                })
              : null}
          </Text>
          {deleteMutation.isError ? (
            <Alert color="red" icon={<AlertIcon size={18} />}>
              {readableError(deleteMutation.error, t)}
            </Alert>
          ) : null}
          <Group justify="flex-end" gap="sm">
            <Button
              color="secondary" variant="outline" pill
              onClick={() => {
                deleteMutation.reset();
                setDeleteTarget(null);
              }}
            >
              {t({ en: 'Cancel', zh: '取消' })}
            </Button>
            <Button
              color="danger"
              pill
              loading={deleteMutation.isPending}
              onClick={() => {
                if (deleteTarget) deleteMutation.mutate(deleteTarget);
              }}
            >
              {t({ en: 'Delete', zh: '删除' })}
            </Button>
          </Group>
        </Stack>
      </Modal>

      {shareTarget ? (
        <ArtifactShare entry={shareTarget} onClose={() => setShareTarget(null)} />
      ) : null}
    </div>
  );
}
