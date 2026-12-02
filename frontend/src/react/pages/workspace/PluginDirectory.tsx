import { Icon } from '../../icons/Icon';
import { Button } from '../../ui/v3/button';
import { cn } from 'cn';
import { useMobileViewport } from '../../sidebar-chrome/useMobileViewport.ts';
import { useMemo, useRef, useState } from 'react';
import { openSettings } from '../../settings/settings.service.ts';
import type { useWorkspaceDispatch } from './workspace.hooks';
import type { PluginItem } from './types';
import { i18n, installedRank } from './workspaceUi';
import { PluginDirectoryCard } from './PluginDirectoryCard';
import { InstalledPluginStrip } from './InstalledPluginStrip';
import { dedupePlugins } from './pluginDirectory.data';
import {
  actionDescription,
  actionTitle,
  detailText,
  pluginDescription,
} from './pluginDetailContent';
import { PageEmptyState } from '../../ui/page/PageEmptyState';
import { PageSearchField } from '../../ui/page/PageSearchField';
import { PageTabs } from '../../ui/page/PageTabs';
import { PageFrame } from '../../ui/page/PageFrame';
import { PageHeader } from '../../ui/page/PageHeader';
import { PluginDirectoryLoading } from './WorkspaceLoadingView';

interface PluginDirectoryProps {
  readonly plugins: ReadonlyArray<PluginItem>;
  readonly loading: boolean;
  readonly configured: boolean;
  readonly openConnectorAvailable: boolean;
  readonly dispatch: ReturnType<typeof useWorkspaceDispatch>;
  readonly onSelectPlugin: (id: string) => void;
}

function isConnected(plugin: PluginItem): boolean {
  return plugin.connection?.status === 'connected';
}

function isPersonal(plugin: PluginItem): boolean {
  return isConnected(plugin) || plugin.connection?.status === 'initiated';
}

export function PluginDirectory({
  plugins,
  loading,
  configured,
  openConnectorAvailable,
  dispatch,
  onSelectPlugin,
}: PluginDirectoryProps) {
  const phone = useMobileViewport();
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<'public' | 'connections'>('public');
  const catalog = useMemo(() => dedupePlugins(plugins), [plugins]);
  const visiblePlugins = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return catalog.filter((plugin) => {
      if (scope === 'connections' && !isPersonal(plugin)) return false;
      if (!needle) return true;
      return [
        plugin.name,
        plugin.id,
        pluginDescription(plugin),
        ...(plugin.chatActions?.flatMap((action) => [
          action.name,
          action.description,
          actionTitle(action.name),
          actionDescription(action),
        ]) ||
          plugin.capabilities ||
          []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(needle);
    });
  }, [catalog, query, scope]);
  const installedPlugins = useMemo(
    () => catalog.filter(isConnected).sort((a, b) => installedRank(a.id) - installedRank(b.id)),
    [catalog],
  );
  const browse = scope === 'public' && !query.trim();
  const sectionTitle = query.trim()
    ? i18n('plugins.searchResults', 'Search results')
    : scope === 'connections'
      ? i18n('plugins.connections', 'My connections')
      : detailText('Featured', '精选插件');
  const featuredCount = 6;
  const sections = browse
    ? [
        { title: sectionTitle, items: visiblePlugins.slice(0, featuredCount) },
        { title: detailText('More apps', '更多插件'), items: visiblePlugins.slice(featuredCount) },
      ]
    : [{ title: sectionTitle, items: visiblePlugins }];
  const searchLabel = i18n('plugins.search', 'Search plugins');
  const titleId = 'plugin-directory-title';

  return (
    <PageFrame
      aria-labelledby={titleId}
      aria-busy={loading || undefined}
      data-page-width="wide"
      className="plugin-directory"
    >
      <PageHeader
        titleId={titleId}
        title={i18n('sidebar.plugins.title', 'Plugins')}
        eyebrow={i18n('sidebar.group.workspace', 'Workspace')}
        description={i18n(
          'plugins.directoryDesc',
          'Connect apps so Socrates can use them in chat.',
        )}
        actions={
          <>
            <Button
              type="button"
              variant="ghost"
              size="icon-lg"
              className="plugin-directory-settings-btn rounded-full"
              aria-label={detailText('Apps & connections', '应用与连接')}
              onClick={(event) => {
                void openSettings({ section: 'apps', returnFocus: event.currentTarget });
              }}
            >
              <Icon name="gear" size={20} />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon-lg"
              className={cn(
                'plugin-directory-add-btn rounded-full',
                phone && 'ui-page-primary-action',
              )}
              aria-label={detailText('Find plugins', '查找插件')}
              onClick={() => {
                setScope('public');
                setQuery('');
                searchRef.current?.focus();
              }}
            >
              <Icon name={phone ? 'plus' : 'search'} size={18} />
            </Button>
          </>
        }
      />
      <PageSearchField
        inputRef={searchRef}
        className="plugin-directory-search"
        label={searchLabel}
        query={query}
        onQuery={setQuery}
      />
      <PageTabs
        className="plugin-directory-tabs"
        items={[
          { value: 'public', label: i18n('plugins.public', 'Public') },
          { value: 'connections', label: i18n('plugins.connections', 'My connections') },
        ]}
        value={scope}
        onChange={setScope}
        ariaLabel={i18n('plugins.allPlugins', 'All plugins')}
      />
      <div className="plugin-directory-content">
        <PluginDirectoryLoading title={sectionTitle} loading={loading} />
        {!loading ? (
          <div className="plugin-directory-results">
            {visiblePlugins.length === 0 ? (
              <PageEmptyState
                title={
                  scope === 'connections' && !query.trim()
                    ? i18n('plugins.emptyPersonal', 'No connected apps yet')
                    : i18n('plugins.noMatch', 'No matching plugins')
                }
                description={
                  scope === 'connections' && !query.trim()
                    ? i18n(
                        'plugins.emptyPersonalDesc',
                        'Browse public apps to find one to connect.',
                      )
                    : i18n('plugins.tryDifferent', 'Try a different search.')
                }
                action={
                  scope === 'connections' && !query.trim() ? (
                    <Button type="button" onClick={() => setScope('public')}>
                      {i18n('plugins.public', 'Public')}
                    </Button>
                  ) : undefined
                }
              />
            ) : null}
            {sections.map(({ title, items }) =>
              items.length ? (
                <section className="plugin-directory-section" key={title}>
                  <h2>{title}</h2>
                  {items.map((plugin) => (
                    <PluginDirectoryCard
                      key={plugin.id}
                      plugin={plugin}
                      configured={configured}
                      dispatch={dispatch}
                      onSelect={onSelectPlugin}
                    />
                  ))}
                </section>
              ) : null,
            )}
            {browse && !phone ? (
              <InstalledPluginStrip
                plugins={installedPlugins}
                onSelect={onSelectPlugin}
                onShowPersonal={() => setScope('connections')}
              />
            ) : null}
            {!configured && !openConnectorAvailable && plugins.length > 0 ? (
              <p className="plugin-directory-note">
                {i18n('plugins.serverSetupNeeded', 'Connector service needs setup')}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </PageFrame>
  );
}

export { ConnectorMark } from './ConnectorMark';
export { dedupePlugins } from './pluginDirectory.data';
