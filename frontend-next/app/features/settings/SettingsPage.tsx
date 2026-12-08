import { useEffect, useRef, type ComponentType } from 'react';
import { Tabs } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import {
  Bell, Cpu, Database, MessageCircle, Settings, ShieldCheck, UserRound, type LucideIcon,
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router';
import { useLanguage, type Localized } from '../../lib/language';
import { AccountSettingsSection } from './AccountSettingsSection';
import { DataSettingsSection } from './DataSettingsSection';
import { GeneralSettingsSection } from './GeneralSettingsSection';
import { ModelsSettingsSection } from './ModelsSettingsSection';
import { NotificationSettingsSection } from './NotificationSettingsSection';
import { PermissionsSettingsSection } from './PermissionsSettingsSection';
import { PersonalizationSettingsSection } from './PersonalizationSettingsSection';
import { isSettingsSection, type SettingsSectionId } from './settings.types';
import styles from './settings.module.css';

const sections: ReadonlyArray<{
  id: SettingsSectionId; label: Localized; Icon: LucideIcon; View: ComponentType;
}> = [
  { id: 'general', label: { en: 'General', zh: '常规' }, Icon: Settings, View: GeneralSettingsSection },
  { id: 'notifications', label: { en: 'Notifications', zh: '通知' }, Icon: Bell, View: NotificationSettingsSection },
  { id: 'personalization', label: { en: 'Personalization', zh: '个性化' }, Icon: MessageCircle, View: PersonalizationSettingsSection },
  { id: 'models', label: { en: 'Models', zh: '模型' }, Icon: Cpu, View: ModelsSettingsSection },
  { id: 'account', label: { en: 'Account', zh: '账户' }, Icon: UserRound, View: AccountSettingsSection },
  { id: 'data', label: { en: 'Data controls', zh: '数据管理' }, Icon: Database, View: DataSettingsSection },
  { id: 'permissions', label: { en: 'Permissions', zh: '权限' }, Icon: ShieldCheck, View: PermissionsSettingsSection },
];

export default function SettingsPage() {
  const t = useLanguage();
  const navigate = useNavigate();
  const { section } = useParams<{ section?: string }>();
  const active = isSettingsSection(section) ? section : 'general';
  const wide = useMediaQuery('(min-width: 64em)');
  const rail = useRef<HTMLDivElement>(null);
  const selected = useRef<HTMLButtonElement>(null);
  const title = t({ en: 'Settings', zh: '设置' });

  useEffect(() => {
    if (wide || !rail.current || !selected.current) return;
    // Reveal a deep-linked tab without scrolling the settings form vertically.
    const outer = rail.current.getBoundingClientRect();
    const inner = selected.current.getBoundingClientRect();
    if (inner.left < outer.left) rail.current.scrollLeft += inner.left - outer.left;
    else if (inner.right > outer.right) rail.current.scrollLeft += inner.right - outer.right;
  }, [active, wide, t]);

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>{title}</h1>
      <Tabs
        className={styles.layout}
        value={active}
        onChange={(value) => {
          if (value && value !== active && isSettingsSection(value)) {
            void navigate(value === 'general' ? '/settings' : `/settings/${value}`);
          }
        }}
        orientation={wide ? 'vertical' : 'horizontal'}
        unstyled
        keepMounted={false}
      >
        <Tabs.List ref={rail} className={styles.rail} aria-label={title}>
          {sections.map(({ id, label, Icon }) => (
            <Tabs.Tab
              key={id} value={id} ref={id === active ? selected : undefined}
              className={styles.tab} leftSection={<Icon size={18} strokeWidth={1.7} aria-hidden />}
            >
              {t(label)}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        {sections.map(({ id, label, View }) => (
          <Tabs.Panel key={id} value={id} className={styles.panel}>
            <h2 className={styles.paneTitle}>{t(label)}</h2>
            <View />
          </Tabs.Panel>
        ))}
      </Tabs>
    </div>
  );
}
