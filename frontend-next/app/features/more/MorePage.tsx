import type { ReactElement } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router';
import { useLanguage } from '../../lib/language';
import {
  ChevronRightIcon,
  ExamsIcon,
  GearIcon,
  LibraryIcon,
  PluginsIcon,
  ProjectsIcon,
  ScheduledIcon,
  SearchIcon,
} from '../../ui/icons';
import type { WorkspaceOutletContext } from '../../routes/workspace';
import { DirectoryHeader } from '../workspace/DirectoryFrame';
import directory from '../workspace/directory.module.css';
import { ExamsGlyph, LibraryGlyph, PluginsGlyph, ProjectsGlyph, ScheduledGlyph } from './moreIcons';
import styles from './more.module.css';

type MoreItem = {
  path: string;
  title: { en: string; zh: string };
  description: { en: string; zh: string };
  Icon: typeof LibraryIcon;
  Glyph: () => ReactElement;
};

/* Desktop reads as a directory index like the other sections; the phone keeps
   the reference launcher grid with its artwork glyphs. */
const items: MoreItem[] = [
  {
    path: '/library',
    title: { en: 'Library', zh: '资料空间' },
    description: {
      en: 'Files you uploaded and artifacts generated in chats.',
      zh: '已上传的文件和对话中生成的产物。',
    },
    Icon: LibraryIcon,
    Glyph: LibraryGlyph,
  },
  {
    path: '/projects',
    title: { en: 'Projects', zh: '项目' },
    description: {
      en: 'Group related chats and keep instructions in one place.',
      zh: '把相关对话分组，并将指令集中保存。',
    },
    Icon: ProjectsIcon,
    Glyph: ProjectsGlyph,
  },
  {
    path: '/plugins',
    title: { en: 'Plugins', zh: '插件' },
    description: {
      en: 'Connect apps and let Socrates use their tools.',
      zh: '连接应用，让 Socrates 使用它们的工具。',
    },
    Icon: PluginsIcon,
    Glyph: PluginsGlyph,
  },
  {
    path: '/exam',
    title: { en: 'Exams', zh: '考试' },
    description: {
      en: 'Generate a practice exam and review saved answers.',
      zh: '生成练习考试并复习已保存的答案。',
    },
    Icon: ExamsIcon,
    Glyph: ExamsGlyph,
  },
  {
    path: '/scheduled',
    title: { en: 'Scheduled tasks', zh: '定时任务' },
    description: {
      en: 'Plan a recurring task and let Socrates run it.',
      zh: '安排重复任务，让 Socrates 自动执行。',
    },
    Icon: ScheduledIcon,
    Glyph: ScheduledGlyph,
  },
  {
    path: '/settings',
    title: { en: 'Settings', zh: '设置' },
    description: { en: 'Appearance, language, models and privacy.', zh: '外观、语言、模型与隐私。' },
    Icon: GearIcon,
    Glyph: () => <GearIcon size={32} aria-hidden />,
  },
];

export default function MorePage() {
  const t = useLanguage();
  const navigate = useNavigate();
  const openSearch = useOutletContext<WorkspaceOutletContext | undefined>()?.openSearch;

  return (
    <div className={`${directory.page} ${styles.page}`}>
      <div className={styles.heading}>
        <DirectoryHeader title={t({ en: 'More', zh: '更多' })} />
      </div>
      <nav className={styles.list} aria-label={t({ en: 'More sections', zh: '更多栏目' })}>
        {items.map((item) => (
          <Link
            key={item.path}
            to={item.path}
            viewTransition={item.path !== '/plugins'}
            className={styles.row}
          >
            <span className={styles.icon}>
              <item.Icon size={20} />
            </span>
            <span className={styles.text}>
              <span className={styles.title}>{t(item.title)}</span>
              <span className={styles.description}>{t(item.description)}</span>
            </span>
            <span className={styles.glyph}>
              <item.Glyph />
            </span>
            <ChevronRightIcon size={16} className={styles.chevron} />
          </Link>
        ))}
      </nav>
      <div className={styles.searchDock}>
        <button
          type="button"
          className={styles.searchPill}
          aria-label={t({ en: 'Search', zh: '搜索' })}
          onClick={() => (openSearch ? openSearch() : void navigate('/', { viewTransition: true }))}
        >
          <SearchIcon size={20} />
          <span>{t({ en: 'Search', zh: '搜索' })}</span>
        </button>
      </div>
    </div>
  );
}
