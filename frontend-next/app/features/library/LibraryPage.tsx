import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button, Button as HeroButton } from '@heroui/react/button';
import { ToggleButton } from '@heroui/react/toggle-button';
import { ToggleButtonGroup } from '@heroui/react/toggle-button-group';
import { FilePicker } from '../../ui/BrowserActions';
import { Typography } from '@heroui/react/typography';
import { DirectoryEmpty, DirectorySearch } from '../workspace/DirectoryFrame';
import directory from '../workspace/directory.module.css';

import { Textarea, TextInput } from '../../ui/Fields';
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
  type ReactNode,
  type RefObject,
  type SubmitEvent,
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
  { value: 'all', en: 'All sources', zh: '全部来源' },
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
}: Readonly<{
  t: Translate;
  templates: StudioTemplate[];
  onHide: () => void;
  onChoose: (template: StudioTemplate) => void;
  onBrowse: () => void;
  pending: boolean;
}>) {
  const todo = templates.find((template) => template.id === 'todo')!;
  const portfolio = templates.find((template) => template.id === 'portfolio')!;
  const subtitle = t({ en: 'Document template', zh: '文档模板' });
  return (
    <section className={styles.shelf}>
      <div className={styles.shelfHeading}>
        <h2>{t({ en: 'Start from a template', zh: '从模板开始' })}</h2>
        <IconButton compact label={t({ en: 'Hide templates', zh: '收起模板' })} onClick={onHide}>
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
            <ListIcon size={22} />
          </span>
          <span className={styles.templateText}>
            {todo.title}
            <small>{subtitle}</small>
          </span>
        </HeroButton>
        <HeroButton
          variant="ghost"
          type="button"
          isDisabled={pending}
          onPress={() => onChoose(portfolio)}
        >
          <span className={styles.art} aria-hidden>
            <FilePresentationIcon size={22} />
          </span>
          <span className={styles.templateText}>
            {portfolio.title}
            <small>{t({ en: 'Slides template', zh: '幻灯片模板' })}</small>
          </span>
        </HeroButton>
        <HeroButton variant="ghost" type="button" onPress={onBrowse}>
          <span className={styles.art} aria-hidden>
            <MoreAppsIcon size={22} />
          </span>
          <span className={styles.templateText}>
            {t({ en: 'Browse all templates', zh: '浏览所有模板' })}
          </span>
        </HeroButton>
      </div>
    </section>
  );
}

