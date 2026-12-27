import { useLanguage } from '../../lib/language';
import figureStyles from './figureContent.module.css';

export function PendingFigure({ exercise = false }: { exercise?: boolean }) {
  const t = useLanguage();
  return (
    <div
      className={figureStyles.pendingFigure}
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
