import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Card,
  Container,
  FileButton,
  Group,
  Image,
  Menu,
  Modal,
  Paper,
  SegmentedControl,
  SimpleGrid,
  Skeleton,
  Stack,
  Table,
  Tabs,
  Text,
  TextInput,
  ThemeIcon,
  Title,
  UnstyledButton,
} from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Download,
  Eye,
  LayoutGrid,
  List,
  MoreHorizontal,
  Pencil,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { useLanguage } from '../../lib/language';
import { deleteEntry, fetchLibrary, renameEntry, uploadFile } from './api';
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

const LIBRARY_QUERY_KEY = ['library', 'entries'] as const;

type LibraryTab = 'all' | 'files' | 'artifacts' | 'images';
type ViewMode = 'list' | 'grid';

function readableError(error: unknown, t: Translate): string {
  return error instanceof Error && error.message
    ? error.message
    : t({ en: 'Something went wrong. Please try again.', zh: '出了点问题，请重试。' });
}

function isLibraryTab(value: string | null): value is LibraryTab {
  return value === 'all' || value === 'files' || value === 'artifacts' || value === 'images';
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
  };
}

function entryTimestamp(entry: LibraryEntry): number {
  const timestamp = Date.parse(entry.updatedAt || entry.uploadedAt || '');
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <Stack align="center" gap="sm" py="xl">
      <ThemeIcon size={52} radius="xl" variant="light">
        {icon}
      </ThemeIcon>
      <Text fw={600} ta="center">
        {title}
      </Text>
      <Text size="sm" c="dimmed" ta="center" maw={440}>
        {description}
      </Text>
      {action}
    </Stack>
  );
}

