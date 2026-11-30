import { Icon } from '../../../legacy/Icon';
import { Button } from '../../ui/v3/button';
import { cn } from 'cn';
import { useMobileViewport } from '../../sidebar-chrome/useMobileViewport.ts';
import { useMemo, useState } from 'react';
import { getCurrentLang } from '../../../ui/legacyI18n.ts';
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
import { PageShell } from '../../layout/PageShell';

interface PluginDirectoryProps {
  readonly plugins: ReadonlyArray<PluginItem>;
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

function PluginDirectoryAddAction({
  setQuery,
  setScope,
}: Readonly<{
  setQuery: (q: string) => void;
  setScope: (scope: 'public' | 'personal') => void;
}>) {
  // 2026-11-29 phone reference: the header's primary action is the white
  // "+" disc (ui-page-primary-action); desktop keeps the outlined search.
  const phone = useMobileViewport();
  return (
    <>
      {phone ? (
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
      ) : null}
      <Button
        type="button"
        variant="outline"
        size="icon-lg"
        className={cn('plugin-directory-add-btn rounded-full', phone && 'ui-page-primary-action')}
        aria-label={getCurrentLang() === 'zh' ? '查找插件' : 'Find plugins'}
        onClick={() => {
          setScope('public');
          setQuery('');
          document.querySelector<HTMLInputElement>('.plugin-directory-search input')?.focus();
        }}
      >
        <Icon name={phone ? 'plus' : 'search'} size={18} />
      </Button>
    </>
  );
}

function PluginDirectoryBody({
  visiblePlugins,
  sectionTitle,
  popularPlugins,
  newPlugins,
  configured,
  dispatch,
  onSelectPlugin,
}: Readonly<{
  visiblePlugins: PluginItem[];
  sectionTitle: string;
  popularPlugins: PluginItem[];
  newPlugins: PluginItem[];
  configured: boolean;
  dispatch: PluginDirectoryProps['dispatch'];
  onSelectPlugin: (id: string) => void;
}>) {
  return (
    <div className="plugin-directory-body">
      {visiblePlugins.length === 0 ? (
        <PageEmptyState
          title={i18n('plugins.noMatch', 'No matching plugins')}
          description={i18n('plugins.tryDifferent', 'Try a different search.')}
        />
      ) : null}
      {popularPlugins.length > 0 ? (
        <section className="ui-page-section plugin-directory-section">
          <div className="ui-page-section-head">
            <h2>
              <span>{sectionTitle}</span>
              <Icon
                name="chevronRight"
                size={16}
                className="plugin-directory-section-chevron"
                aria-hidden="true"
              />
            </h2>
          </div>
          <div className="plugin-directory-list">
            {popularPlugins.map((plugin) => (
              <PluginDirectoryCard
                key={plugin.id}
                plugin={plugin}
                configured={configured}
                dispatch={dispatch}
                onSelect={onSelectPlugin}
              />
            ))}
          </div>
        </section>
      ) : null}
      {newPlugins.length > 0 ? (
        <section className="ui-page-section plugin-directory-section">
          <div className="ui-page-section-head">
            <h2>
              <span>{detailText('More apps', '更多插件')}</span>
              <Icon
                name="chevronRight"
                size={16}
                className="plugin-directory-section-chevron"
                aria-hidden="true"
              />
            </h2>
          </div>
          <div className="plugin-directory-list">
            {newPlugins.map((plugin) => (
              <PluginDirectoryCard
                key={plugin.id}
                plugin={plugin}
                configured={configured}
                dispatch={dispatch}
                onSelect={onSelectPlugin}
              />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

export function PluginDirectory({
  plugins,
  configured,
  openConnectorAvailable,
  dispatch,
  onSelectPlugin,
}: PluginDirectoryProps) {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<'public' | 'personal'>('public');
  const catalog = useMemo(() => dedupePlugins(plugins), [plugins]);
  const visiblePlugins = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return catalog.filter((plugin) => {
      if (scope === 'personal' && !isPersonal(plugin)) return false;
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
  const popularPlugins = browse ? visiblePlugins.slice(0, 5) : visiblePlugins;
  const newPlugins = browse ? visiblePlugins.slice(5) : [];
  const searchLabel = i18n('plugins.search', 'Search plugins');

  return (
    <PageShell
      titleId="plugin-directory-title"
      title={i18n('sidebar.plugins.title', 'Plugins')}
      description={i18n('plugins.directoryDesc', 'Connect apps so Socrates can use them in chat.')}
      maxWidth="wide"
      className="plugin-directory"
      actions={<PluginDirectoryAddAction setQuery={setQuery} setScope={setScope} />}
      toolbar={
        <>
          <PageSearchField
            className="plugin-directory-search"
            label={searchLabel}
            query={query}
            onQuery={setQuery}
          />
          <div className="ui-page-toolbar-end">
            <PageTabs
              className="plugin-directory-tabs"
              items={[
                { value: 'public', label: i18n('plugins.public', 'Public') },
                { value: 'personal', label: i18n('plugins.personal', 'Personal') },
              ]}
              value={scope}
              onChange={setScope}
              ariaLabel={i18n('plugins.allPlugins', 'All plugins')}
            />
          </div>
        </>
      }
    >
      {browse ? (
        <InstalledPluginStrip
          plugins={installedPlugins}
          onSelect={onSelectPlugin}
          onShowPersonal={() => setScope('personal')}
        />
      ) : null}

      <PluginDirectoryBody
        visiblePlugins={visiblePlugins}
        sectionTitle={
          query.trim()
            ? i18n('plugins.searchResults', 'Search results')
            : scope === 'personal'
              ? detailText('Your apps', '我的插件')
              : detailText('Featured', '精选插件')
        }
        popularPlugins={popularPlugins}
        newPlugins={newPlugins}
        configured={configured}
        dispatch={dispatch}
        onSelectPlugin={onSelectPlugin}
      />

      {!configured && !openConnectorAvailable && plugins.length > 0 ? (
        <p className="plugin-directory-note">
          {i18n('plugins.serverSetupNeeded', 'Connector service needs setup')}
        </p>
      ) : null}
    </PageShell>
  );
}

export { ConnectorMark } from './ConnectorMark';
export { dedupePlugins } from './pluginDirectory.data';
