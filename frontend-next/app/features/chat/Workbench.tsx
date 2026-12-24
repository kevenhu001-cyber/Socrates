import { Button, Drawer, Menu, Text } from '@mantine/core';
import { ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { useDebouncedValue, useMediaQuery } from '@mantine/hooks';
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { apiLegacy } from '../../lib/api';
import { useLanguage } from '../../lib/language';
import { IconButton } from '../../ui/IconButton';
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  EllipsisIcon,
  ExpandIcon,
  ExternalLinkIcon,
  FileTextIcon,
  GlobeIcon,
  LibraryIcon,
  PluginsIcon,
  PlusIcon,
  ReloadIcon,
  SearchIcon,
  SidebarIcon,
  XmarkIcon,
} from '../../ui/icons';
import { EmptyState } from '../../ui/EmptyState';
import { Spinner } from '../../ui/Spinner';
import { libraryQueryOptions } from '../library/api';
import { toArtifactEntry, toFileEntry } from '../library/entries';
import { FilePreviewModal } from '../library/FilePreviewModal';
import { downloadLibraryItem, libraryEditorPath } from '../library/libraryEntryActions';
import type { LibraryEntry } from '../library/types';
import { libraryEntryIcon } from '../library/utils';
import { CONNECTORS_QUERY_KEY, fetchConnectors } from '../plugins/api';
import { dedupeConnectors, hasChatActions, isConnected } from '../plugins/utils';
import { ConnectorIcon, type ComposeConnector } from './ComposerConnectors';
import LiveBrowser from './LiveBrowser';
import { useIncognito } from './incognito';
import styles from './workbench.module.css';

interface Props {
  close: () => void;
  canvas: () => void;
  selected: readonly ComposeConnector[];
  toggle: (app: ComposeConnector) => void;
  attach: (file: LibraryEntry) => void;
  cite: (text: string) => void;
}

type Page =
  | { kind: 'home' | 'files' | 'plugins' }
  | { kind: 'file'; entry: LibraryEntry }
  | { kind: 'web'; address: string; search: boolean };
type Tab = { id: number; history: Page[]; index: number };
const blank = (id: number): Tab => ({ id, history: [{ kind: 'home' }], index: 0 });

function webUrl(value: string) {
  try {
    const url = new URL(value);
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password) return url.href;
  } catch {
    /* empty-catch: intentional — plain search terms are not URLs */
  }
}

