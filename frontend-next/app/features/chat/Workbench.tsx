import { Button } from '@heroui/react/button';
import { SearchField } from '@heroui/react/search-field';
import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Tabs } from '@heroui/react/tabs';
import { Toolbar } from '@heroui/react/toolbar';
import { Typography } from '@heroui/react/typography';
import { useDebouncedValue, useMediaQuery } from '@mantine/hooks';
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { apiLegacy } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import { ButtonLink } from '../../ui/Button';
import { Drawer } from '../../ui/Drawer';
import { EmptyState } from '../../ui/EmptyState';
import { IconButton } from '../../ui/IconButton';
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CollapseArrowsIcon,
  DownloadIcon,
  ExpandIcon,
  ExternalLinkIcon,
  FileTextIcon,
  GlobeIcon,
  LibraryIcon,
  PaperclipIcon,
  PlusIcon,
  ReloadIcon,
  SearchIcon,
  SidebarIcon,
  XmarkIcon,
} from '../../ui/icons';
import { Spinner } from '../../ui/Spinner';
import { libraryCreateLinks } from '../library/createLinks';
import { libraryQueryOptions } from '../library/api';
import { toArtifactEntry, toFileEntry } from '../library/entries';
import { FilePreviewModal } from '../library/FilePreviewModal';
import { downloadLibraryItem, libraryEditorPath } from '../library/libraryEntryActions';
import { canOpenOriginal } from '../library/preview/download';
import type { LibraryEntry } from '../library/types';
import { inlineFileUrl } from '../library/utils';
import { CONNECTORS_QUERY_KEY, fetchConnectors } from '../plugins/api';
import { dedupeConnectors, hasChatActions, isConnected } from '../plugins/utils';
import { ConnectorIcon, type ComposeConnector } from './ComposerConnectors';
import { filePresentation, type ConversationFile } from './conversationFiles';
import LiveBrowser from './LiveBrowser';
import { PreviewAnnotation, type AnnotationSource } from './PreviewAnnotation';
import { useIncognito } from './incognito';
import styles from './workbench.module.css';
import type { MessageActionHandlers } from './sessionContext';

interface Props {
  close: (restoreFocus?: boolean) => void;
  expanded: boolean;
  setExpanded: (value: boolean) => void;
  outputs: readonly ConversationFile[];
  selected: readonly ComposeConnector[];
  toggle: (app: ComposeConnector) => void;
  attach: (file: LibraryEntry) => Promise<boolean>;
  cite: (text: string, image?: File) => Promise<void>;
  quotePdf?: MessageActionHandlers['quotePdf'];
}

type Page =
  | { kind: 'home' }
  | { kind: 'file'; file: ConversationFile }
  | { kind: 'web'; address: string; search: boolean };
type Tab = { id: number; history: Page[]; index: number; query: string };
const blank = (id: number): Tab => ({ id, history: [{ kind: 'home' }], index: 0, query: '' });

function webUrl(value: string) {
  try {
    const url = new URL(value);
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password) return url.href;
  } catch {
    /* empty-catch: intentional — plain search terms are not URLs */
  }
}

