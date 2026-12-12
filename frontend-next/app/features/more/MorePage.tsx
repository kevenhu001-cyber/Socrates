import { useRef, type ReactElement } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router';
import { useLanguage, usePreferences } from '../../lib/language';
import { toast } from '../../ui/toast';
import { PinIcon, SearchIcon } from '../../ui/icons';
import type { WorkspaceOutletContext } from '../../routes/workspace';
import { ExamsGlyph, LibraryGlyph, PluginsGlyph, ProjectsGlyph, ScheduledGlyph } from './moreIcons';
import styles from './more.module.css';

type MoreItem = {
  path: string;
  title: { en: string; zh: string };
  Glyph: () => ReactElement;
};

/* The colorful glyph grid mirrors the reference mobile launcher: title in
   the card's top corner, the glyph anchored low-left, no chrome around it. */
const items: MoreItem[] = [
  { path: '/library', title: { en: 'Library', zh: '资料空间' }, Glyph: LibraryGlyph },
  { path: '/projects', title: { en: 'Projects', zh: '项目' }, Glyph: ProjectsGlyph },
  { path: '/plugins', title: { en: 'Plugins', zh: '插件' }, Glyph: PluginsGlyph },
  { path: '/exam', title: { en: 'Exams', zh: '考试' }, Glyph: ExamsGlyph },
  { path: '/scheduled', title: { en: 'Scheduled', zh: '定时任务' }, Glyph: ScheduledGlyph },
];

const LONG_PRESS_MS = 500;

export default function MorePage() {
  const t = useLanguage();
  const navigate = useNavigate();
  const openSearch = useOutletContext<WorkspaceOutletContext | undefined>()?.openSearch;
  const pinnedTabs = usePreferences((state) => state.pinnedTabs);
  const togglePinnedTab = usePreferences((state) => state.togglePinnedTab);
  const pressTimer = useRef<number | null>(null);
  const longPressed = useRef(false);

  const cancelPress = () => {
    if (pressTimer.current !== null) window.clearTimeout(pressTimer.current);
    pressTimer.current = null;
  };

  const startPress = (item: MoreItem) => {
    cancelPress();
    longPressed.current = false;
    pressTimer.current = window.setTimeout(() => {
      pressTimer.current = null;
      longPressed.current = true;
      togglePinnedTab(item.path);
      const pinned = !pinnedTabs.includes(item.path);
      toast({
        message: pinned
          ? t({ en: `${t(item.title)} pinned to the tab bar`, zh: `已将「${t(item.title)}」置顶到标签栏` })
          : t({ en: `${t(item.title)} unpinned`, zh: `已取消置顶「${t(item.title)}」` }),
      });
    }, LONG_PRESS_MS);
  };

  return <div className={styles.page}>
    <div className={styles.grid}>
      {items.map((item) => {
        const pinned = pinnedTabs.includes(item.path);
        return <Link key={item.path} to={item.path} className={styles.card}
          data-pinned={pinned || undefined}
          onPointerDown={() => startPress(item)}
          onPointerUp={cancelPress} onPointerLeave={cancelPress} onPointerCancel={cancelPress}
          onClick={(event) => {
            if (longPressed.current) {
              event.preventDefault();
              longPressed.current = false;
            }
          }}
          onContextMenu={(event) => {
            /* Long-press already did the pinning; the browser menu would only
               double the affordance on touch devices. */
            if (longPressed.current) event.preventDefault();
          }}>
          <span className={styles.cardTitle}>{t(item.title)}</span>
          <span className={styles.cardIcon}><item.Glyph /></span>
          {pinned && <span className={styles.pinBadge} aria-label={t({ en: 'Pinned', zh: '已置顶' })}><PinIcon size={13} /></span>}
        </Link>;
      })}
    </div>
    <p className={styles.hint}>{t({ en: 'Long-press a card to pin it to the tab bar', zh: '长按项目，可将其置顶到标签栏' })}</p>
    <div className={styles.searchDock}>
      <button type="button" className={styles.searchPill}
        aria-label={t({ en: 'Search', zh: '搜索' })}
        onClick={() => (openSearch ? openSearch() : navigate('/'))}>
        <SearchIcon size={20} />
        <span>{t({ en: 'Search', zh: '搜索' })}</span>
      </button>
    </div>
  </div>;
}