function UploadButton({
  label,
  loading,
  variant = 'filled',
  onFiles,
}: {
  label: string;
  loading: boolean;
  variant?: 'filled' | 'default' | 'light';
  onFiles: (payload: File | File[] | null) => void;
}) {
  return (
    <FileButton multiple onChange={onFiles}>
      {(props) => (
        <Button {...props} variant={variant} leftSection={<Upload size={16} />} loading={loading}>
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
  onDelete,
}: {
  entry: LibraryEntry;
  t: Translate;
  onPreview: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  return (
    <Menu position="bottom-end" withinPortal>
      <Menu.Target>
        <ActionIcon
          variant="subtle"
          color="gray"
          aria-label={`${entry.name}: ${t({ en: 'Item actions', zh: '条目操作' })}`}
        >
          <MoreHorizontal size={18} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item leftSection={<Eye size={16} />} onClick={onPreview}>
          {t({ en: 'Preview', zh: '预览' })}
        </Menu.Item>
        <Menu.Item leftSection={<Pencil size={16} />} onClick={onRename}>
          {t({ en: 'Rename', zh: '重命名' })}
        </Menu.Item>
        {entry.source === 'file' ? (
          <Menu.Item
            component="a"
            href={rawFileUrl(entry.id)}
            download={entry.name}
            leftSection={<Download size={16} />}
          >
            {t({ en: 'Download original', zh: '下载原文件' })}
          </Menu.Item>
        ) : null}
        <Menu.Divider />
        <Menu.Item leftSection={<Trash2 size={16} />} color="red" onClick={onDelete}>
          {t({ en: 'Delete', zh: '删除' })}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

function EntryIcon({ entry }: { entry: LibraryEntry }) {
  const Icon = libraryEntryIcon(entry);
  return (
    <ThemeIcon size={38} radius="md" variant="light" color="gray">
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

  const libraryQuery = useQuery({ queryKey: LIBRARY_QUERY_KEY, queryFn: fetchLibrary });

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
    const data = libraryQuery.data;
    if (!data) return [];
    return [
      ...data.files.map((file) => toFileEntry(file, t)),
      ...data.artifacts.map((artifact) => toArtifactEntry(artifact, t)),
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
  const showFilters = entries.length > 0 || tab !== 'all' || Boolean(query.trim());

  return (
    <Container size="lg" py="xl">
      <Stack gap="lg">
        <Group justify="space-between" align="flex-start" wrap="wrap" gap="md">
          <Stack gap={4}>
            <Title order={2}>{t({ en: 'Library', zh: '资料库' })}</Title>
            <Text c="dimmed" size="sm">
              {t({
                en: 'Files you uploaded and artifacts generated in chats, in one place.',
                zh: '集中管理你上传的文件和对话中生成的产物。',
              })}
            </Text>
          </Stack>
          <UploadButton
            label={uploadLabel}
            loading={uploadMutation.isPending}
            onFiles={handleFiles}
          />
        </Group>

        <Group align="flex-end" gap="sm" wrap="wrap">
          <TextInput
            style={{ flex: 1, minWidth: 240 }}
            placeholder={t({ en: 'Search library', zh: '搜索资料库' })}
            aria-label={t({ en: 'Search library', zh: '搜索资料库' })}
            leftSection={<Search size={16} />}
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
          <SegmentedControl
            value={view}
            onChange={(value) => setView(value === 'grid' ? 'grid' : 'list')}
            data={[
              {
                value: 'list',
                label: (
                  <Group gap={6} wrap="nowrap">
                    <List size={15} />
                    <span>{t({ en: 'List', zh: '列表' })}</span>
                  </Group>
                ),
              },
              {
                value: 'grid',
                label: (
                  <Group gap={6} wrap="nowrap">
                    <LayoutGrid size={15} />
                    <span>{t({ en: 'Grid', zh: '网格' })}</span>
                  </Group>
                ),
              },
            ]}
          />
        </Group>

        {showFilters ? (
          <Tabs value={tab} onChange={(value) => setTab(isLibraryTab(value) ? value : 'all')}>
            <Tabs.List>
              <Tabs.Tab
                value="all"
                rightSection={
                  <Badge size="xs" variant="light" color="gray">
                    {counts.all}
                  </Badge>
                }
              >
                {t({ en: 'All', zh: '全部' })}
              </Tabs.Tab>
              <Tabs.Tab
                value="files"
                rightSection={
                  <Badge size="xs" variant="light" color="gray">
                    {counts.files}
                  </Badge>
                }
              >
                {t({ en: 'Files', zh: '文件' })}
              </Tabs.Tab>
              <Tabs.Tab
                value="artifacts"
                rightSection={
                  <Badge size="xs" variant="light" color="gray">
                    {counts.artifacts}
                  </Badge>
                }
              >
                {t({ en: 'Artifacts', zh: '产物' })}
              </Tabs.Tab>
              <Tabs.Tab
                value="images"
                rightSection={
                  <Badge size="xs" variant="light" color="gray">
                    {counts.images}
                  </Badge>
                }
              >
                {t({ en: 'Images', zh: '图片' })}
              </Tabs.Tab>
            </Tabs.List>
          </Tabs>
        ) : null}

        {uploadMutation.isError ? (
          <Alert
            color="red"
            icon={<AlertCircle size={18} />}
            title={t({ en: 'Upload failed', zh: '上传失败' })}
          >
            {readableError(uploadMutation.error, t)}
          </Alert>
        ) : null}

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
        ) : libraryQuery.isError ? (
          <Alert
            color="red"
            icon={<AlertCircle size={18} />}
            title={t({ en: 'Could not load the library', zh: '无法加载资料库' })}
          >
            <Stack gap="xs" align="flex-start">
              <Text size="sm">{readableError(libraryQuery.error, t)}</Text>
              <Button size="xs" variant="light" onClick={() => void libraryQuery.refetch()}>
                {t({ en: 'Retry', zh: '重试' })}
              </Button>
            </Stack>
          </Alert>
        ) : entries.length === 0 ? (
          <EmptyState
            icon={<Upload size={24} />}
            title={t({ en: 'Your library is empty', zh: '资料库还是空的' })}
            description={t({
              en: 'Upload a document, image, or dataset. Files and generated artifacts will appear here.',
              zh: '上传文档、图片或数据集。文件和生成的产物都会显示在这里。',
            })}
            action={
              <UploadButton
                label={uploadLabel}
                loading={uploadMutation.isPending}
                onFiles={handleFiles}
              />
            }
          />
        ) : visibleEntries.length === 0 ? (
          <EmptyState
            icon={<Search size={24} />}
            title={t({ en: 'No matching items', zh: '没有匹配的内容' })}
            description={t({
              en: 'Try a different search or switch back to all items.',
              zh: '请尝试其他关键词，或切换回全部内容。',
            })}
            action={
              <Button
                variant="default"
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
          <Paper withBorder radius="md">
            <Table.ScrollContainer minWidth={720}>
              <Table verticalSpacing="sm" highlightOnHover>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>{t({ en: 'Name', zh: '名称' })}</Table.Th>
                    <Table.Th>{t({ en: 'Date', zh: '日期' })}</Table.Th>
                    <Table.Th>{t({ en: 'Size', zh: '大小' })}</Table.Th>
                    <Table.Th style={{ width: 56 }} />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {visibleEntries.map((entry) => (
                    <Table.Tr key={entry.key}>
                      <Table.Td>
                        <Group gap="sm" wrap="nowrap">
                          <EntryIcon entry={entry} />
                          <UnstyledButton
                            onClick={() => setPreviewTarget(entry)}
                            style={{ textAlign: 'left', minWidth: 0 }}
                          >
                            <Text fw={500} lineClamp={1}>
                              {entry.name}
                            </Text>
                            <Text size="xs" c="dimmed" lineClamp={1}>
                              {entryTypeLabel(entry, t)}
                            </Text>
                          </UnstyledButton>
                        </Group>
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
            </Table.ScrollContainer>
          </Paper>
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
              <Alert color="red" icon={<AlertCircle size={18} />}>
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
              <Button variant="default" type="button" onClick={closeRename}>
                {t({ en: 'Cancel', zh: '取消' })}
              </Button>
              <Button
                type="submit"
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
            <Alert color="red" icon={<AlertCircle size={18} />}>
              {readableError(deleteMutation.error, t)}
            </Alert>
          ) : null}
          <Group justify="flex-end" gap="sm">
            <Button
              variant="default"
              onClick={() => {
                deleteMutation.reset();
                setDeleteTarget(null);
              }}
            >
              {t({ en: 'Cancel', zh: '取消' })}
            </Button>
            <Button
              color="red"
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
    </Container>
  );
}