export default function Workbench({
  close,
  expanded,
  setExpanded,
  outputs,
  selected,
  toggle,
  attach,
  cite,
  quotePdf,
}: Props) {
  const t = useLanguage();
  const incognito = useIncognito((state) => state.on);
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const [live, setLive] = useState<{ url: string }>();
  const [browserOpen, selectBrowser] = useState(false);
  const [annotation, setAnnotation] = useState<AnnotationSource>();
  const annotationOrigin = useRef<HTMLElement>(null);
  const next = useRef(1);
  const [tabs, setTabs] = useState([blank(0)]);
  const [active, select] = useState(0);
  const tab = tabs.find((item) => item.id === active) ?? tabs[0]!;
  const page = tab.history[tab.index]!;
  const preview = page.kind === 'file' ? page.file : undefined;
  const entry = preview?.entry;
  const editor = entry && libraryEditorPath(entry);
  const studio = Boolean(editor && entry?.source === 'artifact');
  const exportEntry = useMutation({
    mutationFn: (file: LibraryEntry) => downloadLibraryItem(file, t),
  });
  const attachEntry = useMutation({
    mutationFn: attach,
    onSuccess: (added) => {
      if (added) returnToChat();
    },
  });
  const start = t({ en: 'Files', zh: '文件' });
  const browser = t({ en: 'Browser', zh: '浏览器' });
  const name = t({ en: 'Files, web and plugins', zh: '文件、网页与插件' });
  const closeLabel = t({ en: 'Close workspace', zh: '关闭工作区' });

  function title(item: Page) {
    if (item.kind === 'file') return item.file.entry.name;
    if (item.kind === 'web') return item.search ? item.address : new URL(item.address).hostname;
    return start;
  }
  function update(change: Partial<Tab>) {
    setTabs((list) => list.map((item) => (item.id === tab.id ? { ...item, ...change } : item)));
  }
  function go(destination: Page) {
    const history = [...tab.history.slice(0, tab.index + 1), destination];
    update({ history, index: history.length - 1 });
  }
  function remove() {
    if (tabs.length === 1) {
      update(blank(tab.id));
      return;
    }
    const index = tabs.indexOf(tab);
    const remaining = tabs.filter((item) => item.id !== tab.id);
    setTabs(remaining);
    select(remaining[Math.min(index, remaining.length - 1)]!.id);
  }
  function returnToChat() {
    if (mobile) close(false);
    else setExpanded(false);
  }

  const resize = expanded
    ? t({ en: 'Restore workspace', zh: '还原工作区' })
    : t({ en: 'Expand workspace', zh: '展开工作区' });
  const download = t({ en: 'Download', zh: '下载' });
  const original = t({ en: 'Open original', zh: '打开原文件' });
  const edit = t({ en: 'Edit in new tab', zh: '在新标签页编辑' });
  const back = t({ en: 'Back', zh: '后退' });
  const forward = t({ en: 'Forward', zh: '前进' });
  const addTab = t({ en: 'New workspace tab', zh: '新建工作区标签页' });
  const closeTab = t({ en: 'Close current tab', zh: '关闭当前标签页' });
  function browse(url: string) {
    if (url || live === undefined) setLive({ url });
    selectBrowser(true);
  }
  function annotate(source: AnnotationSource, origin?: Element) {
    const focused = origin?.closest('button') ?? document.activeElement;
    annotationOrigin.current = focused instanceof HTMLElement ? focused : null;
    setAnnotation(source);
  }
  function closeAnnotation() {
    setAnnotation(undefined);
    const origin = annotationOrigin.current;
    annotationOrigin.current = null;
    requestAnimationFrame(() => {
      if (origin?.isConnected) origin.focus({ preventScroll: true });
    });
  }
  const panel = (
    <aside className={styles.panel} aria-label={name}>
      <div
        className={styles.workspaceStage}
        inert={Boolean(annotation)}
        data-covered={Boolean(annotation) || undefined}
      >
        <Tabs
          selectedKey={browserOpen ? 'browser' : tab.id}
          onSelectionChange={(key) => {
            if (key === 'browser') browse('');
            else {
              select(Number(key));
              selectBrowser(false);
            }
          }}
          variant="primary"
          className={styles.workspaceTabs}
        >
          <Tabs.ListContainer className={styles.tabList}>
            {/* Rebase the native indicator on collection changes, not on selection. */}
            <Tabs.List
              key={tabs.map((item) => item.id).join(',')}
              aria-label={t({ en: 'Workspace tabs', zh: '工作区标签页' })}
            >
              {tabs.map((item) => {
                const destination = item.history[item.index]!;
                const label = title(destination);
                const Icon =
                  destination.kind === 'web'
                    ? GlobeIcon
                    : destination.kind === 'file'
                      ? FileTextIcon
                      : LibraryIcon;
                return (
                  <Tabs.Tab id={item.id} key={item.id} className={styles.tab} aria-label={label}>
                    <Icon size={15} aria-hidden />
                    <span title={label}>{label}</span>
                    <Tabs.Indicator />
                  </Tabs.Tab>
                );
              })}
              <Tabs.Tab id="browser" className={styles.tab}>
                <GlobeIcon size={15} aria-hidden />
                <span>{browser}</span>
                <Tabs.Indicator />
              </Tabs.Tab>
            </Tabs.List>
          </Tabs.ListContainer>
          <header className={styles.tabActions}>
            <IconButton
              compact
              label={addTab}
              tooltip={addTab}
              onPress={() => {
                const id = next.current++;
                setTabs((list) => [...list, blank(id)]);
                select(id);
                selectBrowser(false);
              }}
            >
              <PlusIcon size={17} />
            </IconButton>
            {browserOpen ? (
              <IconButton
                compact
                label={t({ en: 'Exit browser', zh: '退出浏览器' })}
                onPress={() => {
                  setLive(undefined);
                  selectBrowser(false);
                }}
              >
                <XmarkIcon size={16} />
              </IconButton>
            ) : (
              (tabs.length > 1 || page.kind !== 'home') && (
                <IconButton compact label={closeTab} tooltip={closeTab} onPress={remove}>
                  <XmarkIcon size={16} />
                </IconButton>
              )
            )}
            <div className={styles.panelActions}>
              {!mobile && (
                <IconButton
                  compact
                  label={resize}
                  tooltip={resize}
                  onPress={() => setExpanded(!expanded)}
                >
                  {expanded ? <CollapseArrowsIcon size={17} /> : <ExpandIcon size={17} />}
                </IconButton>
              )}
              <IconButton compact tooltip={closeLabel} label={closeLabel} onPress={() => close()}>
                <SidebarIcon size={17} />
              </IconButton>
            </div>
          </header>
          <Tabs.Panel id="browser" shouldForceMount className={styles.tabPanel}>
            {live !== undefined && (
              <LiveBrowser
                destination={live}
                annotate={annotate}
                read={(address) => {
                  if (page.kind !== 'web' || page.search || page.address !== address)
                    go({ kind: 'web', address, search: false });
                  selectBrowser(false);
                }}
              />
            )}
          </Tabs.Panel>
          <Tabs.Panel key={tab.id} id={tab.id} className={styles.tabPanel}>
            {tab.history.length > 1 && (
              <Toolbar
                aria-label={t({ en: 'Workspace navigation', zh: '工作区导航' })}
                className={styles.navigation}
              >
                <IconButton
                  compact
                  label={back}
                  tooltip={back}
                  isDisabled={!tab.index}
                  onPress={() => update({ index: tab.index - 1 })}
                >
                  <ChevronLeftIcon size={18} />
                </IconButton>
                <IconButton
                  compact
                  label={forward}
                  tooltip={forward}
                  isDisabled={tab.index === tab.history.length - 1}
                  onPress={() => update({ index: tab.index + 1 })}
                >
                  <ChevronRightIcon size={18} />
                </IconButton>
                <span className={styles.spacer} />
                {entry?.source === 'file' && !preview?.generated && !incognito && (
                  <IconButton
                    compact
                    label={t({ en: 'Attach to chat', zh: '添加到对话' })}
                    tooltip={t({ en: 'Attach to chat', zh: '添加到对话' })}
                    isPending={attachEntry.isPending}
                    onPress={() => attachEntry.mutate(entry)}
                  >
                    <PaperclipIcon size={17} />
                  </IconButton>
                )}
                {entry && canOpenOriginal(entry) && (
                  <ButtonLink
                    size="sm"
                    variant="ghost"
                    isIconOnly
                    href={inlineFileUrl(entry.id)}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={original}
                    title={original}
                  >
                    <ExternalLinkIcon size={17} />
                  </ButtonLink>
                )}
                {entry && (
                  <IconButton
                    compact
                    tooltip={download}
                    label={download}
                    isDisabled={!studio && entry.source === 'artifact' && entry.sourceText == null}
                    isPending={exportEntry.isPending && exportEntry.variables?.key === entry.key}
                    onPress={() => exportEntry.mutate(entry)}
                  >
                    <DownloadIcon size={17} />
                  </IconButton>
                )}
              </Toolbar>
            )}
            <div key={tab.index} className={styles.body} data-file={entry ? '' : undefined}>
              {preview && entry ? (
                <div className={styles.filePage}>
                  {editor && !preview.generated && (
                    <ButtonLink
                      as={Link}
                      to={editor}
                      target="_blank"
                      rel="noopener noreferrer"
                      variant="ghost"
                      size="sm"
                      className={styles.chromeButton}
                    >
                      {edit} <ExternalLinkIcon size={16} aria-hidden />
                    </ButtonLink>
                  )}
                  {!studio && (
                    <FilePreviewModal
                      embedded
                      opened
                      entry={entry}
                      t={t}
                      contained={mobile}
                      generated={preview.generated}
                      onAnnotate={annotate}
                      onQuote={quotePdf ? (page, text) => {
                        if (quotePdf(entry.name, page, text)) returnToChat();
                      } : undefined}
                      onClose={() => update({ index: tab.index - 1 })}
                    />
                  )}
                </div>
              ) : (
                page.kind !== 'file' && (
                  <Directory
                    page={page}
                    go={go}
                    browse={browse}
                    outputs={outputs}
                    selected={selected}
                    toggle={toggle}
                    homeQuery={tab.query}
                    setHomeQuery={(query) => update({ query })}
                    cite={async (text) => {
                      returnToChat();
                      await cite(text);
                    }}
                    returnToChat={returnToChat}
                  />
                )
              )}
            </div>
          </Tabs.Panel>
        </Tabs>
      </div>
      {annotation && (
        <PreviewAnnotation
          source={annotation}
          privateMode={incognito}
          close={closeAnnotation}
          add={async (text, image) => {
            await cite(text, image);
            setAnnotation(undefined);
            returnToChat();
          }}
        />
      )}
    </aside>
  );
  return mobile ? (
    <Drawer
      opened
      onClose={() => close()}
      position="right"
      size="100%"
      padding={0}
      withCloseButton={false}
      closeOnEscape={!annotation}
      classNames={{ body: styles.drawerBody }}
      contentStyle={{ maxWidth: '100%', touchAction: 'pan-y pinch-zoom' }}
      aria-label={name}
    >
      {panel}
    </Drawer>
  ) : (
    panel
  );
}

