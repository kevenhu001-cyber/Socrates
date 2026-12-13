import { ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { useMediaQuery } from '@mantine/hooks';
import { useEffect, useRef, useState, type ComponentType } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useLanguage, type Localized } from '../../lib/language';
import {
  AccountIcon, ArrowLeftIcon, ChevronRightIcon, DataIcon, DisplayIcon, GearIcon, MemoryIcon,
  ModelIcon, NotificationIcon, SearchIcon, SecurityIcon, XmarkIcon, type UiIcon,
} from '../../ui/icons';
import { AccountSettingsSection } from './AccountSettingsSection';
import { DataSettingsSection } from './DataSettingsSection';
import { DisplaySettingsSection, GeneralSettingsSection } from './GeneralSettingsSection';
import { ModelsSettingsSection } from './ModelsSettingsSection';
import { NotificationSettingsSection } from './NotificationSettingsSection';
import { PermissionsSettingsSection } from './PermissionsSettingsSection';
import { PersonalizationSettingsSection } from './PersonalizationSettingsSection';
import { isSettingsSection, type SettingsSectionId } from './settings.types';
import styles from './settings.module.css';

interface Section {
  id: SettingsSectionId;
  label: Localized;
  description: Localized;
  search: string;
  Icon: UiIcon;
  View: ComponentType;
}

const groups: { label: Localized; sections: Section[] }[] = [
  {
    label: { en: 'Account', zh: '账户' },
    sections: [
      { id: 'account', label: { en: 'Account', zh: '账户' },
        description: { en: 'View your account details and manage security.', zh: '查看你的账户详情和安全设置。' },
        search: 'profile email password security avatar 资料 邮箱 密码 安全 头像', Icon: AccountIcon, View: AccountSettingsSection },
      { id: 'personalization', label: { en: 'Personalization', zh: '个性化' },
        description: { en: 'Choose how Socrates responds and what it remembers.', zh: '设置 Socrates 的回复方式和记忆。' },
        search: 'memory instructions 记忆 指令', Icon: MemoryIcon, View: PersonalizationSettingsSection },
    ],
  },
  {
    label: { en: 'App', zh: '应用' },
    sections: [
      { id: 'general', label: { en: 'General', zh: '常规' },
        description: { en: 'Set the appearance and language of Socrates.', zh: '设置 Socrates 的外观和语言。' },
        search: 'theme appearance language math 主题 外观 语言 数学', Icon: GearIcon, View: GeneralSettingsSection },
      { id: 'display', label: { en: 'Display', zh: '显示' },
        description: { en: 'Adjust text, reading width and the chat background.', zh: '调整文字、阅读宽度和对话背景。' },
        search: 'font size reading width 字号 阅读 宽度', Icon: DisplayIcon, View: DisplaySettingsSection },
      { id: 'notifications', label: { en: 'Notifications', zh: '通知' },
        description: { en: 'Manage notifications in this browser.', zh: '管理此浏览器中的通知。' },
        search: 'push browser 推送 浏览器', Icon: NotificationIcon, View: NotificationSettingsSection },
      { id: 'models', label: { en: 'Models & voice', zh: '模型与语音' },
        description: { en: 'Manage your model providers and voice settings.', zh: '管理模型提供商和语音设置。' },
        search: 'provider api keys 提供商 密钥', Icon: ModelIcon, View: ModelsSettingsSection },
    ],
  },
  {
    label: { en: 'Data & privacy', zh: '数据与隐私' },
    sections: [
      { id: 'permissions', label: { en: 'Permissions', zh: '权限' },
        description: { en: 'Manage app connections and device access.', zh: '管理应用连接和设备访问权限。' },
        search: 'apps connections microphone 应用 连接 麦克风', Icon: SecurityIcon, View: PermissionsSettingsSection },
      { id: 'data', label: { en: 'Data controls', zh: '数据管理' },
        description: { en: 'Export your data or manage files and connections.', zh: '导出你的数据，管理文件和应用连接。' },
        search: 'export history archive 导出 历史 归档', Icon: DataIcon, View: DataSettingsSection },
    ],
  },
];
const sections = groups.flatMap((group) => group.sections);

