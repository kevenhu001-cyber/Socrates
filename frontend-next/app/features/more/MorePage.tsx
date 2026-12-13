import type { ReactElement } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router';
import { useLanguage } from '../../lib/language';
import { SearchIcon } from '../../ui/icons';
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

export default function MorePage() {
  const t = useLanguage();
  const navigate = useNavigate();
  const openSearch = useOutletContext<WorkspaceOutletContext | undefined>()?.openSearch;

  return <div className={styles.page}>
    <div className={styles.grid}>
      {items.map((item) => (
        <Link key={item.path} to={item.path} className={styles.card}>
          <span className={styles.cardTitle}>{t(item.title)}</span>
          <span className={styles.cardIcon}><item.Glyph /></span>
        </Link>
      ))}
    </div>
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
