import { useLanguage } from '../../../../lib/language';
import styles from '../../chat.module.css';

export function OpenUiSource({ source }: { source: string }) {
  const t = useLanguage();
  return (
    <details className={styles.surfaceAccordionItem}>
      <summary>{t({ en: 'OpenUI source', zh: 'OpenUI 源码' })}</summary>
      <div className={styles.surfaceAccordionBody}>
        <pre className={styles.vizFallback}>
          <code>{source}</code>
        </pre>
      </div>
    </details>
  );
}
