import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';
import { FilePicker } from '../../ui/BrowserActions';
import { Typography } from '@heroui/react/typography';
import { DirectoryEmpty } from '../workspace/DirectoryFrame';
import directory from '../workspace/directory.module.css';

import { Button } from '../../ui/Button';
import { Input, Textarea, TextInput } from '../../ui/Fields';
import { Alert } from '../../ui/Alert';
import { Checkbox } from '../../ui/ChoiceControls';

import styles from './library.module.css';
import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';

import { Menu } from '../../ui/Menu';
import { Modal } from '../../ui/Modal';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useDebouncedValue, useMediaQuery } from '@mantine/hooks';
import { useNavigate } from 'react-router';
import { useLanguage } from '../../lib/language';
import { useAccount } from '../auth/session';
import { Skeleton, SkeletonGroup } from '../../ui/Skeleton';
import { warmRoute } from '../../lib/routeWarmup';
import { useCreateIntent } from '../../lib/useCreateIntent';
import { IconButton } from '../../ui/IconButton';
import {
  AlertIcon,
  CheckIcon,
  ChevronDownIcon,
  DownloadIcon,
  EllipsisIcon,
  FilePresentationIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  ListIcon,
  ListFilterIcon,
  MoreAppsIcon,
  PencilIcon,
  PlusIcon,
  PreviewIcon,
  SearchIcon,
  ShareIcon,
  TrashIcon,
  UploadIcon,
  VideoIcon,
  XmarkIcon,
} from '../../ui/icons';
import { toast } from '../../ui/toast';
import {
  LIBRARY_QUERY_KEY,
  deleteEntry,
  libraryQueryOptions,
  renameEntry,
  uploadFile,
} from './api';
import { ArtifactShare } from './ArtifactShare';
import { downloadLibraryItem, libraryEditorPath } from './libraryEntryActions';
import { createStudioDocument } from './studio/studioApi';
import { studioTemplates } from './studio/starterTemplates';
import { isStudioType, studioPath, STUDIO_TYPES } from './studio/studioTypes';
import { createOfficeDocument } from './studio/officeCreate';
import { toFileEntry, toArtifactEntry } from './entries';
import type { LibraryEntry, LibrarySource, Translate } from './types';
import {
  entryTypeLabel,
  fileExtension,
  formatBytes,
  formatLibraryDate,
  inlineFileUrl,
  isImageEntry,
  libraryDateCutoff,
  libraryEntryIcon,
  libraryTypeBucket,
  type LibraryDateFilter,
  type LibraryTypeFilter,
} from './utils';

// Opening the directory does not need the document viewers or their parsers.
const FilePreviewModal = lazy(() =>
  import('./FilePreviewModal').then(({ FilePreviewModal }) => ({ default: FilePreviewModal })),
);

type ViewMode = 'list' | 'grid';
type Category = LibraryTypeFilter | 'presentation';
const SCOPES = [
  { value: 'all', en: 'Library', zh: '资料空间' },
  { value: 'file', en: 'Files', zh: '文件' },
  { value: 'artifact', en: 'Artifacts', zh: '产物' },
] as const;

const TYPE_FILTERS = [
  { value: 'all', en: 'All', zh: '全部' },
  { value: 'document', en: 'Documents', zh: '文档' },
  { value: 'presentation', en: 'Slides', zh: '幻灯片' },
  { value: 'spreadsheet', en: 'Sheets', zh: '电子表格' },
  { value: 'image', en: 'Images', zh: '图像' },
  { value: 'code', en: 'Code & text', zh: '代码与文本' },
  { value: 'audio', en: 'Audio', zh: '音频' },
  { value: 'video', en: 'Video', zh: '视频' },
  { value: 'experiment', en: 'Experiments', zh: '实验' },
  { value: 'other', en: 'Other', zh: '其他' },
] as const;

const TABS = TYPE_FILTERS.slice(0, 5);

function categoryOf(entry: LibraryEntry): Category {
  if (entry.kind === STUDIO_TYPES.slides) return 'presentation';
  if (entry.kind === STUDIO_TYPES.checklist || entry.kind === STUDIO_TYPES.writing)
    return 'document';
  if (/^(pptx?|odp)$/.test(fileExtension(entry.name)) || entry.kind === 'pptx')
    return 'presentation';
  return libraryTypeBucket(entry);
}

function recency(entry: LibraryEntry, t: Translate, now: number) {
  const timestamp = entryTimestamp(entry);
  if (!timestamp) return '';
  const minutes = Math.max(0, Math.floor((now - timestamp) / 60000));
  if (minutes < 1) return t({ en: 'Just now', zh: '刚刚' });
  if (minutes >= 10080) return formatLibraryDate(entry.updatedAt || entry.uploadedAt, t);
  const duration = new Intl.RelativeTimeFormat(t({ en: 'en', zh: 'zh' }), { numeric: 'auto' });
  if (minutes < 60) return duration.format(-minutes, 'minute');
  if (minutes < 1440) return duration.format(-Math.floor(minutes / 60), 'hour');
  return duration.format(-Math.floor(minutes / 1440), 'day');
}

function libraryTemplates(t: Translate) {
  return [
    {
      title: t({ en: 'Reading log', zh: '阅读记录' }),
      ext: 'csv',
      body: t({ en: 'Title,Author,Progress,Notes\n', zh: '书名,作者,阅读进度,笔记\n' }),
    },
    {
      title: t({ en: 'Study plan', zh: '学习计划' }),
      ext: 'csv',
      body: t({ en: 'Date,Course,Topic,Goal,Status\n', zh: '日期,课程,知识点,目标,完成情况\n' }),
    },
    {
      title: t({ en: 'Experiment log', zh: '实验记录' }),
      ext: 'csv',
      body: t({
        en: 'Run,Conditions,Measurement,Unit,Notes\n1,,,,\n2,,,,\n3,,,,\n',
        zh: '组别,实验条件,测量结果,单位,备注\n1,,,,\n2,,,,\n3,,,,\n',
      }),
    },
  ];
}

type Template = ReturnType<typeof libraryTemplates>[number];
type FileDraft = Template & { quick?: true };
type StudioTemplate = ReturnType<typeof studioTemplates>[number];