export default function SettingsPage() {
  const t = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const { section } = useParams<{ section?: string }>();
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const active = isSettingsSection(section) ? section : 'general';
  const detail = sections.find(({ id }) => id === active) ?? sections[0];
  const [search, setSearch] = useState('');
  const title = t({ en: 'Settings', zh: '设置' });
  const searchLabel = t({ en: 'Search settings', zh: '搜索设置' });
  const index = Boolean(mobile && !section);
  const showPane = !index;
  const from = (location.state as { settingsFrom?: unknown } | null)?.settingsFrom;
  const returnTo = typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') ? from : '/';
  const heading = useRef<HTMLHeadingElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLElement>(null);
  const lastDetail = useRef<SettingsSectionId | null>(null);
  const needle = search.trim().toLowerCase();
  const matches = (entry: Section) =>
    !needle || `${entry.label.en} ${entry.label.zh} ${entry.search}`.toLowerCase().includes(needle);
  const firstResult = sections.find(matches);
  const { View } = detail;
  const closeLabel = t({ en: 'Close settings', zh: '关闭设置' });
  const pageTitle = <h1 id="settings-heading" ref={heading} tabIndex={-1}>{index ? title : t(detail.label)}</h1>;

  useEffect(() => {
    if (mobile === undefined) return;
    if (showPane) {
      if (section && isSettingsSection(section)) lastDetail.current = section;
      pane.current?.scrollTo(0, 0);
      heading.current?.focus({ preventScroll: true });
    } else if (lastDetail.current) {
      // Returning to the phone index keeps the search and restores its actual row.
      const link = rail.current?.querySelector<HTMLAnchorElement>(`[data-section="${lastDetail.current}"]`);
      (link ?? heading.current)?.focus();
      lastDetail.current = null;
    }
  }, [active, mobile, section, showPane]);

  return (
    <div className={styles.page} data-index={index || undefined}>
      {mobile && <header className={styles.topbar}>
        <ButtonLink as={Link} to={index ? returnTo : '/settings'} state={location.state}
          color="secondary" variant="ghost" size="md" className={styles.back}
          aria-label={index ? closeLabel : t({ en: 'Back to settings', zh: '返回设置目录' })}>
          {index ? <XmarkIcon size={18} /> : <ArrowLeftIcon size={18} />}
        </ButtonLink>
        {pageTitle}
      </header>}
      <nav ref={rail} className={styles.rail} aria-label={title}>
        {!mobile && <Link to={returnTo} state={location.state} className={styles.returnLink} aria-label={closeLabel}>
          <ArrowLeftIcon size={16} />{t({ en: 'Back to app', zh: '返回应用' })}
        </Link>}
        <Input type="search" variant={mobile ? 'soft' : 'outline'} pill size={mobile ? 'lg' : 'md'} startAdornment={<SearchIcon size={16} />}
          aria-label={searchLabel} placeholder={searchLabel} value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing || !needle || !firstResult) return;
            event.preventDefault();
            void navigate(`/settings/${firstResult.id}`, { state: location.state });
          }} />
        {groups.map(({ label, sections: items }) => {
          const visible = items.filter(matches);
          if (!visible.length) return null;
          return <section key={label.en} className={styles.category}>
            <h2>{t(label)}</h2>
            <div className={styles.categoryRows}>
              {visible.map(({ id, label: entryLabel, Icon }) => (
                <Link key={id} to={`/settings/${id}`} state={location.state}
                  aria-current={id === active && showPane ? 'page' : undefined}
                  data-section={id} data-selected={id === active && showPane || undefined} className={styles.tab}>
                  <Icon size={mobile ? 18 : 16} className={styles.categoryIcon} /><span>{t(entryLabel)}</span>
                  <ChevronRightIcon size={14} className={styles.categoryChevron} />
                </Link>
              ))}
            </div>
          </section>;
        })}
        {!firstResult && <p className={styles.noResults} role="status">
          {t({ en: 'No matching settings', zh: '没有匹配的设置' })}
        </p>}
      </nav>
      {showPane && <div className={styles.panel} ref={pane} role="region" aria-labelledby="settings-heading">
        <div className={styles.panelContent}>
          {!mobile && <header className={styles.pageIntro}>
            {pageTitle}
            <p>{t(detail.description)}</p>
          </header>}
          <View key={active} />
        </div>
      </div>}
    </div>
  );
}