function LibraryFirstUse({
  t,
  pending,
  onFiles,
}: Readonly<{
  t: Translate;
  pending: boolean;
  onFiles: (files: File[]) => void;
}>) {
  return (
    <section className={styles.firstUse} aria-labelledby="library-first-use-title">
      <h2 id="library-first-use-title" className={styles.firstUseTitle}>
        {t({ en: 'Your library is ready', zh: '你的资料空间已就绪' })}
      </h2>
      <p className={styles.firstUseDesc}>
        {t({
          en: 'Upload files, or add attachments in a conversation.',
          zh: '上传文件，或在对话中添加附件。',
        })}
      </p>
      <FilePicker multiple onChange={onFiles}>
        {(props) => (
          <Button {...props} className={styles.firstUseUpload} size="lg" isPending={pending}>
            {pending ? <HeroSpinner size="sm" color="current" /> : null}
            {t({ en: 'Upload files', zh: '上传文件' })}
          </Button>
        )}
      </FilePicker>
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
}: Readonly<{
  checked: boolean;
  children: ReactNode;
  rightSection?: ReactNode;
  onClick?: () => void;
}>) {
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
}: Readonly<{
  entry: LibraryEntry;
  t: Translate;
  onPreview: (origin?: HTMLElement) => void;
  onRename: () => void;
  onShare?: () => void;
  onImportCopy?: () => void;
  onDelete: () => void;
}>) {
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <Menu position="bottom-end" offset={8}>
      <Menu.Target>
        <IconButton
          ref={trigger}
          compact
          label={`${entry.name}: ${t({ en: 'Item actions', zh: '条目操作' })}`}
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
}: Readonly<{
  label: string;
  view: ViewMode;
  count?: number;
  append?: boolean;
}>) {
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

function EntryIcon({ entry }: Readonly<{ entry: LibraryEntry }>) {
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
  let Glyph = Icon;
  if (kind === 'presentation') Glyph = FilePresentationIcon;
  else if (kind === 'video') Glyph = VideoIcon;
  return <Glyph aria-hidden className={styles.glyph} data-kind={kind} />;
}

export { ignoreViewOnlySearch as shouldRevalidate } from '../../lib/routeWarmup';

export function clientLoader({ request }: { request: Request }) {
  return warmRoute(request, (client) =>
    client.infiniteQuery(libraryQueryOptions()).catch(() => undefined),
  );
}

export default function LibraryPage() {
  const account = useAccount();
  return <LibraryScreen key={account.data?.id} />;
}

function entryDetail(entry: LibraryEntry): string {
  if (entry.source === 'file') return formatBytes(entry.size);
  if (entry.version) return `v${entry.version}`;
  return '';
}

function hasActiveFilters(tab: Category, dateFilter: LibraryDateFilter): boolean {
  return tab !== 'all' || dateFilter !== 'any';
}

function isSearchCollapsed(
  mobile: boolean | undefined,
  mobileSearchOpen: boolean,
  query: string,
): boolean {
  return Boolean(mobile) && !mobileSearchOpen && !query;
}

function shouldShowTemplates(
  mobile: boolean | undefined,
  templatesVisible: boolean,
  query: string,
  scope: LibrarySource | 'all',
  filtersActive: boolean,
): boolean {
  return Boolean(!mobile && templatesVisible && !query.trim() && scope === 'all' && !filtersActive);
}

function areAllVisibleSelected(
  visibleEntries: LibraryEntry[],
  selection: ReadonlySet<string>,
): boolean {
  return visibleEntries.length > 0 && visibleEntries.every((entry) => selection.has(entry.key));
}

function LibrarySearchControl({
  t,
  collapsed,
  searchTrigger,
  searchInput,
  label,
  mobile,
  mobileSearchOpen,
  query,
  onQueryChange,
  onOpenSearch,
  onCloseMobileSearch,
}: Readonly<{
  t: Translate;
  collapsed: boolean;
  searchTrigger: RefObject<HTMLButtonElement | null>;
  searchInput: RefObject<HTMLInputElement | null>;
  label: string;
  mobile: boolean | undefined;
  mobileSearchOpen: boolean;
  query: string;
  onQueryChange: (value: string) => void;
  onOpenSearch: () => void;
  onCloseMobileSearch: () => void;
}>) {
  if (collapsed) {
    return (
      <IconButton ref={searchTrigger} label={label} onClick={onOpenSearch}>
        <SearchIcon size={19} />
      </IconButton>
    );
  }
  let trailing: ReactNode;
  if (mobile && mobileSearchOpen && !query) {
    trailing = (
      <IconButton compact label={t({ en: 'Close search', zh: '关闭搜索' })} onClick={onCloseMobileSearch}>
        <XmarkIcon size={16} />
      </IconButton>
    );
  }
  return (
    <DirectorySearch
      inputRef={searchInput}
      className={`${directory.headerSearch} ${styles.search}`}
      label={label}
      inputProps={{
        placeholder: t({ en: 'Search by name', zh: '按名称搜索' }),
        onKeyDown: (event) => {
          if (event.key === 'Escape' && mobile && mobileSearchOpen && !query) {
            event.stopPropagation();
            onCloseMobileSearch();
          }
        },
      }}
      trailing={trailing}
      value={query}
      onChange={onQueryChange}
    />
  );
}

function LibraryCreateControl({
  t,
  createLabel,
  browseLabel,
  onFiles,
  uploadPending,
  createBusy,
  createIntent,
  menuOpen,
  onMenuOpenChange,
  quickDraft,
  onEditQuickDocument,
  onCreateDocx,
  onCreateMarkdown,
  onCreateChecklist,
  onCreateSlides,
  onBrowse,
  templatesVisible,
  onShowTemplates,
}: Readonly<{
  t: Translate;
  createLabel: string;
  browseLabel: string;
  onFiles: (files: File[]) => void;
  uploadPending: boolean;
  createBusy: boolean;
  createIntent: ReturnType<typeof useCreateIntent>;
  menuOpen: boolean;
  onMenuOpenChange: (opened: boolean) => void;
  quickDraft: FileDraft | null;
  onEditQuickDocument: () => void;
  onCreateDocx: () => void;
  onCreateMarkdown: () => void;
  onCreateChecklist: () => void;
  onCreateSlides: () => void;
  onBrowse: () => void;
  templatesVisible: boolean;
  onShowTemplates: () => void;
}>) {
  return (
    <FilePicker multiple onChange={onFiles}>
      {(fileProps) => (
        <>
          <IconButton
            {...fileProps}
            label={t({ en: 'Upload', zh: '上传' })}
            isDisabled={uploadPending}
          >
            <UploadIcon size={18} />
          </IconButton>
          <Menu
            position="bottom-end"
            opened={createIntent.requested || menuOpen}
            onChange={(opened) => {
              onMenuOpenChange(opened);
              if (!opened) createIntent.clear();
            }}
          >
            <Menu.Target>
              <HeroButton
                variant="secondary"
                className={styles.createButton}
                aria-label={createLabel}
                isPending={createBusy}
              >
                {createBusy ? <HeroSpinner size="sm" color="current" /> : null}
                <PlusIcon size={17} />
                <span className={styles.createLabel}>{createLabel}</span>
              </HeroButton>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item leftSection={<FileTextIcon size={18} />} onClick={onCreateDocx}>
                {t({ en: 'Word document (.docx)', zh: 'Word 文档 (.docx)' })}
              </Menu.Item>
              <Menu.Item leftSection={<FileTextIcon size={18} />} onClick={onCreateMarkdown}>
                {t({ en: 'Markdown note', zh: 'Markdown 笔记' })}
              </Menu.Item>
              <Menu.Item leftSection={<FileTextIcon size={18} />} onClick={onEditQuickDocument}>
                {quickDraft
                  ? t({ en: 'Resume draft', zh: '继续草稿' })
                  : t({ en: 'New document', zh: '新建文档' })}
              </Menu.Item>
              <Menu.Item leftSection={<FileTextIcon size={18} />} onClick={onCreateChecklist}>
                {t({ en: 'New checklist', zh: '新建清单' })}
              </Menu.Item>
              <Menu.Item
                leftSection={<FilePresentationIcon size={18} />}
                onClick={onCreateSlides}
              >
                {t({ en: 'PowerPoint (.pptx)', zh: 'PowerPoint (.pptx)' })}
              </Menu.Item>
              <Menu.Item leftSection={<MoreAppsIcon size={18} />} onClick={onBrowse}>
                {browseLabel}
              </Menu.Item>
              {!templatesVisible && (
                <Menu.Item onClick={onShowTemplates}>
                  {t({ en: 'Show templates', zh: '显示模板' })}
                </Menu.Item>
              )}
            </Menu.Dropdown>
          </Menu>
        </>
      )}
    </FilePicker>
  );
}

function LibraryHeader({
  t,
  searchCollapsed,
  searchTrigger,
  searchInput,
  searchLabel,
  mobile,
  mobileSearchOpen,
  query,
  onQueryChange,
  onOpenSearch,
  onCloseMobileSearch,
  onFiles,
  uploadPending,
  createLabel,
  browseLabel,
  createBusy,
  createIntent,
  createMenuOpen,
  onMenuOpenChange,
  quickDraft,
  onEditQuickDocument,
  onCreateDocx,
  onCreateMarkdown,
  onCreateChecklist,
  onCreateSlides,
  onBrowse,
  templatesVisible,
  onShowTemplates,
}: Readonly<{
  t: Translate;
  searchCollapsed: boolean;
  searchTrigger: RefObject<HTMLButtonElement | null>;
  searchInput: RefObject<HTMLInputElement | null>;
  searchLabel: string;
  mobile: boolean | undefined;
  mobileSearchOpen: boolean;
  query: string;
  onQueryChange: (value: string) => void;
  onOpenSearch: () => void;
  onCloseMobileSearch: () => void;
  onFiles: (files: File[]) => void;
  uploadPending: boolean;
  createLabel: string;
  browseLabel: string;
  createBusy: boolean;
  createIntent: ReturnType<typeof useCreateIntent>;
  createMenuOpen: boolean;
  onMenuOpenChange: (opened: boolean) => void;
  quickDraft: FileDraft | null;
  onEditQuickDocument: () => void;
  onCreateDocx: () => void;
  onCreateMarkdown: () => void;
  onCreateChecklist: () => void;
  onCreateSlides: () => void;
  onBrowse: () => void;
  templatesVisible: boolean;
  onShowTemplates: () => void;
}>) {
  return (
    <header className={`${directory.header} ${styles.header}`}>
      <h1 className={directory.title}>{t({ en: 'Library', zh: '资料空间' })}</h1>
      <LibrarySearchControl
        t={t}
        collapsed={searchCollapsed}
        searchTrigger={searchTrigger}
        searchInput={searchInput}
        label={searchLabel}
        mobile={mobile}
        mobileSearchOpen={mobileSearchOpen}
        query={query}
        onQueryChange={onQueryChange}
        onOpenSearch={onOpenSearch}
        onCloseMobileSearch={onCloseMobileSearch}
      />
      <LibraryCreateControl
        t={t}
        createLabel={createLabel}
        browseLabel={browseLabel}
        onFiles={onFiles}
        uploadPending={uploadPending}
        createBusy={createBusy}
        createIntent={createIntent}
        menuOpen={createMenuOpen}
        onMenuOpenChange={onMenuOpenChange}
        quickDraft={quickDraft}
        onEditQuickDocument={onEditQuickDocument}
        onCreateDocx={onCreateDocx}
        onCreateMarkdown={onCreateMarkdown}
        onCreateChecklist={onCreateChecklist}
        onCreateSlides={onCreateSlides}
        onBrowse={onBrowse}
        templatesVisible={templatesVisible}
        onShowTemplates={onShowTemplates}
      />
    </header>
  );
}

function LibraryFilterMenu({
  mobile,
  view,
  onViewChange,
  filtersActive,
  tab,
  onTabChange,
  dateFilter,
  onDateFilterChange,
  t,
}: Readonly<{
  mobile: boolean | undefined;
  view: ViewMode;
  onViewChange: (view: ViewMode) => void;
  filtersActive: boolean;
  tab: Category;
  onTabChange: (tab: Category) => void;
  dateFilter: LibraryDateFilter;
  onDateFilterChange: (filter: LibraryDateFilter) => void;
  t: Translate;
}>) {
  return (
    <Menu position="bottom-end" width={164} offset={6}>
      <Menu.Target>
        <IconButton
          label={t({ en: 'Filter library', zh: '筛选资料空间' })}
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
            onClick={() => onTabChange(option.value)}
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
            onClick={() => onDateFilterChange(option.value)}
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
              onClick={() => onViewChange('grid')}
            >
              {t({ en: 'Grid', zh: '网格' })}
            </MenuRadioItem>
            <MenuRadioItem
              checked={view === 'list'}
              rightSection={view === 'list' && <CheckIcon size={16} />}
              onClick={() => onViewChange('list')}
            >
              {t({ en: 'List', zh: '列表' })}
            </MenuRadioItem>
          </>
        )}
      </Menu.Dropdown>
    </Menu>
  );
}

