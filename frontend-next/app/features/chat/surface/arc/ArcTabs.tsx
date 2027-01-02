import { Tabs } from '@heroui/react/tabs';
import { Activity, useState, type ReactNode } from 'react';
import styles from '../../chat.module.css';

type Props = {
  active: string;
  label: string;
  tabs: readonly { id: string; label: ReactNode }[];
  onChange: (id: string) => void;
  children: ReactNode;
};

// Mount on first visit and suspend effects while preserving local drafts in hidden views.
export function TabView({ visible, children }: { visible: boolean; children: ReactNode }) {
  const [visited, setVisited] = useState(visible);
  if (!visited && visible) setVisited(true);
  if (!visited) return null;
  return <Activity mode={visible ? 'visible' : 'hidden'}>{children}</Activity>;
}

export function ArcTabs({ active, label, tabs, onChange, children }: Props) {
  return (
    <Tabs
      selectedKey={active}
      onSelectionChange={(key) => onChange(String(key))}
      className={styles.surfaceTabs}
    >
      <Tabs.ListContainer className={styles.surfaceTabList}>
        <Tabs.List aria-label={label}>
          {tabs.map((tab) => (
            <Tabs.Tab key={tab.id} id={tab.id} className={styles.surfaceTabTarget}>
              {tab.label}
              <Tabs.Indicator />
            </Tabs.Tab>
          ))}
        </Tabs.List>
      </Tabs.ListContainer>
      <Tabs.Panel id={active} className={styles.surfaceTabPanel} shouldForceMount>
        {children}
      </Tabs.Panel>
    </Tabs>
  );
}
