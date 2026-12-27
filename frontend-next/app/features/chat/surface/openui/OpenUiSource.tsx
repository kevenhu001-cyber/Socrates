import { Button } from '@heroui/react/button';
import { useState } from 'react';
import { useLanguage } from '../../../../lib/language';
import { Modal } from '../../../../ui/Modal';
import { CodeIcon } from '../../../../ui/icons';
import styles from '../../chat.module.css';

/** Only offered alongside recovery actions when a result failed to render. */
export function OpenUiSource({ source }: { source: string }) {
  const t = useLanguage();
  const [opened, setOpened] = useState(false);
  const label = t({ en: 'View source', zh: '查看源码' });
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        isIconOnly
        aria-label={label}
        onPress={() => setOpened(true)}
      >
        <CodeIcon size={16} />
      </Button>
      <Modal opened={opened} onClose={() => setOpened(false)} title={label} size="lg">
        <pre className={styles.surfaceDefinitionCode} tabIndex={0}>
          <code>{source}</code>
        </pre>
      </Modal>
    </>
  );
}
