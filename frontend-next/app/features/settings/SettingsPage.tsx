import { settingFields } from './settingFields';
import { ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { useMediaQuery } from '@mantine/hooks';
import { useEffect, useRef, useState, type ComponentType } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useLanguage, type Localized } from '../../lib/language';
import { useAccount } from '../auth/session';
import { ProfileAvatar } from '../chat/models';
import { ActionHint } from '../../ui/ActionHint';
import { IconButton } from '../../ui/IconButton';
import {
  AccountIcon,
  ArrowLeftIcon,
  ChevronRightIcon,
  DataIcon,
  DisplayIcon,
  GearIcon,
  MemoryIcon,
  ModelIcon,
  NotificationIcon,
  SearchIcon,
  SecurityIcon,
  XmarkIcon,
  type UiIcon,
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
      {
        id: 'account',
        label: { en: 'Account', zh: '账户' },
        description: {
          en: 'View your account details and manage security.',
          zh: '查看你的账户详情和安全设置。',
        },
        search:
          'profile display name email password security plan usage sign out delete 资料 显示名称 邮箱 密码 安全 方案 用量 退出 注销 删除账户',
        Icon: AccountIcon,
        View: AccountSettingsSection,
      },
      {
        id: 'personalization',
        label: { en: 'Personalization', zh: '个性化' },
        description: {
          en: 'Choose how Socrates responds and what it remembers.',
          zh: '设置 Socrates 的回复方式和记忆。',
        },
        search: 'memory tone custom instructions responses 记忆 语气 自定义指令 回答方式',
        Icon: MemoryIcon,
        View: PersonalizationSettingsSection,
      },
    ],
  },
  {
    label: { en: 'App', zh: '应用' },
    sections: [
      {
        id: 'general',
        label: { en: 'General', zh: '外观与语言' },
        description: {
          en: 'Set the appearance and language of Socrates.',
          zh: '设置 Socrates 的外观和语言。',
        },
        search:
          '常规 theme appearance language math latex light dark system 主题 外观 语言 数学 公式 浅色 深色 跟随系统',
        Icon: GearIcon,
        View: GeneralSettingsSection,
      },
      {
        id: 'display',
        label: { en: 'Display', zh: '阅读与显示' },
        description: {
          en: 'Adjust text, reading width and the chat background.',
          zh: '调整文字、阅读宽度和对话背景。',
        },
        search:
          'font size reading width background canvas grid 字号 字体 大小 阅读 宽度 背景 画布 网格',
        Icon: DisplayIcon,
        View: DisplaySettingsSection,
      },
      {
        id: 'notifications',
        label: { en: 'Notifications', zh: '通知' },
        description: { en: 'Manage notifications in this browser.', zh: '管理此浏览器中的通知。' },
        search: 'push browser tasks permission 推送 浏览器 任务 允许通知',
        Icon: NotificationIcon,
        View: NotificationSettingsSection,
      },
      {
        id: 'models',
        label: { en: 'Models & voice', zh: '模型与语音' },
        description: {
          en: 'Manage your model providers and voice settings.',
          zh: '管理模型提供商和语音设置。',
        },
        search:
          'provider api keys image voice recognition microphone 提供商 服务商 密钥 图片 图片模型 语音 识别 麦克风',
        Icon: ModelIcon,
        View: ModelsSettingsSection,
      },
    ],
  },
  {
    label: { en: 'Data & privacy', zh: '数据与隐私' },
    sections: [
      {
        id: 'permissions',
        label: { en: 'Permissions', zh: '代理访问密钥' },
        description: { en: 'Create or revoke keys for agents.', zh: '创建或撤销代理访问密钥。' },
        search: '权限 agent keys access scopes revoke 代理 密钥 代理密钥 访问 范围 撤销',
        Icon: SecurityIcon,
        View: PermissionsSettingsSection,
      },
      {
        id: 'data',
        label: { en: 'Data controls', zh: '数据与连接' },
        description: {
          en: 'Export your data or manage files and connections.',
          zh: '导出你的数据，管理文件和应用连接。',
        },
        search:
          '数据管理 export download json history files library apps plugins connections 导出 下载 历史 文件 资料库 应用 插件 连接',
        Icon: DataIcon,
        View: DataSettingsSection,
      },
    ],
  },
];
const sections = groups.flatMap((group) => group.sections);