function TemplateShelf({
  t,
  templates,
  onHide,
  onChoose,
  onBrowse,
  pending,
}: {
  t: Translate;
  templates: StudioTemplate[];
  onHide: () => void;
  onChoose: (template: StudioTemplate) => void;
  onBrowse: () => void;
  pending: boolean;
}) {
  const todo = templates.find((template) => template.id === 'todo')!;
  const portfolio = templates.find((template) => template.id === 'portfolio')!;
  const subtitle = t({ en: 'Document template', zh: '文档模板' });
  return (
    <section className={styles.shelf}>
      <div className={styles.shelfHeading}>
        <h2>{t({ en: 'Start from a template', zh: '从模板开始' })}</h2>
        <IconButton
          compact
          aria-label={t({ en: 'Hide templates', zh: '收起模板' })}
          onClick={onHide}
        >
          <XmarkIcon size={15} />
        </IconButton>
      </div>
      <div className={styles.templates}>
        <HeroButton
          variant="ghost"
          type="button"
          isDisabled={pending}
          onPress={() => onChoose(todo)}
        >
          <span className={styles.art} aria-hidden>
            <span className={styles.todo}>
              <b>{todo.title}</b>
              {t({ en: 'Today', zh: '今天' })}
              <i />
              <i />
              <i />
            </span>
          </span>
          {todo.title}
          <small>{subtitle}</small>
        </HeroButton>
        <HeroButton
          variant="ghost"
          type="button"
          isDisabled={pending}
          onPress={() => onChoose(portfolio)}
        >
          <span className={styles.art} aria-hidden>
            <span className={styles.notebook}>
              Field Notes
              <span>
                <i />
                <i />
                <i />
              </span>
            </span>
          </span>
          {portfolio.title}
          <small>{t({ en: 'Slides template', zh: '幻灯片模板' })}</small>
        </HeroButton>
        <HeroButton variant="ghost" type="button" onPress={onBrowse}>
          <span className={styles.art} aria-hidden>
            <span className={styles.mosaic}>
              <span>
                Study
                <br />
                Planner
              </span>
              <span>01 / 12</span>
              <span>JOURNAL</span>
            </span>
          </span>
          {t({ en: 'Browse all templates', zh: '浏览所有模板' })}
        </HeroButton>
      </div>
    </section>
  );
}

function LibraryFirstUse({
  t,
  pending,
  onFiles,
}: {
  t: Translate;
  pending: boolean;
  onFiles: (files: File[]) => void;
}) {
  return (
    <section className={styles.firstUse} aria-labelledby="library-first-use-title">
      <p className={styles.firstUseLabel}>{t({ en: 'Start with an upload', zh: '从上传开始' })}</p>
      <div className={styles.firstUseCard} data-slot="library-first-use-card">
        <div className={styles.firstUseSheet}>
          <span className={styles.firstUseGlyph} aria-hidden="true">
            <UploadIcon size={22} />
          </span>
          <span className={styles.firstUseDoc} aria-hidden="true">
            <FileTextIcon size={20} />
            <span className={styles.firstUseDocCopy}>
              <i />
              <i />
            </span>
          </span>
          <FilePicker multiple onChange={onFiles}>
            {(props) => (
              <Button
                {...props}
                className={styles.firstUseUpload}
                color="primary"
                size="lg"
                loading={pending}
              >
                {t({ en: 'Upload files', zh: '上传文件' })}
              </Button>
            )}
          </FilePicker>
        </div>
      </div>
      <h2 id="library-first-use-title" className={styles.firstUseTitle}>
        {t({ en: 'Your library is ready', zh: '你的资料空间已就绪' })}
      </h2>
      <p className={styles.firstUseDesc}>
        {t({
          en: 'Upload files, or add attachments in a conversation.',
          zh: '上传文件，或在对话中添加附件。',
        })}
      </p>
    </section>
  );
}

const DATE_FILTERS: { value: LibraryDateFilter; en: string; zh: string }[] = [
  { value: 'any', en: 'Any time', zh: '不限时间' },
  { value: '7d', en: 'Last 7 days', zh: '近 7 天' },
  { value: '30d', en: 'Last 30 days', zh: '近 30 天' },
  { value: 'month', en: 'This month', zh: '本月' },
];

function MenuRadioItem({
  checked,
  children,
  ...props
}: {
  checked: boolean;
  children: ReactNode;
  rightSection?: ReactNode;
  onClick?: () => void;
}) {
  return (
    <Menu.RadioItem {...props} checked={checked}>
      {children}
    </Menu.RadioItem>
  );
}

function readableError(error: unknown, t: Translate): string {
  return error instanceof Error && error.message
    ? error.message
    : t({ en: 'Something went wrong. Please try again.', zh: '出了点问题，请重试。' });
}

function entryTimestamp(entry: LibraryEntry): number {
  const timestamp = Date.parse(entry.updatedAt || entry.uploadedAt || '');
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function EntryMenu({
  entry,
  t,
  onPreview,
  onRename,
  onShare,
  onImportCopy,
  onDelete,
}: {
  entry: LibraryEntry;
  t: Translate;
  onPreview: (origin?: HTMLElement) => void;
  onRename: () => void;
  onShare?: () => void;
  onImportCopy?: () => void;
  onDelete: () => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <Menu position="bottom-end" offset={8}>
      <Menu.Target>
        <IconButton
          ref={trigger}
          compact
          aria-label={`${entry.name}: ${t({ en: 'Item actions', zh: '条目操作' })}`}
        >
          <EllipsisIcon size={18} />
        </IconButton>
      </Menu.Target>
      <Menu.Dropdown className={styles.entryMenu}>
        <Menu.Item
          leftSection={
            libraryEditorPath(entry) ? <PencilIcon size={16} /> : <PreviewIcon size={16} />
          }
          onClick={() => onPreview(trigger.current ?? undefined)}
        >
          {libraryEditorPath(entry)
            ? t({ en: 'Edit', zh: '编辑' })
            : t({ en: 'Preview', zh: '预览' })}
        </Menu.Item>
        <Menu.Item leftSection={<PencilIcon size={16} />} onClick={onRename}>
          {t({ en: 'Rename', zh: '重命名' })}
        </Menu.Item>
        {onImportCopy && (
          <Menu.Item leftSection={<PencilIcon size={16} />} onClick={onImportCopy}>
            {fileExtension(entry.name) === 'pptx' ? (
              <>
                {t({ en: 'Import editable PPTX copy', zh: '导入可编辑 PPTX 副本' })}
                <span className="text-xs text-muted" style={{ display: 'block' }}>
                  {t({
                    en: 'Text, pictures and notes. Layout may differ.',
                    zh: '保留文字、图片和备注，部分版式可能不同。',
                  })}
                </span>
              </>
            ) : (
              t({ en: 'Create editable text copy', zh: '创建可编辑文字副本' })
            )}
          </Menu.Item>
        )}
        {onShare ? (
          <Menu.Item leftSection={<ShareIcon size={16} />} onClick={onShare}>
            {t({ en: 'Share', zh: '分享' })}
          </Menu.Item>
        ) : null}
        <Menu.Item
          leftSection={<DownloadIcon size={16} />}
          onClick={() => void downloadLibraryItem(entry, t)}
        >
          {entry.source === 'file'
            ? t({ en: 'Download original', zh: '下载原文件' })
            : t({ en: 'Download', zh: '下载' })}
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item leftSection={<TrashIcon size={16} />} color="red" onClick={onDelete}>
          {t({ en: 'Delete', zh: '删除' })}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

function FileRowsSkeleton({
  label,
  view,
  count = 4,
  append = false,
}: {
  label: string;
  view: ViewMode;
  count?: number;
  append?: boolean;
}) {
  return (
    <SkeletonGroup
      className={styles.skeleton}
      data-view={view}
      data-append={append || undefined}
      role="status"
      aria-label={label}
    >
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={styles.placeholder} aria-hidden>
          <Skeleton className={styles.placeholderMark} />
          <span>
            <Skeleton style={{ width: 'min(14rem, 65%)', height: 12 }} />
            <Skeleton style={{ width: 76, height: 9 }} />
          </span>
        </div>
      ))}
    </SkeletonGroup>
  );
}