function LibraryActiveFilters({
  mobile,
  tab,
  dateFilter,
  onTabChange,
  onDateFilterChange,
  t,
}: Readonly<{
  mobile: boolean | undefined;
  tab: Category;
  dateFilter: LibraryDateFilter;
  onTabChange: (tab: Category) => void;
  onDateFilterChange: (filter: LibraryDateFilter) => void;
  t: Translate;
}>) {
  const tabInTabs = TABS.some((item) => item.value === tab);
  const showTabChip = tab !== 'all' && (mobile || !tabInTabs);
  const showBar = dateFilter !== 'any' || (mobile && tab !== 'all') || !tabInTabs;
  if (!showBar) return null;
  let tabLabel = '';
  if (showTabChip) {
    const option = TYPE_FILTERS.find((item) => item.value === tab);
    if (option) tabLabel = t(option);
  }
  let dateLabel = '';
  if (dateFilter !== 'any') {
    const option = DATE_FILTERS.find((item) => item.value === dateFilter);
    if (option) dateLabel = t(option);
  }
  return (
    <div className="flex items-center flex-wrap" style={{ gap: '0.5rem' }}>
      {showTabChip && (
        <HeroButton variant="secondary" size="sm" onPress={() => onTabChange('all')}>
          {tabLabel} <XmarkIcon size={14} />
        </HeroButton>
      )}
      {dateFilter !== 'any' && (
        <HeroButton variant="secondary" size="sm" onPress={() => onDateFilterChange('any')}>
          {dateLabel} <XmarkIcon size={14} />
        </HeroButton>
      )}
    </div>
  );
}

