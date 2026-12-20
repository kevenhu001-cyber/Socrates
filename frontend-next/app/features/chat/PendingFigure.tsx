import { useLanguage } from '../../lib/language';
import styles from './chat.module.css';

export function PendingFigure({ exercise = false }: { exercise?: boolean }) {
  const t = useLanguage();
  return (
    <div
      className={styles.pendingFigure}
      data-exercise={exercise || undefined}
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
          <i data-meta />
          <i data-question />
          <i data-choice />
          <i data-choice />
          <i data-choice />
        </>
      )}
    </div>
  );
}
