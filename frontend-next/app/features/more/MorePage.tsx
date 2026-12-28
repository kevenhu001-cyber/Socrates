import { Button as HeroButton } from '@heroui/react/button';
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
  type UiIcon,
} from '../../ui/icons';
import type { WorkspaceOutletContext } from '../../routes/workspace';
import { DirectoryHeader } from '../workspace/DirectoryFrame';
import directory from '../workspace/directory.module.css';
import styles from './more.module.css';

type MoreItem = {
  path: string;
  title: { en: string; zh: string };
  description: { en: string; zh: string };
  Glyph: UiIcon;
};
const items: MoreItem[] = [
  {
    path: '/library',
    title: { en: 'Library', zh: '资料空间' },
    description: {
      en: 'Files you uploaded and artifacts generated in chats.',
      zh: '已上传的文件和对话中生成的产物。',
    },
    Glyph: LibraryIcon,
  },
  {
    path: '/projects',
    title: { en: 'Projects', zh: '项目' },
    description: {
      en: 'Group related chats and keep instructions in one place.',
      zh: '把相关对话分组，并将指令集中保存。',
    },
    Glyph: ProjectsIcon,
  },
  {
    path: '/plugins',
    title: { en: 'Plugins', zh: '插件' },
    description: {
      en: 'Connect apps and let Socrates use their tools.',
      zh: '连接应用，让 Socrates 使用它们的工具。',
    },
    Glyph: PluginsIcon,
  },
  {
    path: '/exam',
    title: { en: 'Exams', zh: '考试' },
    description: {
      en: 'Generate a practice exam and review saved answers.',
      zh: '生成练习考试并复习已保存的答案。',
    },
    Glyph: ExamsIcon,
  },
  {
    path: '/scheduled',
    title: { en: 'Scheduled tasks', zh: '定时任务' },
    description: {
      en: 'Plan a recurring task and let Socrates run it.',
      zh: '安排重复任务，让 Socrates 自动执行。',
    },
    Glyph: ScheduledIcon,
  },
  {
    path: '/settings',
    title: { en: 'Settings', zh: '设置' },
    description: {
      en: 'Appearance, language, models and privacy.',
      zh: '外观、语言、模型与隐私。',
    },
    Glyph: GearIcon,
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
        {items.map((item) => {
          const title = t(item.title);
          const descriptionId = `more-${item.path.slice(1)}-description`;
          return (
            <Link
              key={item.path}
              to={item.path}
              prefetch="intent"
              className={styles.row}
              aria-label={title}
              aria-describedby={descriptionId}
            >
              <span className={styles.icon}>
                <item.Glyph size={22} aria-hidden />
              </span>
              <span className={styles.text}>
                <span className={styles.title}>{title}</span>
                <span id={descriptionId} className={styles.description}>
                  {t(item.description)}
                </span>
              </span>
              <ChevronRightIcon size={16} className={styles.chevron} />
            </Link>
          );
        })}
      </nav>
      <div className={styles.searchDock}>
        <HeroButton
          variant="ghost"
          type="button"
          className={styles.searchPill}
          aria-label={t({ en: 'Search', zh: '搜索' })}
          onPress={() => (openSearch ? openSearch() : void navigate('/'))}
        >
          <SearchIcon size={20} />
          <span>{t({ en: 'Search', zh: '搜索' })}</span>
        </HeroButton>
      </div>
    </div>
  );
}