interface Hit {
  title?: string;
  url: string;
  snippet?: string;
  content?: string;
  truncated?: boolean;
}

function Directory({
  page,
  browse,
  go,
  selected,
  toggle,
  cite,
  returnToChat,
  outputs,
  homeQuery,
  setHomeQuery,
}: Pick<Props, 'selected' | 'toggle' | 'outputs' | 'cite'> & {
  homeQuery: string;
  setHomeQuery: (query: string) => void;
  page: Exclude<Page, { kind: 'file' }>;
  browse: (url: string) => void;
  go: (page: Page) => void;
  returnToChat: () => void;
}) {
  const t = useLanguage();
  const [input, setInput] = useState(page.kind === 'web' ? page.address : '');
  const value = page.kind === 'home' ? homeQuery : input;
  const term = value.trim();
  const fileName =
    /\.(pdf|xlsx?|pptx?|docx?|txt|md|csv|png|jpe?g|json|svg)$/i.test(term) && !term.includes('/');
  const domain = /^[^\s/:]+\.[a-z]{2,}([/?#]|$)/i.test(term);
  const url = fileName ? undefined : webUrl(domain ? 'https://' + term : term);
  const invalid = /^[a-z][\w+.-]*:/i.test(term) && !url;
  const showFiles = page.kind === 'home' && !url && !invalid;
  const keyword = showFiles ? term.normalize('NFC') : '';
  const [debouncedKeyword] = useDebouncedValue(keyword, 200);
  const searching = Boolean(keyword) && keyword !== debouncedKeyword;
  const library = useInfiniteQuery({
    ...libraryQueryOptions(keyword ? debouncedKeyword : undefined),
    enabled: showFiles && !searching,
    retry: false,
  });
  // Results belong to the settled query, not the previous keystroke or page.
  const entries = searching
    ? undefined
    : library.data?.pages.flatMap((batch) => [
        ...batch.files.map((item) => toFileEntry(item, t)),
        ...batch.artifacts.map((item) => toArtifactEntry(item, t)),
      ]);
  const apps = useQuery({
    queryKey: CONNECTORS_QUERY_KEY,
    queryFn: fetchConnectors,
    enabled: page.kind === 'home',
  });
  const connected = dedupeConnectors(apps.data?.connectors ?? [])
    .filter(isConnected)
    .filter(hasChatActions);
  const web = useQuery({
    queryKey: ['workbench', page.kind === 'web' ? page : null],
    enabled: page.kind === 'web' && !!page.address,
    retry: false,
    queryFn: async ({ signal }) => {
      if (page.kind !== 'web') return [];
      const { results } = await apiLegacy<{ results: Hit[] }>(
        page.search ? '/api/web-search' : '/api/fetch-batch',
        {
          method: 'POST',
          signal,
          body: JSON.stringify(
            page.search ? { query: page.address, count: 8 } : { urls: [page.address] },
          ),
        },
      );
      return results;
    },
  });
  const placeholder = t({ en: 'Search files or enter URL', zh: '搜索文件或输入 URL' });
  const retry = t({ en: 'Retry', zh: '重试' });
  const article = web.data?.[0];
  const emptyStart =
    showFiles &&
    !term &&
    !outputs.length &&
    library.isSuccess &&
    !library.hasNextPage &&
    entries?.length === 0;
  return (
    <div className={styles.directory} data-start={emptyStart || undefined}>
      <form
        className={styles.search}
        onSubmit={(event) => {
          event.preventDefault();
          if (!invalid && term) go({ kind: 'web', address: url || term, search: !url });
        }}
      >
        <SearchField
          aria-label={placeholder}
          value={value}
          onChange={page.kind === 'home' ? setHomeQuery : setInput}
          isInvalid={invalid}
          variant="secondary"
          className="min-w-0 flex-1"
        >
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input placeholder={placeholder} autoComplete="off" />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
        {term && (
          <Button type="submit" variant="secondary" isDisabled={invalid}>
            {url ? t({ en: 'Go', zh: '访问' }) : t({ en: 'Search web', zh: '搜网页' })}
          </Button>
        )}
      </form>
      {page.kind === 'home' && !term && (
        <section className={styles.section}>
          <h2 className={styles.heading}>{t({ en: 'Quick actions', zh: '快捷操作' })}</h2>
          <div className={styles.launchers}>
            {libraryCreateLinks.map(({ to, Icon, label }) => (
              <ButtonLink
                key={to}
                as={Link}
                to={to}
                variant="secondary"
                fullWidth
                className={styles.launcher}
              >
                <Icon size={18} aria-hidden />
                {t(label)}
              </ButtonLink>
            ))}
            <ButtonLink
              as={Link}
              to="/library"
              variant="secondary"
              fullWidth
              className={styles.launcher}
            >
              <LibraryIcon size={18} aria-hidden />
              {t({ en: 'Open library', zh: '打开资料空间' })}
            </ButtonLink>
          </div>
        </section>
      )}
      {invalid && (
        <Typography.Paragraph size="sm" className={styles.notice} role="alert">
          {t({ en: 'Use a public HTTP or HTTPS URL.', zh: '请输入公开的 HTTP 或 HTTPS 地址。' })}
        </Typography.Paragraph>
      )}
      {page.kind === 'home' && url?.startsWith('https://') && (
        <Button
          variant="ghost"
          size="sm"
          className={styles.browserEntry}
          onPress={() => browse(url ?? '')}
        >
          <GlobeIcon size={18} aria-hidden />
          <span>{t({ en: 'Open in browser', zh: '在浏览器中打开' })}</span>
          <ChevronRightIcon size={16} aria-hidden />
        </Button>
      )}
      {page.kind === 'home' && outputs.length > 0 && !invalid && !url && (
        <FileRows
          files={outputs.filter(({ entry }) =>
            entry.name.toLocaleLowerCase().includes(term.toLocaleLowerCase()),
          )}
          title={t({ en: 'From this chat', zh: '本次对话的文件' })}
          open={(file) => go({ kind: 'file', file })}
        />
      )}
      {showFiles && !emptyStart && (
        <section className={styles.section}>
          <h2 className={styles.heading}>{t({ en: 'Library', zh: '资料库' })}</h2>
          {(searching || library.isPending) && (
            <Spinner label={t({ en: 'Loading your library', zh: '正在加载资料空间' })} />
          )}
          {!searching && library.isError && (
            <>
              <Typography.Paragraph size="sm" role="alert">
                {t({ en: 'Could not load files.', zh: '无法加载文件。' })}
              </Typography.Paragraph>
              <Button
                onPress={() =>
                  void (library.isFetchNextPageError ? library.fetchNextPage() : library.refetch())
                }
              >
                {retry}
              </Button>
            </>
          )}
          {entries && (
            <FileRows
              files={entries.map((entry) => ({ entry }))}
              open={(file) => go({ kind: 'file', file })}
            />
          )}
          {library.isSuccess &&
            !library.hasNextPage &&
            entries?.length === 0 &&
            (term ? (
              <EmptyState
                size="panel"
                icon={<SearchIcon size={24} />}
                title={t({ en: 'No matching files', zh: '没有匹配的文件' })}
                description={t({
                  en: 'Clear the search to see every file in your library.',
                  zh: '清除搜索即可查看资料空间里的全部文件。',
                })}
              />
            ) : (
              <EmptyState
                size="panel"
                icon={<LibraryIcon size={24} />}
                title={t({ en: 'No files yet', zh: '还没有文件' })}
                description={t({
                  en: 'Files you upload or create in a chat appear here.',
                  zh: '在对话里上传或生成的文件会出现在这里。',
                })}
              />
            ))}
          {!searching && !library.isFetchNextPageError && library.hasNextPage && (
            <Button
              variant="ghost"
              isPending={library.isFetchingNextPage}
              onPress={() => void library.fetchNextPage()}
            >
              {library.isFetchingNextPage ? <HeroSpinner size="sm" color="current" /> : null}
              {t({ en: 'Load more', zh: '加载更多' })}
            </Button>
          )}
        </section>
      )}
      {page.kind === 'home' && (
        <section className={styles.appsSection}>
          <div className={styles.sectionHead}>
            <h2 className={styles.heading}>
              {t({ en: 'Use in next message', zh: '下一条消息使用' })}
            </h2>
            <ButtonLink as={Link} variant="ghost" size="sm" to="/plugins">
              {t({ en: 'Manage plugins', zh: '管理插件' })}
            </ButtonLink>
          </div>
          {apps.isPending && (
            <Spinner label={t({ en: 'Loading connected apps', zh: '正在加载已连接的应用' })} />
          )}
          {apps.isError && <Button onPress={() => void apps.refetch()}>{retry}</Button>}
          {apps.isSuccess && !connected.length && (
            <Typography.Paragraph size="sm" color="muted">
              {t({ en: 'No connected apps yet.', zh: '尚未连接应用。' })}
            </Typography.Paragraph>
          )}
          {connected.length > 0 && (
            <div className={styles.list}>
              {connected.map(({ id, name, service }) => {
                const active = selected.some((item) => item.id === id);
                return (
                  <Button
                    variant="ghost"
                    key={id}
                    className={styles.action}
                    aria-pressed={active}
                    onPress={() => {
                      toggle({ id, name });
                      returnToChat();
                    }}
                    render={(attributes) => <button {...attributes} title={name} />}
                  >
                    <ConnectorIcon id={service || id} />
                    <span>{name}</span>
                    {active && <CheckIcon size={16} className={styles.check} />}
                  </Button>
                );
              })}
            </div>
          )}
        </section>
      )}
      {page.kind === 'web' &&
        (!page.address ? (
          <Typography.Paragraph size="sm" color="muted">
            {t({
              en: 'Enter a URL to read a public page, or search the web.',
              zh: '输入网址阅读公开网页，或输入关键词搜索网络。',
            })}
          </Typography.Paragraph>
        ) : (
          <>
            <div className={styles.bar}>
              <IconButton
                compact
                label={t({ en: 'Reload', zh: '刷新' })}
                onClick={() => void web.refetch()}
              >
                <ReloadIcon size={17} />
              </IconButton>
              {!page.search && (
                <Button variant="secondary" size="sm" onPress={() => browse(page.address)}>
                  {t({ en: 'Live browser', zh: '实时浏览器' })}
                </Button>
              )}
              {!page.search && (
                <ButtonLink
                  href={page.address}
                  target="_blank"
                  rel="noopener noreferrer"
                  variant="ghost"
                  size="sm"
                >
                  {t({ en: 'Open original', zh: '打开原网页' })} <ExternalLinkIcon size={15} />
                </ButtonLink>
              )}
              {web.isFetching && (
                <Spinner size="xs" label={t({ en: 'Loading the page', zh: '正在加载页面' })} />
              )}
            </div>
            {web.isError && (
              <Typography.Paragraph role="alert">
                {t({ en: 'Request failed. Try reloading.', zh: '请求失败，请刷新重试。' })}
              </Typography.Paragraph>
            )}
            {web.isSuccess &&
              (page.search ? (
                web.data.length ? (
                  web.data.map((hit, i) => {
                    const address = webUrl(hit.url);
                    return (
                      address && (
                        <Button
                          variant="ghost"
                          key={i}
                          className={styles.hit}
                          onPress={() => go({ kind: 'web', address, search: false })}
                        >
                          <strong>{hit.title || address}</strong>
                          <small>{address}</small>
                          {hit.snippet}
                        </Button>
                      )
                    );
                  })
                ) : (
                  <EmptyState
                    size="panel"
                    icon={<SearchIcon size={24} />}
                    title={t({ en: 'No results', zh: '没有搜索结果' })}
                    description={t({
                      en: 'Try another search term, or open the original page in a new tab.',
                      zh: '换个搜索词，或在新标签页打开原网页。',
                    })}
                  />
                )
              ) : article?.content ? (
                <>
                  <strong>{article.title}</strong>
                  <Button
                    variant="secondary"
                    onPress={() => {
                      void cite(page.address);
                    }}
                  >
                    {t({ en: 'Add link to draft', zh: '将链接加入草稿' })}
                  </Button>
                  <article>{article.content}</article>
                  {article.truncated && (
                    <Typography.Paragraph size="sm">
                      {t({ en: 'Partial preview', zh: '仅显示部分正文' })}
                    </Typography.Paragraph>
                  )}
                </>
              ) : (
                <EmptyState
                  size="panel"
                  icon={<FileTextIcon size={24} />}
                  title={t({ en: 'No readable text', zh: '未能提取正文' })}
                  description={t({
                    en: 'Open the original page to read it in place.',
                    zh: '打开原网页即可直接阅读。',
                  })}
                />
              ))}
          </>
        ))}
    </div>
  );
}

function FileRows({
  files,
  title,
  open,
}: {
  files: readonly ConversationFile[];
  title?: string;
  open: (file: ConversationFile) => void;
}) {
  const t = useLanguage();
  if (!files.length) return null;
  return (
    <div className={styles.list}>
      {title && <h2 className={styles.heading}>{title}</h2>}
      {files.map((file) => {
        const { entry } = file;
        const { Icon, label, color } = filePresentation(entry, t);
        return (
          <Button
            variant="ghost"
            key={entry.key}
            className={styles.action}
            aria-label={entry.name}
            onPress={() => open(file)}
          >
            <Icon size={17} style={{ color }} aria-hidden />
            <span title={entry.name}>{entry.name}</span>
            <small className={styles.fileType}>{label}</small>
          </Button>
        );
      })}
    </div>
  );
}