function EntryIcon({ entry }: { entry: LibraryEntry }) {
  const Icon = libraryEntryIcon(entry);
  const kind = categoryOf(entry);
  const [failed, setFailed] = useState(false);
  if (isImageEntry(entry) && entry.source === 'file' && !failed) {
    return (
      <img
        loading="lazy"
        className={styles.thumb}
        alt=""
        src={inlineFileUrl(entry.id)}
        onError={() => setFailed(true)}
      />
    );
  }
  if (entry.sourceText && kind === 'document' && !isStudioType(entry.kind)) {
    return (
      <span aria-hidden className={styles.pageThumb}>
        {entry.sourceText.slice(0, 350)}
      </span>
    );
  }
  const Glyph =
    kind === 'presentation' ? FilePresentationIcon : kind === 'video' ? VideoIcon : Icon;
  return <Glyph aria-hidden className={styles.glyph} data-kind={kind} />;
}

export { ignoreViewOnlySearch as shouldRevalidate } from '../../lib/routeWarmup';

export function clientLoader({ request }: { request: Request }) {
  return warmRoute(request, (client) => client.prefetchInfiniteQuery(libraryQueryOptions()));
}

export default function LibraryPage() {
  const account = useAccount();
  return <LibraryScreen key={account.data?.id} />;
}