export default function Workbench(props: Props) {
  const t = useLanguage();
  const incognito = useIncognito((state) => state.on);
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const [live, setLive] = useState<string>();
  const [expanded, expand] = useState(false);
  const next = useRef(1);
  const activeTab = useRef<HTMLDivElement>(null);
  const [tabs, setTabs] = useState([blank(0)]);
  const [active, select] = useState(0);
  const tab = tabs[active];
  useLayoutEffect(() => {
    activeTab.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [tab.id]);
  const page = tab.history[tab.index];
  const studioEditor =
    page.kind === 'file' && page.entry.source === 'artifact'
      ? libraryEditorPath(page.entry)
      : undefined;
  const exportEntry = useMutation({
    mutationFn: (entry: LibraryEntry) => downloadLibraryItem(entry, t),
  });
  const labels = {
    home: t({ en: 'New tab', zh: '新标签页' }),
    files: t({ en: 'Library', zh: '资料空间' }),
    plugins: t({ en: 'Plugins', zh: '插件' }),
    web: t({ en: 'Web search', zh: '搜索网页' }),
  };
  function title(item: Page) {
    if (item.kind === 'file') return item.entry.name;
    if (item.kind === 'web') return item.search ? item.address : new URL(item.address).hostname;
    return labels[item.kind];
  }
  function update(change: Partial<Tab>) {
    setTabs(tabs.map((item) => (item === tab ? { ...tab, ...change } : item)));
  }
  function go(destination: Page) {
    const history = [...tab.history.slice(0, tab.index + 1), destination];
    update({ history, index: history.length - 1 });
  }
  function remove(index: number) {
    if (tabs.length === 1) return props.close();
    setTabs(tabs.filter((_, i) => i !== index));
    select(index < active ? active - 1 : Math.min(active, tabs.length - 2));
  }
  function returnToChat() {
    if (mobile) props.close();
    else expand(false);
  }
  const download = t({ en: 'Download', zh: '下载' });
  const close = t({ en: 'Close workspace', zh: '关闭工作区' });
  const name = t({ en: 'Files, web and plugins', zh: '文件、网页与插件' });
  const panel = (
    <aside className={styles.panel} aria-label={name} data-expanded={expanded || undefined}>
      <header className={styles.bar}>
        {live !== undefined ? (
          <strong className={styles.caption}>{t({ en: 'Live browser', zh: '实时浏览器' })}</strong>
        ) : (
          <>
            <div className={styles.tabs}>
              {tabs.map((item, index) => {
                const destination = item.history[item.index];
                const label = title(destination);
                const TabIcon =
                  destination.kind === 'files'
                    ? LibraryIcon
                    : destination.kind === 'plugins'
                      ? PluginsIcon
                      : destination.kind === 'web'
                        ? GlobeIcon
                        : FileTextIcon;
                return (
                  <div
                    key={item.id}
                    ref={active === index ? activeTab : undefined}
                    className={styles.tab}
                    data-active={active === index || undefined}
                  >
                    <button
                      className={styles.tabSelect}
                      title={label}
                      aria-pressed={active === index}
                      onClick={() => select(index)}
                    >
                      <TabIcon size={14} aria-hidden />
                      <span>{label}</span>
                    </button>
                    <IconButton
                      compact
                      aria-label={t({ en: 'Close tab', zh: '关闭标签页' }) + ' ' + label}
                      onClick={() => remove(index)}
                    >
                      <XmarkIcon size={14} />
                    </IconButton>
                  </div>
                );
              })}
            </div>
            <IconButton
              compact
              aria-label={labels.home}
              title={labels.home}
              onClick={() => {
                select(tabs.length);
                setTabs([...tabs, blank(next.current++)]);
              }}
            >
              <PlusIcon size={17} />
            </IconButton>
          </>
        )}
        <div className={styles.space} />
        {!mobile && (
          <IconButton
            compact
            aria-label={
              expanded ? t({ en: 'Restore', zh: '还原' }) : t({ en: 'Expand', zh: '展开' })
            }
            onClick={() => expand(!expanded)}
          >
            {expanded ? <SidebarIcon size={17} /> : <ExpandIcon size={17} />}
          </IconButton>
        )}
        <IconButton compact title={close} aria-label={close} onClick={props.close}>
          {mobile ? <XmarkIcon size={18} /> : <SidebarIcon size={17} />}
        </IconButton>
      </header>
      {live === undefined && tab.history.length > 1 && (
        <div className={styles.bar}>
          <IconButton
            compact
            aria-label={t({ en: 'Back', zh: '后退' })}
            disabled={!tab.index}
            onClick={() => update({ index: tab.index - 1 })}
          >
            <ChevronLeftIcon size={18} />
          </IconButton>
          <IconButton
            compact
            aria-label={t({ en: 'Forward', zh: '前进' })}
            disabled={tab.index === tab.history.length - 1}
            onClick={() => update({ index: tab.index + 1 })}
          >
            <ChevronRightIcon size={18} />
          </IconButton>
          <strong className={styles.caption}>{title(page)}</strong>
          {page.kind === 'file' && (
            <IconButton
              compact
              ml="auto"
              title={download}
              aria-label={download}
              disabled={
                !studioEditor && page.entry.source === 'artifact' && page.entry.sourceText == null
              }
              loading={exportEntry.isPending && exportEntry.variables?.key === page.entry.key}
              onClick={() => exportEntry.mutate(page.entry)}
            >
              <DownloadIcon size={17} />
            </IconButton>
          )}
        </div>
      )}
      <div className={styles.body} key={tab.id + '-' + tab.index}>
        {live !== undefined ? (
          <LiveBrowser initialUrl={live} exit={() => setLive(undefined)} />
        ) : studioEditor ? (
          <ButtonLink
            as={Link}
            to={studioEditor}
            target="_blank"
            rel="noopener noreferrer"
            variant="soft"
            color="secondary"
            style={mobile ? { minBlockSize: 'var(--sc-control-touch)' } : undefined}
          >
            {t({ en: 'Edit in new tab', zh: '在新标签页编辑' })}
            <ExternalLinkIcon size={16} aria-hidden />
          </ButtonLink>
        ) : page.kind === 'file' ? (
          <>
            {page.entry.source === 'file' && !incognito && (
              <Button
                mb="md"
                variant="light"
                onClick={() => {
                  props.attach(page.entry);
                  returnToChat();
                }}
              >
                {t({ en: 'Attach to chat', zh: '添加到对话' })}
              </Button>
            )}
            <FilePreviewModal
              embedded
              opened
              entry={page.entry}
              t={t}
              contained={mobile}
              onClose={() => update({ index: tab.index - 1 })}
            />
          </>
        ) : (
          <Directory {...props} browse={setLive} page={page} go={go} returnToChat={returnToChat} />
        )}
      </div>
    </aside>
  );
  return mobile ? (
    <Drawer
      opened
      onClose={props.close}
      position="right"
      size="100%"
      padding={0}
      withCloseButton={false}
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
  canvas,
  selected,
  toggle,
  cite,
  returnToChat,
}: Props & {
  page: Exclude<Page, { kind: 'file' }>;
  browse: (url: string) => void;
  go: (page: Page) => void;
  returnToChat: () => void;
}) {
  const t = useLanguage();
  const [input, setInput] = useState(page.kind === 'web' ? page.address : '');
  const term = input.trim();
  const fileName =
    /\.(pdf|xlsx?|pptx?|docx?|txt|md|csv|png|jpe?g|json|svg)$/i.test(term) && !term.includes('/');
  const domain = /^[^\s/:]+\.[a-z]{2,}([/?#]|$)/i.test(term);
  const url = fileName ? undefined : webUrl(domain ? 'https://' + term : term);
  const invalid = /^[a-z][\w+.-]*:/i.test(term) && !url;
  const showFiles =
    page.kind === 'files' || (page.kind === 'home' && !!term && !term.includes('://') && !invalid);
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
    enabled: page.kind === 'home' || page.kind === 'plugins',
  });
  const connected = dedupeConnectors(apps.data?.connectors ?? [])
    .filter(isConnected)
    .filter(hasChatActions);
  const web = useQuery({
    queryKey: ['workbench', page.kind === 'web' ? page : null],
    enabled: page.kind === 'web' && !!page.address,
    retry: false,
    gcTime: 0,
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
  const placeholder =
    page.kind === 'files'
      ? t({ en: 'Search files', zh: '搜索文件' })
      : t({ en: 'Search files or enter URL', zh: '搜索文件或输入 URL' });
  const home = page.kind === 'home' && !term;
  const retry = t({ en: 'Retry', zh: '重试' });
  const article = web.data?.[0];
  return (
    <div className={home ? styles.home : styles.directory}>
      {page.kind !== 'plugins' && (
        <form
          className={styles.search}
          onSubmit={(event) => {
            event.preventDefault();
            if (!invalid && term && page.kind !== 'files')
              go({ kind: 'web', address: url || term, search: !url });
          }}
        >
          <SearchIcon size={16} />
          <input
            type="search"
            aria-label={placeholder}
            placeholder={placeholder}
            value={input}
            onChange={(event) => setInput(event.target.value)}
          />
          {term && page.kind !== 'files' && (
            <button className={styles.searchAction} disabled={invalid}>
              {url ? t({ en: 'Go', zh: '访问' }) : t({ en: 'Search web', zh: '搜网页' })}
            </button>
          )}
        </form>
      )}
      {invalid && page.kind !== 'files' && (
        <Text size="sm" role="alert" className={styles.notice}>
          {t({ en: 'Use a public HTTP or HTTPS URL.', zh: '请输入公开的 HTTP 或 HTTPS 地址。' })}
        </Text>
      )}
      {home && (
        <section className={styles.section}>
          <div className={styles.sectionHead}>
            <h2 className={styles.heading}>{t({ en: 'Open', zh: '打开' })}</h2>
            <Menu position="bottom-end" width={216} withinPortal>
              <Menu.Target>
                <IconButton
                  compact
                  className={styles.sectionMore}
                  aria-label={t({ en: 'Page options', zh: '页面选项' })}
                >
                  <EllipsisIcon size={18} />
                </IconButton>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item
                  component={Link}
                  to="/library"
                  leftSection={<LibraryIcon size={16} />}
                >
                  {t({ en: 'Open the library page', zh: '打开资料空间页面' })}
                </Menu.Item>
                <Menu.Item
                  component={Link}
                  to="/plugins"
                  leftSection={<PluginsIcon size={16} />}
                >
                  {t({ en: 'Manage plugins', zh: '管理插件' })}
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </div>
          <div className={styles.cards}>
            <button
              type="button"
              className={styles.card}
              onClick={() => go({ kind: 'files' })}
            >
              <span className={styles.cardIcon} aria-hidden>
                <LibraryIcon size={20} />
              </span>
              <span className={styles.cardLabel}>
                {t({ en: 'Library', zh: '资料空间' })}
              </span>
            </button>
            <button type="button" className={styles.card} onClick={canvas}>
              <span className={styles.cardIcon} aria-hidden>
                <FileTextIcon size={20} />
              </span>
              <span className={styles.cardLabel}>{t({ en: 'Canvas', zh: '画布' })}</span>
            </button>
            <button
              type="button"
              className={styles.card}
              onClick={() => go({ kind: 'plugins' })}
            >
              <span className={styles.cardIcon} aria-hidden>
                <PluginsIcon size={20} />
              </span>
              <span className={styles.cardLabel}>{t({ en: 'Plugins', zh: '插件' })}</span>
            </button>
            <button type="button" className={styles.card} onClick={() => browse('')}>
              <span className={styles.cardIcon} aria-hidden>
                <GlobeIcon size={20} />
              </span>
              <span className={styles.cardLabel}>{t({ en: 'Browser', zh: '浏览器' })}</span>
            </button>
          </div>
        </section>
      )}
      {(page.kind === 'home' || page.kind === 'plugins') && (
        <section className={styles.section}>
          <div className={styles.sectionHead}>
            <h2 className={styles.heading}>
              {t({ en: 'Use in next message', zh: '下一条消息使用' })}
            </h2>
            <Link className={styles.manage} to="/plugins">
              {t({ en: 'Manage plugins', zh: '管理插件' })}
            </Link>
          </div>
          {apps.isPending && (
            <Spinner label={t({ en: 'Loading connected apps', zh: '正在加载已连接的应用' })} />
          )}
          {apps.isError && <Button onClick={() => void apps.refetch()}>{retry}</Button>}
          {apps.isSuccess && !connected.length && (
            <Text size="sm" c="dimmed">
              {t({ en: 'No connected apps yet.', zh: '尚未连接应用。' })}
            </Text>
          )}
          {connected.length > 0 && (
            <div className={styles.list}>
              {connected.map(({ id, name, service }) => {
                const active = selected.some((item) => item.id === id);
                return (
                  <button
                    key={id}
                    className={styles.action}
                    title={name}
                    aria-pressed={active}
                    onClick={() => {
                      toggle({ id, name });
                      returnToChat();
                    }}
                  >
                    <ConnectorIcon id={service || id} />
                    <span>{name}</span>
                    {active && <CheckIcon size={16} className={styles.check} />}
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}
      {showFiles && (
        <>
          {(searching || library.isPending) && (
            <Spinner label={t({ en: 'Loading your library', zh: '正在加载资料空间' })} />
          )}
          {!searching && library.isError && (
            <>
              <Text role="alert" size="sm">
                {t({ en: 'Could not load files.', zh: '无法加载文件。' })}
              </Text>
              <Button
                onClick={() =>
                  void (library.isFetchNextPageError ? library.fetchNextPage() : library.refetch())
                }
              >
                {retry}
              </Button>
            </>
          )}
          {entries && entries.length > 0 && (
            <div className={styles.list}>
              {entries.map((entry) => {
                const Icon = libraryEntryIcon(entry);
                return (
                  <button
                    key={entry.key}
                    className={styles.action}
                    onClick={() => go({ kind: 'file', entry })}
                  >
                    <Icon size={16} />
                    <span>{entry.name}</span>
                  </button>
                );
              })}
            </div>
          )}
          {library.isSuccess && !library.hasNextPage && entries?.length === 0 &&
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
              variant="subtle"
              loading={library.isFetchingNextPage}
              onClick={() => void library.fetchNextPage()}
            >
              {t({ en: 'Load more', zh: '加载更多' })}
            </Button>
          )}
        </>
      )}
      {page.kind === 'web' &&
        (!page.address ? (
          <Text size="sm" c="dimmed">
            {t({
              en: 'Enter a URL to read a public page, or search the web.',
              zh: '输入网址阅读公开网页，或输入关键词搜索网络。',
            })}
          </Text>
        ) : (
          <>
            <div className={styles.bar}>
              <IconButton
                compact
                aria-label={t({ en: 'Reload', zh: '刷新' })}
                onClick={() => void web.refetch()}
              >
                <ReloadIcon size={17} />
              </IconButton>
              {!page.search && (
                <Button size="compact-xs" variant="light" onClick={() => browse(page.address)}>
                  {t({ en: 'Live browser', zh: '实时浏览器' })}
                </Button>
              )}
              {!page.search && (
                <a href={page.address} target="_blank" rel="noopener noreferrer">
                  {t({ en: 'Open original', zh: '打开原网页' })} <ExternalLinkIcon size={15} />
                </a>
              )}
              {web.isFetching && (
                <Spinner size="xs" label={t({ en: 'Loading the page', zh: '正在加载页面' })} />
              )}
            </div>
            {web.isError && (
              <Text role="alert">
                {t({ en: 'Request failed. Try reloading.', zh: '请求失败，请刷新重试。' })}
              </Text>
            )}
            {web.isSuccess &&
              (page.search ? (
                web.data.length ? (
                  web.data.map((hit, i) => {
                    const address = webUrl(hit.url);
                    return (
                      address && (
                        <button
                          key={i}
                          className={styles.hit}
                          onClick={() => go({ kind: 'web', address, search: false })}
                        >
                          <strong>{hit.title || address}</strong>
                          <small>{address}</small>
                          {hit.snippet}
                        </button>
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
                    variant="light"
                    onClick={() => {
                      cite(page.address);
                      returnToChat();
                    }}
                  >
                    {t({ en: 'Add link to draft', zh: '将链接加入草稿' })}
                  </Button>
                  <article>{article.content}</article>
                  {article.truncated && (
                    <Text size="sm">{t({ en: 'Partial preview', zh: '仅显示部分正文' })}</Text>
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
