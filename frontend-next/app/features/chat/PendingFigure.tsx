import { useLanguage } from '../../lib/language';
import styles from './chat.module.css';

export function PendingFigure({ exercise = false }: { exercise?: boolean }) {
  const t = useLanguage();
  return (
    <div
      className={styles.pendingFigure}
      role="status"
      aria-busy="true"
      aria-label={
        exercise
          ? t({ en: 'Preparing exercise', zh: '正在准备习题' })
          : t({ en: 'Drawing', zh: '正在绘制' })
      }
    >
      {!exercise ? (
        <i data-figure />
      ) : (
        <>
          <i />
          <i />
          <i />
          <i />
          <i />
        </>
      )}
    </div>
  );
}
