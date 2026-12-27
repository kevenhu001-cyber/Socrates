import { SearchField } from '@heroui/react/search-field';
import { Spinner as HeroSpinner } from '@heroui/react/spinner';
import { Button as HeroButton } from '@heroui/react/button';
import { Typography } from '@heroui/react/typography';

import { Drawer } from '../../ui/Drawer';
import { Button } from '@heroui/react/button';
import { ButtonLink } from '../../ui/Button';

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
  ExpandIcon,
  ExternalLinkIcon,
  FileTextIcon,
  GlobeIcon,
  LibraryIcon,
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
  selected: readonly ComposeConnector[];
  toggle: (app: ComposeConnector) => void;
  attach: (file: LibraryEntry) => void;
  cite: (text: string) => void;
}

type Page =
  | { kind: 'home' }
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
    home: t({ en: 'Start', zh: '开始' }),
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
                  destination.kind === 'web'
                    ? GlobeIcon
                    : destination.kind === 'file'
                      ? FileTextIcon
                      : LibraryIcon;
                return (
                  <div
                    key={item.id}
                    ref={active === index ? activeTab : undefined}
                    className={styles.tab}
                    data-active={active === index || undefined}
                  >
                    <Button
                      variant="ghost"
                      size="sm"
                      className={styles.tabSelect}
                      aria-pressed={active === index}
                      onPress={() => select(index)}
                      render={(attributes) => <button {...attributes} title={label} />}
                    >
                      <TabIcon size={14} aria-hidden />
                      <span>{label}</span>
                    </Button>
                    <IconButton
                      compact
                      label={t({ en: 'Close tab', zh: '关闭标签页' }) + ' ' + label}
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
              label={labels.home}
              tooltip={labels.home}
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
            label={expanded ? t({ en: 'Restore', zh: '还原' }) : t({ en: 'Expand', zh: '展开' })}
            onClick={() => expand(!expanded)}
          >
            {expanded ? <SidebarIcon size={17} /> : <ExpandIcon size={17} />}
          </IconButton>
        )}
        <IconButton compact tooltip={close} label={close} onClick={props.close}>
          <XmarkIcon size={mobile ? 18 : 15} />
        </IconButton>
      </header>
      {live === undefined && tab.history.length > 1 && (
        <div className={styles.bar}>
          <IconButton
            compact
            label={t({ en: 'Back', zh: '后退' })}
            isDisabled={!tab.index}
            onClick={() => update({ index: tab.index - 1 })}
          >
            <ChevronLeftIcon size={18} />
          </IconButton>
          <IconButton
            compact
            label={t({ en: 'Forward', zh: '前进' })}
            isDisabled={tab.index === tab.history.length - 1}
            onClick={() => update({ index: tab.index + 1 })}
          >
            <ChevronRightIcon size={18} />
          </IconButton>
          <strong className={styles.caption}>{title(page)}</strong>
          {page.kind === 'file' && (
            <IconButton
              compact
              style={{ marginInlineStart: 'auto' }}
              tooltip={download}
              label={download}
              isDisabled={
                !studioEditor && page.entry.source === 'artifact' && page.entry.sourceText == null
              }
              isPending={exportEntry.isPending && exportEntry.variables?.key === page.entry.key}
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
            variant="tertiary"
            style={mobile ? { minBlockSize: 'var(--sc-control-touch)' } : undefined}
          >
            {t({ en: 'Edit in new tab', zh: '在新标签页编辑' })}
            <ExternalLinkIcon size={16} aria-hidden />
          </ButtonLink>
        ) : page.kind === 'file' ? (
          <>
            {page.entry.source === 'file' && !incognito && (
              <Button
                variant="tertiary"
                onClick={() => {
                  props.attach(page.entry);
                  returnToChat();
                }}
                style={{ marginBlockEnd: '1rem' }}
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
  const showFiles = page.kind === 'home' && (!term || (!term.includes('://') && !invalid));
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
  const placeholder = t({ en: 'Search files or enter URL', zh: '搜索文件或输入 URL' });
  const home = page.kind === 'home' && !term;
  const retry = t({ en: 'Retry', zh: '重试' });
  const article = web.data?.[0];
  return (
    <div className={home ? styles.home : styles.directory}>
      <form
        className={styles.search}
        onSubmit={(event) => {
          event.preventDefault();
          if (!invalid && term) go({ kind: 'web', address: url || term, search: !url });
        }}
      >
        <SearchField
          aria-label={placeholder}
          value={input}
          onChange={setInput}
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
          <HeroButton type="submit" variant="secondary" isDisabled={invalid}>
            {url ? t({ en: 'Go', zh: '访问' }) : t({ en: 'Search web', zh: '搜网页' })}
          </HeroButton>
        )}
      </form>
      {invalid && (
        <Typography.Paragraph size="sm" className={styles.notice} role="alert">
          {t({ en: 'Use a public HTTP or HTTPS URL.', zh: '请输入公开的 HTTP 或 HTTPS 地址。' })}
        </Typography.Paragraph>
      )}
      {page.kind === 'home' && (
        <div className={styles.list}>
          <HeroButton
            variant="ghost"
            type="button"
            className={styles.action}
            onPress={() => browse('')}
          >
            <GlobeIcon size={16} />
            <span>{t({ en: 'Interactive browser', zh: '交互式浏览器' })}</span>
          </HeroButton>
        </div>
      )}
      {page.kind === 'home' && (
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
          {apps.isError && <HeroButton onPress={() => void apps.refetch()}>{retry}</HeroButton>}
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
      {showFiles && (
        <>
          {(searching || library.isPending) && (
            <Spinner label={t({ en: 'Loading your library', zh: '正在加载资料空间' })} />
          )}
          {!searching && library.isError && (
            <>
              <Typography.Paragraph size="sm" role="alert">
                {t({ en: 'Could not load files.', zh: '无法加载文件。' })}
              </Typography.Paragraph>
              <HeroButton
                onPress={() =>
                  void (library.isFetchNextPageError ? library.fetchNextPage() : library.refetch())
                }
              >
                {retry}
              </HeroButton>
            </>
          )}
          {entries && entries.length > 0 && (
            <div className={styles.list}>
              {entries.map((entry) => {
                const Icon = libraryEntryIcon(entry);
                return (
                  <HeroButton
                    variant="ghost"
                    key={entry.key}
                    className={styles.action}
                    onPress={() => go({ kind: 'file', entry })}
                  >
                    <Icon size={16} />
                    <span>{entry.name}</span>
                  </HeroButton>
                );
              })}
            </div>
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
            <HeroButton
              variant="ghost"
              isPending={library.isFetchingNextPage}
              onPress={() => void library.fetchNextPage()}
            >
              {library.isFetchingNextPage ? <HeroSpinner size="sm" color="current" /> : null}
              {t({ en: 'Load more', zh: '加载更多' })}
            </HeroButton>
          )}
        </>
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
                <HeroButton variant="secondary" size="sm" onPress={() => browse(page.address)}>
                  {t({ en: 'Live browser', zh: '实时浏览器' })}
                </HeroButton>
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
                        <HeroButton
                          variant="ghost"
                          key={i}
                          className={styles.hit}
                          onPress={() => go({ kind: 'web', address, search: false })}
                        >
                          <strong>{hit.title || address}</strong>
                          <small>{address}</small>
                          {hit.snippet}
                        </HeroButton>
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
                  <HeroButton
                    variant="secondary"
                    onPress={() => {
                      cite(page.address);
                      returnToChat();
                    }}
                  >
                    {t({ en: 'Add link to draft', zh: '将链接加入草稿' })}
                  </HeroButton>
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