export default function SettingsPage() {
  const t = useLanguage();
  const account = useAccount();
  const navigate = useNavigate();
  const location = useLocation();
  const { section } = useParams<{ section?: string }>();
  const mobile = useMediaQuery('(max-width: 47.999em)');
  const active = isSettingsSection(section) ? section : 'general';
  const detail = sections.find(({ id }) => id === active) ?? sections[0];
  const [search, setSearch] = useState('');
  const title = t({ en: 'Settings', zh: '设置' });
  const searchLabel = t({ en: 'Search settings', zh: '搜索设置' });
  const clearLabel = t({ en: 'Clear search', zh: '清空搜索' });
  const index = Boolean(mobile && !section);
  const showPane = !index;
  const from = (location.state as { settingsFrom?: unknown } | null)?.settingsFrom;
  const returnTo =
    typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') ? from : '/';
  const heading = useRef<HTMLHeadingElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLElement>(null);
  const lastDetail = useRef<SettingsSectionId | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const clearSearch = () => {
    setSearch('');
    input.current?.focus();
  };
  const needle = search.trim().toLowerCase();
  const words = needle.split(/\s+/);
  const hits = needle
    ? Object.values(settingFields).filter(({ label }) =>
        words.every((word) => (label.en + ' ' + label.zh).toLowerCase().includes(word)),
      )
    : [];
  const exact = sections.find(({ label }) => [label.en.toLowerCase(), label.zh].includes(needle));
  const results = sections.flatMap((item): (Section & { target?: string })[] => {
    if (exact) return item === exact ? [item] : [];
    const controls = hits.filter((hit) => hit.section === item.id);
    if (controls.length) return controls.map((hit) => ({ ...item, target: t(hit.label) }));
    const text = [
      item.label.en,
      item.label.zh,
      item.description.en,
      item.description.zh,
      item.search,
    ]
      .join(' ')
      .toLowerCase();
    return words.every((word) => text.includes(word)) ? [item] : [];
  });
  function resultState(target?: string) {
    return { settingsFrom: returnTo, settingTarget: target };
  }
  const { View } = detail;
  const closeLabel = t({ en: 'Close settings', zh: '关闭设置' });
  const detailTitle =
    active === 'general' && !mobile ? t({ en: 'General', zh: '外观' }) : t(detail.label);
  const pageTitle = (
    <h1 id="settings-heading" ref={heading} tabIndex={-1}>
      {index ? title : detailTitle}
    </h1>
  );

  useEffect(() => {
    if (mobile === undefined) return;
    if (showPane) {
      if (section && isSettingsSection(section)) lastDetail.current = section;
      pane.current?.scrollTo(0, 0);
      heading.current?.focus({ preventScroll: true });
    } else if (lastDetail.current) {
      // Returning to the phone index keeps the search and restores its actual row.
      const link = rail.current?.querySelector<HTMLAnchorElement>(
        `[data-section="${lastDetail.current}"]`,
      );
      (link ?? input.current)?.focus();
      lastDetail.current = null;
    } else {
      heading.current?.focus({ preventScroll: true });
    }
  }, [location.key, mobile, section, showPane]);

  useEffect(() => {
    const target = location.state?.settingTarget;
    const root = pane.current;
    if (!showPane || !root || !target || mobile === undefined) return;
    function locate() {
      const row = Array.from(root!.querySelectorAll<HTMLElement>('[data-setting]')).find(
        (el) => el.dataset.setting === target,
      );
      if (!row) return false;
      row.scrollIntoView({ block: 'center' });
      (
        row.querySelector<HTMLElement>(
          'button:not(:disabled),input:not(:disabled),select,textarea,[tabindex="0"]',
        ) ?? row
      ).focus({ preventScroll: true });
      return true;
    }
    if (locate()) return;
    const observer = new MutationObserver(() => {
      if (locate()) observer.disconnect();
    });
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [location.key, location.state, mobile, showPane]);

  return (
    <div className={styles.page} data-index={index || undefined}>
      {mobile && (
        <header className={styles.topbar}>
          <ButtonLink
            as={Link}
            to={index ? returnTo : '/settings'}
            state={location.state}
            color="secondary"
            variant="ghost"
            size="md"
            className={styles.back}
            aria-label={index ? closeLabel : t({ en: 'Back to settings', zh: '返回设置目录' })}
          >
            {index ? <XmarkIcon size={18} /> : <ArrowLeftIcon size={18} />}
          </ButtonLink>
          {pageTitle}
        </header>
      )}
      <nav
        ref={rail}
        className={styles.rail}
        aria-label={title}
        data-filtered={needle ? '' : undefined}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape' && search) {
            event.preventDefault();
            clearSearch();
            return;
          }
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          const links = Array.from(
            event.currentTarget.querySelectorAll<HTMLAnchorElement>('[data-section]'),
          );
          const isSearch = event.target === input.current;
          const current = links.findIndex((link) => link === event.target);
          if (!links.length || (!isSearch && current === -1)) return;
          event.preventDefault();
          const next =
            event.key === 'ArrowDown' ? current + 1 : isSearch ? links.length - 1 : current - 1;
          (links[next] ?? input.current)?.focus();
        }}
      >
        {!mobile && (
          <Link
            to={returnTo}
            state={location.state}
            className={styles.returnLink}
            aria-label={closeLabel}
          >
            <ArrowLeftIcon size={16} />
            {t({ en: 'Back to app', zh: '返回应用' })}
          </Link>
        )}
        <Input
          ref={input}
          className={styles.search}
          type="search"
          variant={mobile ? 'soft' : 'outline'}
          pill
          size={mobile ? '2xl' : 'lg'}
          startAdornment={<SearchIcon size={16} />}
          endAdornment={
            search && (
              <ActionHint label={clearLabel}>
                <IconButton
                  compact
                  className={styles.clearSearch}
                  radius="var(--sc-radius-pill)"
                  aria-label={clearLabel}
                  onClick={clearSearch}
                >
                  <XmarkIcon size={14} />
                </IconButton>
              </ActionHint>
            )
          }
          aria-label={searchLabel}
          placeholder={searchLabel}
          value={search}
          enterKeyHint="go"
          onChange={(event) => setSearch(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (
              event.key !== 'Enter' ||
              event.nativeEvent.isComposing ||
              !needle ||
              !results.length
            )
              return;
            event.preventDefault();
            void navigate(`/settings/${results[0].id}`, { state: resultState(results[0].target) });
          }}
        />
        {!mobile && !needle && account.data && (
          <Link to="/settings/account" state={resultState()} className={styles.profileShortcut}>
            <ProfileAvatar name={account.data.displayName || account.data.email} size={32} />
            <span>
              {account.data.displayName || account.data.email}
              <small>{t({ en: 'Account details', zh: '账户详情' })}</small>
            </span>
            <ChevronRightIcon size={16} aria-hidden />
          </Link>
        )}
        {groups.map(({ label, sections: items }) => {
          const visible = results.filter((result) => items.some((item) => item.id === result.id));
          if (!visible.length) return null;
          return (
            <section key={label.en} className={styles.category}>
              <h2>{t(label)}</h2>
              <div className={styles.categoryRows}>
                {visible.map(({ id, label: entryLabel, description, Icon, target }) => (
                  <Link
                    key={target ?? id}
                    to={`/settings/${id}`}
                    state={resultState(target)}
                    aria-current={
                      id === active &&
                      showPane &&
                      (!target || target === location.state?.settingTarget)
                        ? 'page'
                        : undefined
                    }
                    data-section={id}
                    data-selected={
                      (id === active &&
                        showPane &&
                        (!target || target === location.state?.settingTarget)) ||
                      undefined
                    }
                    className={styles.tab}
                  >
                    <Icon size={mobile ? 18 : 16} className={styles.categoryIcon} />
                    <span>
                      {target ?? t(entryLabel)}
                      {needle && <small>{target ? t(entryLabel) : t(description)}</small>}
                    </span>
                    <ChevronRightIcon size={14} className={styles.categoryChevron} />
                  </Link>
                ))}
              </div>
            </section>
          );
        })}
        {!results.length && (
          <p className={styles.noResults} role="status">
            {t({ en: 'No matching settings', zh: '没有匹配的设置' })}
          </p>
        )}
      </nav>
      {showPane && (
        <div className={styles.panel} ref={pane} role="region" aria-labelledby="settings-heading">
          <div key={active} className={styles.panelContent} data-settings-section={active}>
            {!mobile && (
              <header className={styles.pageIntro}>
                {pageTitle}
                <p>{t(detail.description)}</p>
              </header>
            )}
            <View key={active} />
          </div>
        </div>
      )}
    </div>
  );
}