function LibraryScreen() {
  const t = useLanguage();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [scope, setScope] = useState<LibrarySource | 'all'>('all');
  const [tab, setTab] = useState<Category>('all');
  const [templatesVisible, setTemplatesVisible] = useState(true);
  const [browseOpen, setBrowseOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const createIntent = useCreateIntent();
  const [draft, setDraft] = useState<FileDraft | null>(null);
  const [quickDraft, setQuickDraft] = useState<FileDraft | null>(null);
  const draftHasText = Boolean(draft?.title.trim() || draft?.body.trim());
  const templates = libraryTemplates(t);
  const structuredTemplates = studioTemplates(t);
  const [view, setView] = useState<ViewMode>('list');
  const mobile = useMediaQuery('(max-width: 47.999em)', undefined, {
    getInitialValueInEffect: false,
  });
  const searchInput = useRef<HTMLInputElement>(null);
  const searchTrigger = useRef<HTMLButtonElement>(null);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const keyword = query.trim().normalize('NFC');
  const [debouncedQuery] = useDebouncedValue(keyword, 200);
  const searching = Boolean(keyword) && keyword !== debouncedQuery;
  const [dateFilter, setDateFilter] = useState<LibraryDateFilter>('any');
  const [selection, setSelection] = useState<ReadonlySet<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [previewTarget, setPreviewTarget] = useState<LibraryEntry | null>(null);
  const previewOrigin = useRef<HTMLElement | null>(null);
  const [renameTarget, setRenameTarget] = useState<LibraryEntry | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<LibraryEntry | null>(null);
  const [shareTarget, setShareTarget] = useState<LibraryEntry | null>(null);

  const libraryQuery = useInfiniteQuery(libraryQueryOptions(keyword ? debouncedQuery : undefined));

  const createProject = useMutation({
    mutationFn: createStudioDocument,
    onSuccess: (artifact) => {
      void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEY });
      void navigate(studioPath(artifact.id));
    },
  });

  const importCopy = useMutation({
    mutationFn: async (entry: LibraryEntry) => {
      if (fileExtension(entry.name) !== 'pptx') {
        const { importWriting } = await import('./studio/importWriting');
        return {
          artifact: await createStudioDocument(await importWriting(entry, t)),
          notice: undefined,
        };
      }
      const { importPptxCopy } = await import('./studio/importPptx');
      const { presentation, notice } = await importPptxCopy(entry, t);
      return { artifact: await createStudioDocument(presentation), notice };
    },
    onSuccess: ({ artifact, notice }) => {
      void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEY });
      if (notice) toast({ message: notice });
      void navigate(studioPath(artifact.id));
    },
  });
  const createOffice = useMutation({
    mutationFn: ({ kind, title }: { kind: 'docx' | 'pptx'; title: string }) =>
      createOfficeDocument(kind, title),
    onSuccess: (file) => {
      void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEY });
      void navigate(studioPath(file.id));
    },
  });

  const isStudioPending = createProject.isPending || importCopy.isPending || createOffice.isPending;
  const projectError = createProject.error || importCopy.error || createOffice.error;

  /* Sidebar shortcuts arrive as `?new=…` and start the matching existing
     create flow once, then drop the query so refresh stays quiet. */
  const handledCreateKind = useRef<string | null>(null);
  useEffect(() => {
    const kind = createIntent.kind;
    if (!kind) {
      handledCreateKind.current = null;
      return;
    }
    if (handledCreateKind.current === kind) return;
    handledCreateKind.current = kind;
    if (kind === 'slides') {
      createOffice.mutate({
        kind: 'pptx',
        title: t({ en: 'Untitled slides', zh: '未命名幻灯片' }),
      });
    } else if (kind === 'checklist') {
      createProject.mutate({
        kind: 'checklist',
        title: t({ en: 'Untitled checklist', zh: '未命名清单' }),
        sections: [
          {
            id: crypto.randomUUID(),
            title: t({ en: 'Today', zh: '今天' }),
            items: [],
          },
        ],
      });
    } else {
      createOffice.mutate({
        kind: 'docx',
        title: t({ en: 'Untitled document', zh: '未命名文档' }),
      });
    }
    createIntent.clear();
  }, [createIntent, createOffice, createProject, t]);

  function openEntry(entry: LibraryEntry, origin?: HTMLElement) {
    const editor = libraryEditorPath(entry);
    if (editor) void navigate(editor);
    else {
      const active = document.activeElement;
      previewOrigin.current =
        origin ?? (active instanceof HTMLElement && active !== document.body ? active : null);
      setPreviewTarget(entry);
    }
  }

  function closePreview() {
    setPreviewTarget(null);
    const target = previewOrigin.current;
    previewOrigin.current = null;
    window.requestAnimationFrame(() => {
      if (target?.isConnected) target.focus();
      else document.querySelector<HTMLElement>('[data-library-entry]')?.focus();
    });
  }

  function startTemplate(template: StudioTemplate) {
    setBrowseOpen(false);
    importCopy.reset();
    createProject.mutate(template.create());
  }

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
      setSelection((current) => {
        if (!current.has(entry.key)) return current;
        const next = new Set(current);
        next.delete(entry.key);
        return next;
      });
      if (previewTarget?.key === entry.key) closePreview();
    },
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: async (items: LibraryEntry[]) => {
      const results = await Promise.allSettled(
        items.map((entry) => deleteEntry(entry.source, entry.id)),
      );
      return results.filter((result) => result.status === 'rejected').length;
    },
    onSuccess: (failed) => {
      void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEY });
      setSelection(new Set());
      setBulkDeleteOpen(false);
      if (failed > 0) {
        toast({
          tone: 'error',
          message: t({
            en: `${failed} item${failed === 1 ? '' : 's'} could not be deleted.`,
            zh: `${failed} 个项目删除失败。`,
          }),
        });
      }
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

  const visibleEntries = useMemo(() => {
    const dateCutoff = libraryDateCutoff(dateFilter);
    return entries.filter((entry) => {
      if (scope !== 'all' && entry.source !== scope) return false;
      if (tab !== 'all' && categoryOf(entry) !== tab) return false;
      return !dateCutoff || entryTimestamp(entry) >= dateCutoff;
    });
  }, [entries, scope, tab, dateFilter]);

  const filtersActive = tab !== 'all' || dateFilter !== 'any';
  const searchCollapsed = Boolean(mobile) && !mobileSearchOpen && !query;
  const showTemplates =
    !mobile && templatesVisible && !query.trim() && scope === 'all' && !filtersActive;
  useEffect(() => {
    if (!mobile) setMobileSearchOpen(false);
  }, [mobile]);
  useEffect(() => {
    if (mobileSearchOpen) searchInput.current?.focus();
  }, [mobileSearchOpen]);
  function closeMobileSearch() {
    setMobileSearchOpen(false);
    requestAnimationFrame(() => searchTrigger.current?.focus({ preventScroll: true }));
  }
  useEffect(() => {
    setSelection(new Set());
    setBulkDeleteOpen(false);
  }, [scope, tab, dateFilter, keyword]);
  const selectedEntries = useMemo(
    () => visibleEntries.filter((entry) => selection.has(entry.key)),
    [visibleEntries, selection],
  );
  const allVisibleSelected =
    visibleEntries.length > 0 && visibleEntries.every((entry) => selection.has(entry.key));

  function toggleSelection(key: string) {
    setSelection((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleSelectAll() {
    setSelection((current) => {
      const next = new Set(current);
      if (allVisibleSelected) {
        for (const entry of visibleEntries) next.delete(entry.key);
      } else {
        for (const entry of visibleEntries) next.add(entry.key);
      }
      return next;
    });
  }

  function clearFilters() {
    setScope('all');
    setQuery('');
    setTab('all');
    setDateFilter('any');
  }

  function handleFiles(files: File[]) {
    if (files.length) uploadMutation.mutate(files, { onSuccess: clearFilters });
  }

  function editTemplate(template: FileDraft) {
    setBrowseOpen(false);
    uploadMutation.reset();
    setDraft(template);
  }

  function editQuickDocument() {
    editTemplate(quickDraft ?? { title: '', body: '', ext: 'md', quick: true });
    setQuickDraft(null);
  }

  function closeFileDraft() {
    if (uploadMutation.isPending) return;
    // Only the quick document is resumable; a template must open as selected.
    if (draft?.quick && draftHasText) setQuickDraft(draft);
    discardFileDraft();
  }

  function discardFileDraft() {
    setDraft(null);
    uploadMutation.reset();
  }

  function createFile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || !draft.title.trim() || !draft.body.trim()) return;
    const csv = draft.ext === 'csv';
    const filename = draft.title.trim().replace(/\.(md|csv)$/i, '') + '.' + draft.ext;
    const file = new File([csv ? '\uFEFF' + draft.body : draft.body], filename, {
      type: csv ? 'text/csv' : 'text/markdown',
    });
    uploadMutation.mutate([file], {
      onSuccess: () => {
        setDraft(null);
        clearFilters();
      },
    });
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

  const owner = t({ en: 'You', zh: '你' });
  const searchLabel = t({ en: 'Search library', zh: '搜索资料空间' });
  const browseLabel = t({ en: 'Browse all templates', zh: '浏览所有模板' });
  const createLabel = t({ en: 'Create', zh: '创建' });
  const templateShelf = (
    <TemplateShelf
      templates={structuredTemplates}
      t={t}
      onChoose={startTemplate}
      pending={createProject.isPending}
      onBrowse={() => setBrowseOpen(true)}
      onHide={() => {
        setTemplatesVisible(false);
      }}
    />
  );
  const selected = selectedEntries.length;
  const studioError = projectError && (
    <Alert
      color="red"
      role="alert"
      title={t({ en: 'Could not create the project', zh: '无法创建项目' })}
    >
      {readableError(projectError, t)}
    </Alert>
  );
  const uploadError = uploadMutation.isError && (
    <Alert
      color="red"
      icon={<AlertIcon size={18} />}
      title={t({ en: 'Upload failed', zh: '上传失败' })}
    >
      {readableError(uploadMutation.error, t)}
    </Alert>
  );

  return (
    <div className={`${directory.page} ${styles.page}`} data-phone-directory>
      <div className="flex flex-col" style={{ gap: 0 }}>
        <header className={`${directory.header} ${styles.header}`}>
          <h1 className={directory.title}>{t({ en: 'Library', zh: '资料空间' })}</h1>
          {searchCollapsed ? (
            <IconButton
              ref={searchTrigger}
              aria-label={searchLabel}
              onClick={() => setMobileSearchOpen(true)}
            >
              <SearchIcon size={19} />
            </IconButton>
          ) : (
            <Input
              ref={searchInput}
              className={`${directory.search} ${directory.headerSearch} ${styles.search}`}
              enterKeyHint="search"
              endAdornment={
                (query || (mobile && mobileSearchOpen)) && (
                  <IconButton
                    compact
                    aria-label={
                      query
                        ? t({ en: 'Clear search', zh: '清空搜索' })
                        : t({ en: 'Close search', zh: '关闭搜索' })
                    }
                    onClick={() => {
                      if (!query) {
                        closeMobileSearch();
                        return;
                      }
                      setQuery('');
                      setSelection(new Set());
                      searchInput.current?.focus();
                    }}
                  >
                    <XmarkIcon size={16} />
                  </IconButton>
                )
              }
              type="search"
              autoComplete="off"
              variant="soft"
              aria-label={searchLabel}
              placeholder={t({ en: 'Search by name', zh: '按名称搜索' })}
              value={query}
              maxLength={255}
              startAdornment={<SearchIcon size={18} />}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && mobile && mobileSearchOpen && !query) {
                  event.stopPropagation();
                  closeMobileSearch();
                }
              }}
              onChange={(event) => {
                setQuery(event.currentTarget.value);
                setSelection(new Set());
              }}
            />
          )}
          <FilePicker multiple onChange={handleFiles}>
            {(fileProps) => (
              <>
                <IconButton
                  {...fileProps}
                  aria-label={t({ en: 'Upload', zh: '上传' })}
                  disabled={uploadMutation.isPending}
                >
                  <UploadIcon size={18} />
                </IconButton>
                <Menu
                  position="bottom-end"
                  opened={createIntent.requested || createMenuOpen}
                  onChange={(opened) => {
                    setCreateMenuOpen(opened);
                    if (!opened) createIntent.clear();
                  }}
                >
                  <Menu.Target>
                    <HeroButton
                      variant="outline"
                      size="lg"
                      className={styles.createButton}
                      aria-label={createLabel}
                      isPending={(uploadMutation.isPending && !draft) || isStudioPending}
                    >
                      {(uploadMutation.isPending && !draft) || isStudioPending ? (
                        <HeroSpinner size="sm" color="current" />
                      ) : null}
                      <PlusIcon size={17} />
                      <span className={styles.createLabel}>{createLabel}</span>
                    </HeroButton>
                  </Menu.Target>
                  <Menu.Dropdown>
                    <Menu.Item
                      leftSection={<FileTextIcon size={18} />}
                      onClick={() =>
                        createOffice.mutate({
                          kind: 'docx',
                          title: t({ en: 'Untitled document', zh: '未命名文档' }),
                        })
                      }
                    >
                      {t({ en: 'Word document (.docx)', zh: 'Word 文档 (.docx)' })}
                    </Menu.Item>
                    <Menu.Item
                      leftSection={<FileTextIcon size={18} />}
                      onClick={() =>
                        createProject.mutate({
                          kind: 'writing',
                          title: t({ en: 'Untitled note', zh: '未命名笔记' }),
                          body: '',
                        })
                      }
                    >
                      {t({ en: 'Markdown note', zh: 'Markdown 笔记' })}
                    </Menu.Item>
                    <Menu.Item leftSection={<FileTextIcon size={18} />} onClick={editQuickDocument}>
                      {quickDraft
                        ? t({ en: 'Resume draft', zh: '继续草稿' })
                        : t({ en: 'New document', zh: '新建文档' })}
                    </Menu.Item>
                    <Menu.Item
                      leftSection={<FileTextIcon size={18} />}
                      onClick={() =>
                        createProject.mutate({
                          kind: 'checklist',
                          title: t({ en: 'Untitled checklist', zh: '未命名清单' }),
                          sections: [
                            {
                              id: crypto.randomUUID(),
                              title: t({ en: 'Today', zh: '今天' }),
                              items: [],
                            },
                          ],
                        })
                      }
                    >
                      {t({ en: 'New checklist', zh: '新建清单' })}
                    </Menu.Item>
                    <Menu.Item
                      leftSection={<FilePresentationIcon size={18} />}
                      onClick={() =>
                        createOffice.mutate({
                          kind: 'pptx',
                          title: t({ en: 'Untitled slides', zh: '未命名幻灯片' }),
                        })
                      }
                    >
                      {t({ en: 'PowerPoint (.pptx)', zh: 'PowerPoint (.pptx)' })}
                    </Menu.Item>
                    <Menu.Item
                      leftSection={<MoreAppsIcon size={18} />}
                      onClick={() => setBrowseOpen(true)}
                    >
                      {browseLabel}
                    </Menu.Item>
                    {!templatesVisible && (
                      <Menu.Item
                        onClick={() => {
                          setTemplatesVisible(true);
                        }}
                      >
                        {t({ en: 'Show templates', zh: '显示模板' })}
                      </Menu.Item>
                    )}
                  </Menu.Dropdown>
                </Menu>
              </>
            )}
          </FilePicker>
        </header>
        <div className={`${directory.phoneSheet} ${styles.body}`}>
          {previewTarget && (
            <Suspense
              fallback={
                <Modal opened centered title={previewTarget.name} onClose={closePreview}>
                  <span role="status">{t({ en: 'Loading preview', zh: '正在加载预览' })}</span>
                </Modal>
              }
            >
              <FilePreviewModal opened entry={previewTarget} t={t} onClose={closePreview} />
            </Suspense>
          )}
          {studioError}
          <div className={styles.toolbar}>
            <Menu position="bottom-start" width={144} offset={8}>
              <Menu.Target>
                <HeroButton variant="ghost" className={styles.scope}>
                  {t(SCOPES.find((item) => item.value === scope)!)}
                  <ChevronDownIcon size={13} />
                </HeroButton>
              </Menu.Target>
              <Menu.Dropdown className={styles.scopeMenu}>
                {SCOPES.map((item) => (
                  <Menu.Item
                    key={item.value}
                    data-current-scope={scope === item.value || undefined}
                    onClick={() => setScope(item.value)}
                    rightSection={scope === item.value && <CheckIcon size={16} />}
                  >
                    {t(item)}
                  </Menu.Item>
                ))}
              </Menu.Dropdown>
            </Menu>
            <div
              role="radiogroup"
              aria-label={t({ en: 'Library filter', zh: '资料空间筛选' })}
              className={styles.tabs}
            >
              {TABS.map((option) => (
                <label
                  key={option.value}
                  className={styles.tab}
                  data-active={tab === option.value || undefined}
                >
                  <input
                    type="radio"
                    name="library-type"
                    checked={tab === option.value}
                    onChange={() => {
                      setTab(option.value);
                    }}
                  />
                  {t(option)}
                </label>
              ))}
            </div>
            <div
              className={styles.layout}
              role="group"
              aria-label={t({ en: 'Library layout', zh: '资料空间布局' })}
            >
              <Menu position="bottom-end" width={164} offset={6}>
                <Menu.Target>
                  <IconButton
                    aria-label={t({ en: 'Filter library', zh: '筛选资料空间' })}
                    aria-pressed={filtersActive}
                  >
                    <ListFilterIcon size={20} />
                  </IconButton>
                </Menu.Target>
                <Menu.Dropdown className={styles.filters}>
                  <Menu.Label>{t({ en: 'Type', zh: '类型' })}</Menu.Label>
                  {TYPE_FILTERS.filter(
                    (item) => mobile || item.value === 'all' || !TABS.includes(item),
                  ).map((option) => (
                    <MenuRadioItem
                      key={option.value}
                      checked={tab === option.value}
                      rightSection={tab === option.value && <CheckIcon size={16} />}
                      onClick={() => setTab(option.value)}
                    >
                      {t(option)}
                    </MenuRadioItem>
                  ))}
                  <Menu.Divider />
                  <Menu.Label>{t({ en: 'Date', zh: '日期' })}</Menu.Label>
                  {DATE_FILTERS.map((option) => (
                    <MenuRadioItem
                      key={option.value}
                      checked={dateFilter === option.value}
                      rightSection={dateFilter === option.value && <CheckIcon size={16} />}
                      onClick={() => setDateFilter(option.value)}
                    >
                      {t(option)}
                    </MenuRadioItem>
                  ))}
                  {mobile && (
                    <>
                      <Menu.Divider />
                      <Menu.Label>{t({ en: 'Layout', zh: '布局' })}</Menu.Label>
                      <MenuRadioItem
                        checked={view === 'grid'}
                        rightSection={view === 'grid' && <CheckIcon size={16} />}
                        onClick={() => setView('grid')}
                      >
                        {t({ en: 'Grid', zh: '网格' })}
                      </MenuRadioItem>
                      <MenuRadioItem
                        checked={view === 'list'}
                        rightSection={view === 'list' && <CheckIcon size={16} />}
                        onClick={() => setView('list')}
                      >
                        {t({ en: 'List', zh: '列表' })}
                      </MenuRadioItem>
                    </>
                  )}
                </Menu.Dropdown>
              </Menu>
              {!mobile && (
                <>
                  <span className={styles.rule} />
                  <IconButton
                    aria-label={t({ en: 'Grid', zh: '网格' })}
                    aria-pressed={view === 'grid'}
                    onClick={() => setView('grid')}
                  >
                    <MoreAppsIcon size={21} />
                  </IconButton>
                  <IconButton
                    aria-label={t({ en: 'List', zh: '列表' })}
                    aria-pressed={view === 'list'}
                    onClick={() => setView('list')}
                  >
                    <ListIcon size={20} />
                  </IconButton>
                </>
              )}
            </div>
          </div>
          {(dateFilter !== 'any' ||
            (mobile && tab !== 'all') ||
            !TABS.some((item) => item.value === tab)) && (
            <div className="flex items-center flex-wrap" style={{ gap: '0.5rem' }}>
              {tab !== 'all' && (mobile || !TABS.some((item) => item.value === tab)) && (
                <HeroButton variant="secondary" size="sm" onPress={() => setTab('all')}>
                  {t(TYPE_FILTERS.find((item) => item.value === tab)!)} <XmarkIcon size={14} />
                </HeroButton>
              )}
              {dateFilter !== 'any' && (
                <HeroButton variant="secondary" size="sm" onPress={() => setDateFilter('any')}>
                  {t(DATE_FILTERS.find((item) => item.value === dateFilter)!)}{' '}
                  <XmarkIcon size={14} />
                </HeroButton>
              )}
            </div>
          )}
          {showTemplates && entries.length > 0 && templateShelf}
          {selected > 0 && (
            <div
              className={styles.selectionBar}
              role="toolbar"
              aria-label={t({ en: 'Selection actions', zh: '选择操作' })}
            >
              <Checkbox
                aria-label={t({ en: 'Select all loaded items', zh: '全选已加载项目' })}
                checked={allVisibleSelected}
                disabled={!visibleEntries.length}
                indeterminate={
                  !allVisibleSelected && visibleEntries.some((entry) => selection.has(entry.key))
                }
                onChange={toggleSelectAll}
              />
              <span className={styles.selectionCount}>
                {t({ en: `${selected} selected`, zh: `已选 ${selected} 项` })}
              </span>
              <HeroButton variant="ghost" size="sm" onPress={() => setSelection(new Set())}>
                {t({ en: 'Clear', zh: '清除' })}
              </HeroButton>
              <HeroButton variant="danger-soft" size="sm" onPress={() => setBulkDeleteOpen(true)}>
                {t({ en: 'Delete', zh: '删除' })}
              </HeroButton>
            </div>
          )}
          {!draft && uploadError}
          {libraryQuery.isRefetchError && (
            <Alert
              color="red"
              icon={<AlertIcon size={18} />}
              role="alert"
              title={t({ en: 'Could not refresh the library', zh: '无法刷新资料空间' })}
            >
              <HeroButton
                variant="secondary"
                size="sm"
                isPending={libraryQuery.isFetching}
                onPress={() => void libraryQuery.refetch()}
              >
                {libraryQuery.isFetching ? <HeroSpinner size="sm" color="current" /> : null}
                {t({ en: 'Retry refresh', zh: '重试刷新' })}
              </HeroButton>
            </Alert>
          )}

          {searching || libraryQuery.isPending ? (
            <FileRowsSkeleton
              view={view}
              label={t({ en: 'Loading library items', zh: '正在加载资料' })}
            />
          ) : libraryQuery.isLoadingError ? (
            <Alert
              color="red"
              icon={<AlertIcon size={18} />}
              title={t({ en: 'Could not load the library', zh: '无法加载资料空间' })}
            >
              <div className="flex flex-col" style={{ gap: '0.5rem', alignItems: 'flex-start' }}>
                <Typography.Paragraph size="sm">
                  {readableError(libraryQuery.error, t)}
                </Typography.Paragraph>
                <HeroButton
                  variant="secondary"
                  size="sm"
                  onPress={() => void libraryQuery.refetch()}
                >
                  {t({ en: 'Retry', zh: '重试' })}
                </HeroButton>
              </div>
            </Alert>
          ) : !keyword && entries.length === 0 ? (
            <>
              <LibraryFirstUse
                t={t}
                pending={uploadMutation.isPending && !draft}
                onFiles={handleFiles}
              />
              {showTemplates && templateShelf}
            </>
          ) : visibleEntries.length === 0 ? (
            <DirectoryEmpty
              icon={<SearchIcon size={24} />}
              title={
                libraryQuery.hasNextPage
                  ? t({ en: 'No matches on the displayed pages', zh: '已显示的结果中没有匹配项' })
                  : t({ en: 'No matching items', zh: '没有匹配的内容' })
              }
              description={
                libraryQuery.hasNextPage
                  ? t({
                      en: 'Load more results or adjust the filters.',
                      zh: '加载更多结果，或调整筛选条件。',
                    })
                  : t({
                      en: 'Try a different search or switch back to all items.',
                      zh: '请尝试其他关键词，或切换回全部内容。',
                    })
              }
              action={
                <HeroButton variant="secondary" onPress={clearFilters}>
                  {t({ en: 'Clear filters', zh: '清除筛选' })}
                </HeroButton>
              }
            />
          ) : (
            <table
              className={styles.entries}
              data-view={view}
              data-selecting={selected > 0 || undefined}
              aria-label={t({ en: 'Library items', zh: '资料列表' })}
            >
              <tbody>
                {visibleEntries.map((entry) => {
                  const kind = categoryOf(entry);
                  const typeLabel = TYPE_FILTERS.find((item) => item.value === kind);
                  const type =
                    typeLabel && kind !== 'other' ? t(typeLabel) : entryTypeLabel(entry, t);
                  const date = recency(entry, t, libraryQuery.dataUpdatedAt);
                  const detail =
                    entry.source === 'file'
                      ? formatBytes(entry.size)
                      : entry.version
                        ? `v${entry.version}`
                        : '';
                  const checked = selection.has(entry.key);
                  return (
                    <tr key={entry.key} data-selected={checked || undefined}>
                      <td>
                        <div className={styles.entry}>
                          <div className={styles.check}>
                            <Checkbox
                              aria-label={t({
                                en: `Select ${entry.name}`,
                                zh: `选择 ${entry.name}`,
                              })}
                              checked={checked}
                              onChange={() => toggleSelection(entry.key)}
                            />
                          </div>
                          <HeroButton
                            variant="ghost"
                            className={styles.preview}
                            data-library-entry
                            onPress={(event) =>
                              openEntry(
                                entry,
                                event.target instanceof HTMLElement ? event.target : undefined,
                              )
                            }
                          >
                            <span className={styles.cover}>
                              <EntryIcon entry={entry} />
                            </span>
                            <span className={styles.copy}>
                              <span className={styles.name} title={entry.name}>
                                {entry.name}
                              </span>
                              <span
                                className={styles.subtitle}
                                title={formatLibraryDate(entry.updatedAt || entry.uploadedAt, t)}
                              >
                                {[type, date].filter(Boolean).join(' · ')}
                                {detail && <span className={styles.compactSize}> · {detail}</span>}
                              </span>
                            </span>
                          </HeroButton>
                        </div>
                      </td>
                      <td className={styles.owner}>
                        <span aria-hidden>{owner[0]}</span>
                        {owner}
                      </td>
                      <td className={styles.size}>{detail}</td>
                      <td className={styles.actions}>
                        <EntryMenu
                          entry={entry}
                          t={t}
                          onPreview={(origin) => openEntry(entry, origin)}
                          onRename={() => openRename(entry)}
                          onShare={
                            entry.source === 'artifact' && !isStudioType(entry.kind)
                              ? () => setShareTarget(entry)
                              : undefined
                          }
                          onImportCopy={
                            !isStudioPending &&
                            entry.source === 'file' &&
                            ['pptx', 'docx', 'md', 'markdown'].includes(fileExtension(entry.name))
                              ? () => {
                                  createProject.reset();
                                  importCopy.mutate(entry);
                                }
                              : undefined
                          }
                          onDelete={() => {
                            deleteMutation.reset();
                            setDeleteTarget(entry);
                          }}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {libraryQuery.isFetchingNextPage && (
            <FileRowsSkeleton
              view={view}
              count={2}
              append
              label={t({ en: 'Loading more items', zh: '正在加载更多资料' })}
            />
          )}
          {libraryQuery.isFetchNextPageError && (
            <Alert color="red" icon={<AlertIcon size={18} />} role="alert">
              {t({ en: 'Could not load more items.', zh: '无法加载更多内容。' })}
            </Alert>
          )}
          {!searching && libraryQuery.hasNextPage && (
            <div
              className="flex items-center flex-wrap gap-4"
              style={{ marginTop: '1rem', justifyContent: 'center' }}
            >
              <HeroButton
                variant="secondary"
                isDisabled={libraryQuery.isFetching}
                onPress={() => void libraryQuery.fetchNextPage()}
              >
                {libraryQuery.isFetchNextPageError
                  ? t({ en: 'Retry loading more', zh: '重试加载更多' })
                  : t({ en: 'Load more', zh: '加载更多' })}
              </HeroButton>
            </div>
          )}
        </div>
      </div>

      <Modal opened={browseOpen} onClose={() => setBrowseOpen(false)} centered title={browseLabel}>
        {structuredTemplates.map((template) => (
          <HeroButton
            variant="ghost"
            isDisabled={createProject.isPending}
            key={template.id}
            className={styles.templateOption}
            onClick={() => startTemplate(template)}
          >
            <FileTextIcon size={20} />
            {template.title}
            <small>{template.description}</small>
          </HeroButton>
        ))}
        {templates.map((template) => {
          const Icon = template.ext === 'md' ? FileTextIcon : FileSpreadsheetIcon;
          return (
            <HeroButton
              variant="ghost"
              key={template.title}
              className={styles.templateOption}
              onClick={() => editTemplate(template)}
            >
              <Icon size={20} />
              {template.title}
              <small>{template.ext.toUpperCase()}</small>
            </HeroButton>
          );
        })}
      </Modal>
      <Modal opened={Boolean(draft)} centered title={createLabel} onClose={closeFileDraft}>
        {draft && (
          <form onSubmit={createFile}>
            <div className="flex flex-col" style={{ gap: '1rem' }}>
              <TextInput
                label={t({ en: 'File name', zh: '文件名' })}
                value={draft.title}
                rightSection={`.${draft.ext}`}
                maxLength={245}
                required
                data-autofocus
                onChange={(event) => setDraft({ ...draft, title: event.currentTarget.value })}
              />
              <Textarea
                label={draft.ext === 'md' ? 'Markdown' : 'CSV'}
                autosize
                minRows={7}
                maxRows={14}
                value={draft.body}
                required
                onChange={(event) => setDraft({ ...draft, body: event.currentTarget.value })}
              />
              {uploadError}
              <div
                className="flex items-center flex-wrap gap-4"
                style={{ justifyContent: 'flex-end' }}
              >
                {draft.quick && draftHasText && (
                  <Button
                    type="button"
                    color="secondary"
                    variant="ghost"
                    disabled={uploadMutation.isPending}
                    title={t({ en: 'Clear this unsaved draft', zh: '清除这份未保存的草稿' })}
                    onClick={discardFileDraft}
                  >
                    {t({ en: 'Discard draft', zh: '丢弃草稿' })}
                  </Button>
                )}
                <HeroButton
                  type="submit"
                  isPending={uploadMutation.isPending}
                  isDisabled={!draft.title.trim() || !draft.body.trim()}
                >
                  {uploadMutation.isPending ? <HeroSpinner size="sm" color="current" /> : null}
                  {t({ en: 'Save to library', zh: '保存到资料空间' })}
                </HeroButton>
              </div>
            </div>
          </form>
        )}
      </Modal>
      <Modal
        opened={Boolean(renameTarget)}
        onClose={closeRename}
        title={t({ en: 'Rename', zh: '重命名' })}
        centered
      >
        <form onSubmit={submitRename}>
          <div className="flex flex-col" style={{ gap: '1rem' }}>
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
            <div
              className="flex items-center flex-wrap"
              style={{ gap: '0.75rem', justifyContent: 'flex-end' }}
            >
              <HeroButton variant="secondary" type="button" onPress={closeRename}>
                {t({ en: 'Cancel', zh: '取消' })}
              </HeroButton>
              <HeroButton
                type="submit"
                isPending={renameMutation.isPending}
                isDisabled={!renameValue.trim()}
              >
                {renameMutation.isPending ? <HeroSpinner size="sm" color="current" /> : null}
                {t({ en: 'Save name', zh: '保存名称' })}
              </HeroButton>
            </div>
          </div>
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
        <div className="flex flex-col" style={{ gap: '1rem' }}>
          <Typography.Paragraph size="sm">
            {deleteTarget
              ? t({
                  en: `“${deleteTarget.name}” will be permanently deleted. This cannot be undone.`,
                  zh: `“${deleteTarget.name}”将被永久删除。此操作无法撤销。`,
                })
              : null}
          </Typography.Paragraph>
          {deleteMutation.isError ? (
            <Alert color="red" icon={<AlertIcon size={18} />}>
              {readableError(deleteMutation.error, t)}
            </Alert>
          ) : null}
          <div
            className="flex items-center flex-wrap"
            style={{ gap: '0.75rem', justifyContent: 'flex-end' }}
          >
            <HeroButton
              variant="secondary"
              onPress={() => {
                deleteMutation.reset();
                setDeleteTarget(null);
              }}
            >
              {t({ en: 'Cancel', zh: '取消' })}
            </HeroButton>
            <HeroButton
              variant="danger"
              isPending={deleteMutation.isPending}
              onPress={() => {
                if (deleteTarget) deleteMutation.mutate(deleteTarget);
              }}
            >
              {deleteMutation.isPending ? <HeroSpinner size="sm" color="current" /> : null}
              {t({ en: 'Delete', zh: '删除' })}
            </HeroButton>
          </div>
        </div>
      </Modal>

      <Modal
        opened={bulkDeleteOpen}
        onClose={() => {
          bulkDeleteMutation.reset();
          setBulkDeleteOpen(false);
        }}
        title={t({ en: 'Delete selected items?', zh: '删除所选项目？' })}
        centered
      >
        <div className="flex flex-col" style={{ gap: '1rem' }}>
          <Typography.Paragraph size="sm">
            {t({
              en: `${selectedEntries.length} item${selectedEntries.length === 1 ? '' : 's'} will be permanently deleted. This cannot be undone.`,
              zh: `${selectedEntries.length} 个项目将被永久删除。此操作无法撤销。`,
            })}
          </Typography.Paragraph>
          <div className="flex flex-col" style={{ gap: '0.5rem' }}>
            {selectedEntries.slice(0, 3).map((entry) => (
              <Typography.Paragraph size="sm" truncate key={entry.key}>
                {entry.name}
              </Typography.Paragraph>
            ))}
            {selected > 3 && (
              <Typography.Paragraph size="sm" color="muted">
                {t({ en: `And ${selected - 3} more`, zh: `另有 ${selected - 3} 项` })}
              </Typography.Paragraph>
            )}
          </div>
          {bulkDeleteMutation.isError ? (
            <Alert color="red" icon={<AlertIcon size={18} />}>
              {readableError(bulkDeleteMutation.error, t)}
            </Alert>
          ) : null}
          <div
            className="flex items-center flex-wrap"
            style={{ gap: '0.75rem', justifyContent: 'flex-end' }}
          >
            <HeroButton
              variant="secondary"
              onPress={() => {
                bulkDeleteMutation.reset();
                setBulkDeleteOpen(false);
              }}
            >
              {t({ en: 'Cancel', zh: '取消' })}
            </HeroButton>
            <HeroButton
              variant="danger"
              isDisabled={!selected}
              isPending={bulkDeleteMutation.isPending}
              onPress={() => bulkDeleteMutation.mutate(selectedEntries)}
            >
              {bulkDeleteMutation.isPending ? <HeroSpinner size="sm" color="current" /> : null}
              {t({ en: 'Delete', zh: '删除' })}
            </HeroButton>
          </div>
        </div>
      </Modal>

      {shareTarget ? (
        <ArtifactShare entry={shareTarget} onClose={() => setShareTarget(null)} />
      ) : null}
    </div>
  );
}