function LibraryToolbar({
  t,
  scope,
  onScopeChange,
  tab,
  onTabChange,
  mobile,
  view,
  onViewChange,
  filtersActive,
  dateFilter,
  onDateFilterChange,
}: Readonly<{
  t: Translate;
  scope: LibrarySource | 'all';
  onScopeChange: (scope: LibrarySource | 'all') => void;
  tab: Category;
  onTabChange: (tab: Category) => void;
  mobile: boolean | undefined;
  view: ViewMode;
  onViewChange: (view: ViewMode) => void;
  filtersActive: boolean;
  dateFilter: LibraryDateFilter;
  onDateFilterChange: (filter: LibraryDateFilter) => void;
}>) {
  return (
    <>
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
                onClick={() => onScopeChange(item.value)}
                rightSection={scope === item.value && <CheckIcon size={16} />}
              >
                {t(item)}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
        <ToggleButtonGroup
          selectionMode="single"
          disallowEmptySelection
          isDetached
          selectedKeys={[tab]}
          onSelectionChange={(keys) => {
            const next = keys.values().next().value;
            if (typeof next === 'string') onTabChange(next as Category);
          }}
          aria-label={t({ en: 'Library filter', zh: '资料空间筛选' })}
          className={styles.tabs}
        >
          {TABS.map((option) => (
            <ToggleButton key={option.value} id={option.value}>
              {t(option)}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        <fieldset
          className={styles.layout}
          aria-label={t({ en: 'Library layout', zh: '资料空间布局' })}
        >
          <LibraryFilterMenu
            mobile={mobile}
            view={view}
            onViewChange={onViewChange}
            filtersActive={filtersActive}
            tab={tab}
            onTabChange={onTabChange}
            dateFilter={dateFilter}
            onDateFilterChange={onDateFilterChange}
            t={t}
          />
          {!mobile && (
            <>
              <span className={styles.rule} />
              <IconButton
                label={t({ en: 'Grid', zh: '网格' })}
                aria-pressed={view === 'grid'}
                onClick={() => onViewChange('grid')}
              >
                <MoreAppsIcon size={21} />
              </IconButton>
              <IconButton
                label={t({ en: 'List', zh: '列表' })}
                aria-pressed={view === 'list'}
                onClick={() => onViewChange('list')}
              >
                <ListIcon size={20} />
              </IconButton>
            </>
          )}
        </fieldset>
      </div>
      <LibraryActiveFilters
        mobile={mobile}
        tab={tab}
        dateFilter={dateFilter}
        onTabChange={onTabChange}
        onDateFilterChange={onDateFilterChange}
        t={t}
      />
    </>
  );
}

function LibraryEntryRow({
  entry,
  t,
  owner,
  selected,
  dataUpdatedAt,
  isStudioPending,
  onToggleSelection,
  onOpen,
  onRename,
  onShare,
  onImportCopy,
  onDelete,
}: Readonly<{
  entry: LibraryEntry;
  t: Translate;
  owner: string;
  selected: boolean;
  dataUpdatedAt: number;
  isStudioPending: boolean;
  onToggleSelection: (key: string) => void;
  onOpen: (entry: LibraryEntry, origin?: HTMLElement) => void;
  onRename: (entry: LibraryEntry) => void;
  onShare: (entry: LibraryEntry) => void;
  onImportCopy: (entry: LibraryEntry) => void;
  onDelete: (entry: LibraryEntry) => void;
}>) {
  const kind = categoryOf(entry);
  const typeLabel = TYPE_FILTERS.find((item) => item.value === kind);
  const type = typeLabel && kind !== 'other' ? t(typeLabel) : entryTypeLabel(entry, t);
  const date = recency(entry, t, dataUpdatedAt);
  const detail = entryDetail(entry);
  const shareable = entry.source === 'artifact' && !isStudioType(entry.kind);
  const copyable =
    !isStudioPending &&
    entry.source === 'file' &&
    ['pptx', 'docx', 'md', 'markdown'].includes(fileExtension(entry.name));
  return (
    <tr data-selected={selected || undefined}>
      <td>
        <div className={styles.entry}>
          <div className={styles.check}>
            <Checkbox
              aria-label={t({
                en: `Select ${entry.name}`,
                zh: `选择 ${entry.name}`,
              })}
              checked={selected}
              onChange={() => onToggleSelection(entry.key)}
            />
          </div>
          <HeroButton
            variant="ghost"
            className={styles.preview}
            data-library-entry
            onPress={(event) =>
              onOpen(entry, event.target instanceof HTMLElement ? event.target : undefined)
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
          onPreview={(origin) => onOpen(entry, origin)}
          onRename={() => onRename(entry)}
          onShare={shareable ? () => onShare(entry) : undefined}
          onImportCopy={copyable ? () => onImportCopy(entry) : undefined}
          onDelete={() => onDelete(entry)}
        />
      </td>
    </tr>
  );
}

function LibraryEntriesBody({
  t,
  view,
  searching,
  pending,
  isLoadingError,
  error,
  onRetry,
  keyword,
  entriesCount,
  visibleEntries,
  hasNextPage,
  onClearFilters,
  dataUpdatedAt,
  selection,
  hasSelection,
  owner,
  isStudioPending,
  showTemplates,
  templateShelf,
  firstUsePending,
  onFiles,
  onToggleSelection,
  onOpen,
  onRename,
  onShare,
  onImportCopy,
  onDelete,
}: Readonly<{
  t: Translate;
  view: ViewMode;
  searching: boolean;
  pending: boolean;
  isLoadingError: boolean;
  error: unknown;
  onRetry: () => void;
  keyword: string;
  entriesCount: number;
  visibleEntries: LibraryEntry[];
  hasNextPage: boolean;
  onClearFilters: () => void;
  dataUpdatedAt: number;
  selection: ReadonlySet<string>;
  hasSelection: boolean;
  owner: string;
  isStudioPending: boolean;
  showTemplates: boolean;
  templateShelf: ReactNode;
  firstUsePending: boolean;
  onFiles: (files: File[]) => void;
  onToggleSelection: (key: string) => void;
  onOpen: (entry: LibraryEntry, origin?: HTMLElement) => void;
  onRename: (entry: LibraryEntry) => void;
  onShare: (entry: LibraryEntry) => void;
  onImportCopy: (entry: LibraryEntry) => void;
  onDelete: (entry: LibraryEntry) => void;
}>) {
  if (searching || pending) {
    return (
      <FileRowsSkeleton
        view={view}
        label={t({ en: 'Loading library items', zh: '正在加载资料' })}
      />
    );
  }
  if (isLoadingError) {
    return (
      <Alert
        color="red"
        icon={<AlertIcon size={18} />}
        title={t({ en: 'Could not load the library', zh: '无法加载资料空间' })}
      >
        <div className="flex flex-col" style={{ gap: '0.5rem', alignItems: 'flex-start' }}>
          <Typography.Paragraph size="sm">{readableError(error, t)}</Typography.Paragraph>
          <HeroButton variant="secondary" size="sm" onPress={onRetry}>
            {t({ en: 'Retry', zh: '重试' })}
          </HeroButton>
        </div>
      </Alert>
    );
  }
  if (!keyword && entriesCount === 0) {
    return (
      <>
        <LibraryFirstUse t={t} pending={firstUsePending} onFiles={onFiles} />
        {showTemplates && templateShelf}
      </>
    );
  }
  if (visibleEntries.length === 0) {
    let title: string;
    let description: string;
    if (hasNextPage) {
      title = t({ en: 'No matches on the displayed pages', zh: '已显示的结果中没有匹配项' });
      description = t({
        en: 'Load more results or adjust the filters.',
        zh: '加载更多结果，或调整筛选条件。',
      });
    } else {
      title = t({ en: 'No matching items', zh: '没有匹配的内容' });
      description = t({
        en: 'Try a different search or switch back to all items.',
        zh: '请尝试其他关键词，或切换回全部内容。',
      });
    }
    return (
      <DirectoryEmpty
        icon={<SearchIcon size={24} />}
        title={title}
        description={description}
        action={
          <HeroButton variant="secondary" onPress={onClearFilters}>
            {t({ en: 'Clear filters', zh: '清除筛选' })}
          </HeroButton>
        }
      />
    );
  }
  return (
    <table
      className={styles.entries}
      data-view={view}
      data-selecting={hasSelection || undefined}
      aria-label={t({ en: 'Library items', zh: '资料列表' })}
    >
      <tbody>
        {visibleEntries.map((entry) => (
          <LibraryEntryRow
            key={entry.key}
            entry={entry}
            t={t}
            owner={owner}
            selected={selection.has(entry.key)}
            dataUpdatedAt={dataUpdatedAt}
            isStudioPending={isStudioPending}
            onToggleSelection={onToggleSelection}
            onOpen={onOpen}
            onRename={onRename}
            onShare={onShare}
            onImportCopy={onImportCopy}
            onDelete={onDelete}
          />
        ))}
      </tbody>
    </table>
  );
}

function BrowseTemplatesModal({
  opened,
  onClose,
  browseLabel,
  templates,
  structuredTemplates,
  pending,
  onStartTemplate,
  onEditTemplate,
}: Readonly<{
  opened: boolean;
  onClose: () => void;
  browseLabel: string;
  templates: Template[];
  structuredTemplates: StudioTemplate[];
  pending: boolean;
  onStartTemplate: (template: StudioTemplate) => void;
  onEditTemplate: (template: FileDraft) => void;
}>) {
  return (
    <Modal opened={opened} onClose={onClose} centered title={browseLabel}>
      {structuredTemplates.map((template) => (
        <HeroButton
          variant="ghost"
          isDisabled={pending}
          key={template.id}
          className={styles.templateOption}
          onClick={() => onStartTemplate(template)}
        >
          <FileTextIcon size={20} />
          {template.title}
          <small>{template.description}</small>
        </HeroButton>
      ))}
      {templates.map((template) => {
        let Icon = FileSpreadsheetIcon;
        if (template.ext === 'md') Icon = FileTextIcon;
        return (
          <HeroButton
            variant="ghost"
            key={template.title}
            className={styles.templateOption}
            onClick={() => onEditTemplate(template)}
          >
            <Icon size={20} />
            {template.title}
            <small>{template.ext.toUpperCase()}</small>
          </HeroButton>
        );
      })}
    </Modal>
  );
}

function FileDraftModal({
  draft,
  createLabel,
  uploadError,
  uploadPending,
  onClose,
  onDiscard,
  onSubmit,
  onDraftChange,
  t,
}: Readonly<{
  draft: FileDraft | null;
  createLabel: string;
  uploadError: ReactNode;
  uploadPending: boolean;
  onClose: () => void;
  onDiscard: () => void;
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void;
  onDraftChange: (draft: FileDraft) => void;
  t: Translate;
}>) {
  const draftHasText = Boolean(draft?.title.trim() || draft?.body.trim());
  return (
    <Modal opened={Boolean(draft)} centered title={createLabel} onClose={onClose}>
      {draft && (
        <form onSubmit={onSubmit}>
          <div className="flex flex-col" style={{ gap: '1rem' }}>
            <TextInput
              label={t({ en: 'File name', zh: '文件名' })}
              value={draft.title}
              rightSection={`.${draft.ext}`}
              maxLength={245}
              required
              data-autofocus
              onChange={(event) => onDraftChange({ ...draft, title: event.currentTarget.value })}
            />
            <Textarea
              label={draft.ext === 'md' ? 'Markdown' : 'CSV'}
              autosize
              minRows={7}
              maxRows={14}
              value={draft.body}
              required
              onChange={(event) => onDraftChange({ ...draft, body: event.currentTarget.value })}
            />
            {uploadError}
            <div
              className="flex items-center flex-wrap gap-4"
              style={{ justifyContent: 'flex-end' }}
            >
              {draft.quick && draftHasText && (
                <Button
                  type="button"
                  variant="ghost"
                  isDisabled={uploadPending}
                  onClick={onDiscard}
                  render={(attributes) => (
                    <button
                      {...attributes}
                      type="button"
                      title={t({ en: 'Clear this unsaved draft', zh: '清除这份未保存的草稿' })}
                    />
                  )}
                >
                  {t({ en: 'Discard draft', zh: '丢弃草稿' })}
                </Button>
              )}
              <HeroButton
                type="submit"
                isPending={uploadPending}
                isDisabled={!draft.title.trim() || !draft.body.trim()}
              >
                {uploadPending ? <HeroSpinner size="sm" color="current" /> : null}
                {t({ en: 'Save to library', zh: '保存到资料空间' })}
              </HeroButton>
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
}

function RenameEntryModal({
  opened,
  value,
  isError,
  error,
  pending,
  onClose,
  onSubmit,
  onValueChange,
  t,
}: Readonly<{
  opened: boolean;
  value: string;
  isError: boolean;
  error: unknown;
  pending: boolean;
  onClose: () => void;
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void;
  onValueChange: (value: string) => void;
  t: Translate;
}>) {
  return (
    <Modal opened={opened} onClose={onClose} title={t({ en: 'Rename', zh: '重命名' })} centered>
      <form onSubmit={onSubmit}>
        <div className="flex flex-col" style={{ gap: '1rem' }}>
          {isError ? (
            <Alert color="red" icon={<AlertIcon size={18} />}>
              {readableError(error, t)}
            </Alert>
          ) : null}
          <TextInput
            label={t({ en: 'Name', zh: '名称' })}
            value={value}
            maxLength={255}
            required
            data-autofocus
            onChange={(event) => onValueChange(event.currentTarget.value)}
          />
          <div
            className="flex items-center flex-wrap"
            style={{ gap: '0.75rem', justifyContent: 'flex-end' }}
          >
            <HeroButton variant="secondary" type="button" onPress={onClose}>
              {t({ en: 'Cancel', zh: '取消' })}
            </HeroButton>
            <HeroButton type="submit" isPending={pending} isDisabled={!value.trim()}>
              {pending ? <HeroSpinner size="sm" color="current" /> : null}
              {t({ en: 'Save name', zh: '保存名称' })}
            </HeroButton>
          </div>
        </div>
      </form>
    </Modal>
  );
}

function DeleteEntryModal({
  target,
  isError,
  error,
  pending,
  onClose,
  onConfirm,
  t,
}: Readonly<{
  target: LibraryEntry | null;
  isError: boolean;
  error: unknown;
  pending: boolean;
  onClose: () => void;
  onConfirm: () => void;
  t: Translate;
}>) {
  let description: string | null = null;
  if (target) {
    description = t({
      en: `“${target.name}” will be permanently deleted. This cannot be undone.`,
      zh: `“${target.name}”将被永久删除。此操作无法撤销。`,
    });
  }
  return (
    <Modal
      opened={Boolean(target)}
      onClose={onClose}
      title={t({ en: 'Delete this item?', zh: '删除此项目？' })}
      centered
    >
      <div className="flex flex-col" style={{ gap: '1rem' }}>
        <Typography.Paragraph size="sm">{description}</Typography.Paragraph>
        {isError ? (
          <Alert color="red" icon={<AlertIcon size={18} />}>
            {readableError(error, t)}
          </Alert>
        ) : null}
        <div
          className="flex items-center flex-wrap"
          style={{ gap: '0.75rem', justifyContent: 'flex-end' }}
        >
          <HeroButton variant="secondary" onPress={onClose}>
            {t({ en: 'Cancel', zh: '取消' })}
          </HeroButton>
          <HeroButton variant="danger" isPending={pending} onPress={onConfirm}>
            {pending ? <HeroSpinner size="sm" color="current" /> : null}
            {t({ en: 'Delete', zh: '删除' })}
          </HeroButton>
        </div>
      </div>
    </Modal>
  );
}

function BulkDeleteModal({
  opened,
  selectedEntries,
  isError,
  error,
  pending,
  onClose,
  onConfirm,
  t,
}: Readonly<{
  opened: boolean;
  selectedEntries: LibraryEntry[];
  isError: boolean;
  error: unknown;
  pending: boolean;
  onClose: () => void;
  onConfirm: () => void;
  t: Translate;
}>) {
  const count = selectedEntries.length;
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t({ en: 'Delete selected items?', zh: '删除所选项目？' })}
      centered
    >
      <div className="flex flex-col" style={{ gap: '1rem' }}>
        <Typography.Paragraph size="sm">
          {t({
            en: `${count} item${count === 1 ? '' : 's'} will be permanently deleted. This cannot be undone.`,
            zh: `${count} 个项目将被永久删除。此操作无法撤销。`,
          })}
        </Typography.Paragraph>
        <div className="flex flex-col" style={{ gap: '0.5rem' }}>
          {selectedEntries.slice(0, 3).map((entry) => (
            <Typography.Paragraph size="sm" truncate key={entry.key}>
              {entry.name}
            </Typography.Paragraph>
          ))}
          {count > 3 && (
            <Typography.Paragraph size="sm" color="muted">
              {t({ en: `And ${count - 3} more`, zh: `另有 ${count - 3} 项` })}
            </Typography.Paragraph>
          )}
        </div>
        {isError ? (
          <Alert color="red" icon={<AlertIcon size={18} />}>
            {readableError(error, t)}
          </Alert>
        ) : null}
        <div
          className="flex items-center flex-wrap"
          style={{ gap: '0.75rem', justifyContent: 'flex-end' }}
        >
          <HeroButton variant="secondary" onPress={onClose}>
            {t({ en: 'Cancel', zh: '取消' })}
          </HeroButton>
          <HeroButton
            variant="danger"
            isDisabled={!count}
            isPending={pending}
            onPress={onConfirm}
          >
            {pending ? <HeroSpinner size="sm" color="current" /> : null}
            {t({ en: 'Delete', zh: '删除' })}
          </HeroButton>
        </div>
      </div>
    </Modal>
  );
}

function LibraryPreviewModal({
  target,
  t,
  onClose,
}: Readonly<{
  target: LibraryEntry | null;
  t: Translate;
  onClose: () => void;
}>) {
  if (!target) return null;
  return (
    <Suspense
      fallback={
        <output className={styles.previewLoading}>
          {t({ en: 'Loading preview', zh: '正在加载预览' })}
        </output>
      }
    >
      <FilePreviewModal opened entry={target} t={t} onClose={onClose} />
    </Suspense>
  );
}

function LibrarySelectionBar({
  visibleEntries,
  selection,
  allVisibleSelected,
  selected,
  onToggleSelectAll,
  onClearSelection,
  onBulkDelete,
  t,
}: Readonly<{
  visibleEntries: LibraryEntry[];
  selection: ReadonlySet<string>;
  allVisibleSelected: boolean;
  selected: number;
  onToggleSelectAll: () => void;
  onClearSelection: () => void;
  onBulkDelete: () => void;
  t: Translate;
}>) {
  if (selected === 0) return null;
  return (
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
        onChange={onToggleSelectAll}
      />
      <span className={styles.selectionCount}>
        {t({ en: `${selected} selected`, zh: `已选 ${selected} 项` })}
      </span>
      <HeroButton variant="ghost" size="sm" onPress={onClearSelection}>
        {t({ en: 'Clear', zh: '清除' })}
      </HeroButton>
      <HeroButton variant="danger-soft" size="sm" onPress={onBulkDelete}>
        {t({ en: 'Delete', zh: '删除' })}
      </HeroButton>
    </div>
  );
}

function LibraryRefetchAlert({
  isError,
  isFetching,
  onRetry,
  t,
}: Readonly<{
  isError: boolean;
  isFetching: boolean;
  onRetry: () => void;
  t: Translate;
}>) {
  if (!isError) return null;
  return (
    <Alert
      color="red"
      icon={<AlertIcon size={18} />}
      role="alert"
      title={t({ en: 'Could not refresh the library', zh: '无法刷新资料空间' })}
    >
      <HeroButton variant="secondary" size="sm" isPending={isFetching} onPress={onRetry}>
        {isFetching ? <HeroSpinner size="sm" color="current" /> : null}
        {t({ en: 'Retry refresh', zh: '重试刷新' })}
      </HeroButton>
    </Alert>
  );
}

function LibraryLoadMore({
  t,
  view,
  searching,
  hasNextPage,
  isFetching,
  isFetchingNextPage,
  isFetchNextPageError,
  onFetchNextPage,
}: Readonly<{
  t: Translate;
  view: ViewMode;
  searching: boolean;
  hasNextPage: boolean;
  isFetching: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  onFetchNextPage: () => void;
}>) {
  const showButton = !searching && hasNextPage;
  return (
    <>
      {isFetchingNextPage && (
        <FileRowsSkeleton
          view={view}
          count={2}
          append
          label={t({ en: 'Loading more items', zh: '正在加载更多资料' })}
        />
      )}
      {isFetchNextPageError && (
        <Alert color="red" icon={<AlertIcon size={18} />} role="alert">
          {t({ en: 'Could not load more items.', zh: '无法加载更多内容。' })}
        </Alert>
      )}
      {showButton && (
        <div
          className="flex items-center flex-wrap gap-4"
          style={{ marginTop: '1rem', justifyContent: 'center' }}
        >
          <HeroButton variant="secondary" isDisabled={isFetching} onPress={onFetchNextPage}>
            {isFetchNextPageError
              ? t({ en: 'Retry loading more', zh: '重试加载更多' })
              : t({ en: 'Load more', zh: '加载更多' })}
          </HeroButton>
        </div>
      )}
    </>
  );
}

function LibraryShareModal({
  target,
  onClose,
}: Readonly<{ target: LibraryEntry | null; onClose: () => void }>) {
  return target ? <ArtifactShare entry={target} onClose={onClose} /> : null;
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
    mutationFn: async (files: File[]) => {
      // Refresh only after every transfer settles, even if a sibling failed
      // early. Otherwise a late successful upload is absent from the list.
      const results = await Promise.allSettled(files.map((file) => uploadFile(file)));
      return results.map((result) => {
        if (result.status === 'rejected') throw result.reason;
        return result.value;
      });
    },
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

  const filtersActive = hasActiveFilters(tab, dateFilter);
  const searchCollapsed = isSearchCollapsed(mobile, mobileSearchOpen, query);
  const showTemplates = shouldShowTemplates(
    mobile,
    templatesVisible,
    query,
    scope,
    filtersActive,
  );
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
  const allVisibleSelected = areAllVisibleSelected(visibleEntries, selection);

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

  function createFile(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft?.title.trim() || !draft.body.trim()) return;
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

  function submitRename(event: SubmitEvent<HTMLFormElement>) {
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

  const createDocx = () =>
    createOffice.mutate({ kind: 'docx', title: t({ en: 'Untitled document', zh: '未命名文档' }) });
  const createMarkdown = () =>
    createProject.mutate({
      kind: 'writing',
      title: t({ en: 'Untitled note', zh: '未命名笔记' }),
      body: '',
    });
  const createChecklist = () =>
    createProject.mutate({
      kind: 'checklist',
      title: t({ en: 'Untitled checklist', zh: '未命名清单' }),
      sections: [
        { id: crypto.randomUUID(), title: t({ en: 'Today', zh: '今天' }), items: [] },
      ],
    });
  const createSlides = () =>
    createOffice.mutate({ kind: 'pptx', title: t({ en: 'Untitled slides', zh: '未命名幻灯片' }) });

  return (
    <div className={`${directory.page} ${styles.page}`} data-phone-directory>
      <div className="flex flex-col" style={{ gap: 0 }}>
        <LibraryHeader
          t={t}
          searchCollapsed={searchCollapsed}
          searchTrigger={searchTrigger}
          searchInput={searchInput}
          searchLabel={searchLabel}
          mobile={mobile}
          mobileSearchOpen={mobileSearchOpen}
          query={query}
          onQueryChange={(value) => {
            setQuery(value);
            setSelection(new Set());
          }}
          onOpenSearch={() => setMobileSearchOpen(true)}
          onCloseMobileSearch={closeMobileSearch}
          onFiles={handleFiles}
          uploadPending={uploadMutation.isPending}
          createLabel={createLabel}
          browseLabel={browseLabel}
          createBusy={(uploadMutation.isPending && !draft) || isStudioPending}
          createIntent={createIntent}
          createMenuOpen={createMenuOpen}
          onMenuOpenChange={setCreateMenuOpen}
          quickDraft={quickDraft}
          onEditQuickDocument={editQuickDocument}
          onCreateDocx={createDocx}
          onCreateMarkdown={createMarkdown}
          onCreateChecklist={createChecklist}
          onCreateSlides={createSlides}
          onBrowse={() => setBrowseOpen(true)}
          templatesVisible={templatesVisible}
          onShowTemplates={() => setTemplatesVisible(true)}
        />
        <div className={`${directory.phoneSheet} ${styles.body}`}>
          <LibraryPreviewModal target={previewTarget} t={t} onClose={closePreview} />
          {studioError}
          <LibraryToolbar
            t={t}
            scope={scope}
            onScopeChange={setScope}
            tab={tab}
            onTabChange={setTab}
            mobile={mobile}
            view={view}
            onViewChange={setView}
            filtersActive={filtersActive}
            dateFilter={dateFilter}
            onDateFilterChange={setDateFilter}
          />
          {showTemplates && entries.length > 0 && templateShelf}
          <LibrarySelectionBar
            visibleEntries={visibleEntries}
            selection={selection}
            allVisibleSelected={allVisibleSelected}
            selected={selected}
            onToggleSelectAll={toggleSelectAll}
            onClearSelection={() => setSelection(new Set())}
            onBulkDelete={() => setBulkDeleteOpen(true)}
            t={t}
          />
          {!draft && uploadError}
          <LibraryRefetchAlert
            isError={libraryQuery.isRefetchError}
            isFetching={libraryQuery.isFetching}
            onRetry={() => void libraryQuery.refetch()}
            t={t}
          />

          <LibraryEntriesBody
            t={t}
            view={view}
            searching={searching}
            pending={libraryQuery.isPending}
            isLoadingError={libraryQuery.isLoadingError}
            error={libraryQuery.error}
            onRetry={() => void libraryQuery.refetch()}
            keyword={keyword}
            entriesCount={entries.length}
            visibleEntries={visibleEntries}
            hasNextPage={libraryQuery.hasNextPage}
            onClearFilters={clearFilters}
            dataUpdatedAt={libraryQuery.dataUpdatedAt}
            selection={selection}
            hasSelection={selected > 0}
            owner={owner}
            isStudioPending={isStudioPending}
            showTemplates={showTemplates}
            templateShelf={templateShelf}
            firstUsePending={uploadMutation.isPending && !draft}
            onFiles={handleFiles}
            onToggleSelection={toggleSelection}
            onOpen={openEntry}
            onRename={openRename}
            onShare={setShareTarget}
            onImportCopy={(entry) => {
              createProject.reset();
              importCopy.mutate(entry);
            }}
            onDelete={(entry) => {
              deleteMutation.reset();
              setDeleteTarget(entry);
            }}
          />
          <LibraryLoadMore
            t={t}
            view={view}
            searching={searching}
            hasNextPage={libraryQuery.hasNextPage}
            isFetching={libraryQuery.isFetching}
            isFetchingNextPage={libraryQuery.isFetchingNextPage}
            isFetchNextPageError={libraryQuery.isFetchNextPageError}
            onFetchNextPage={() => void libraryQuery.fetchNextPage()}
          />
        </div>
      </div>

      <BrowseTemplatesModal
        opened={browseOpen}
        onClose={() => setBrowseOpen(false)}
        browseLabel={browseLabel}
        templates={templates}
        structuredTemplates={structuredTemplates}
        pending={createProject.isPending}
        onStartTemplate={startTemplate}
        onEditTemplate={editTemplate}
      />
      <FileDraftModal
        draft={draft}
        createLabel={createLabel}
        uploadError={uploadError}
        uploadPending={uploadMutation.isPending}
        onClose={closeFileDraft}
        onDiscard={discardFileDraft}
        onSubmit={createFile}
        onDraftChange={setDraft}
        t={t}
      />
      <RenameEntryModal
        opened={Boolean(renameTarget)}
        value={renameValue}
        isError={renameMutation.isError}
        error={renameMutation.error}
        pending={renameMutation.isPending}
        onClose={closeRename}
        onSubmit={submitRename}
        onValueChange={setRenameValue}
        t={t}
      />
      <DeleteEntryModal
        target={deleteTarget}
        isError={deleteMutation.isError}
        error={deleteMutation.error}
        pending={deleteMutation.isPending}
        onClose={() => {
          deleteMutation.reset();
          setDeleteTarget(null);
        }}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget);
        }}
        t={t}
      />
      <BulkDeleteModal
        opened={bulkDeleteOpen}
        selectedEntries={selectedEntries}
        isError={bulkDeleteMutation.isError}
        error={bulkDeleteMutation.error}
        pending={bulkDeleteMutation.isPending}
        onClose={() => {
          bulkDeleteMutation.reset();
          setBulkDeleteOpen(false);
        }}
        onConfirm={() => bulkDeleteMutation.mutate(selectedEntries)}
        t={t}
      />
      <LibraryShareModal target={shareTarget} onClose={() => setShareTarget(null)} />
    </div>
  );
}
