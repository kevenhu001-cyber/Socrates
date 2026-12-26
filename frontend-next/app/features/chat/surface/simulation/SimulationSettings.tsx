import { Select as HeroSelectField } from '../../../../ui/Select';
import { Typography } from '@heroui/react/typography';

import type { DemonstrationDiagnostics } from '@socrates/core/demonstration';
import { useLanguage, type Localized } from '../../../../lib/language';
import panel from '../../chat.module.css';
import type { PlotDensity, SolverControls, SolverOptions } from './protocol';
import SolverEditor from './SolverEditor';
import styles from './simulationSettings.module.css';
import { formatValue } from './valueFormat';

const diagnosticsLabels = {
  method: { en: 'Method', zh: '求解方法' },
  acceptedSteps: { en: 'Accepted steps', zh: '接受步数' },
  rejectedSteps: { en: 'Rejected steps', zh: '拒绝步数' },
  events: { en: 'Events', zh: '事件数' },
  derivativeEvaluations: { en: 'Derivative evaluations', zh: '导数求值次数' },
  maxLocalError: { en: 'Peak accepted local error ratio', zh: '接受步的最大局部误差比' },
  minStep: { en: 'Smallest step (s)', zh: '最小步长（秒）' },
  maxStep: { en: 'Largest step (s)', zh: '最大步长（秒）' },
  gridNodes: { en: 'Grid nodes', zh: '网格节点数' },
  storedValues: { en: 'Stored values', zh: '存储值数量' },
  iterations: { en: 'Iterations', zh: '迭代次数' },
  relativeResidual: { en: 'Relative residual', zh: '相对残差' },
  absoluteResidual: { en: 'Absolute residual', zh: '绝对残差' },
  diffusionCFL: { en: 'Diffusion CFL', zh: '扩散 CFL 数' },
  transportCFL: { en: 'Transport CFL', zh: '输运 CFL 数' },
  analysisSamples: { en: 'Analysis samples', zh: '分析采样点数' },
  eigenResidual: { en: 'Eigen residual', zh: '特征分解残差' },
} satisfies Partial<Record<keyof DemonstrationDiagnostics, Localized>>;

export default function SimulationSettings({
  density,
  onDensity,
  diagnostics,
  solverControls,
  solver,
  onSolver,
}: {
  density: PlotDensity;
  onDensity?: (density: PlotDensity) => void;
  diagnostics?: DemonstrationDiagnostics;
  solverControls?: SolverControls;
  solver?: SolverOptions;
  onSolver: (options?: SolverOptions) => void;
}) {
  const t = useLanguage();
  if (!onDensity && !diagnostics && !solverControls) return null;
  return (
    <details className={`${panel.surfaceAccordionItem} ${styles.settings}`}>
      <summary>{t({ en: 'Simulation settings', zh: '仿真设置' })}</summary>
      <div
        className={['flex flex-col', panel.surfaceAccordionBody].filter(Boolean).join(' ')}
        style={{ gap: 'var(--sc-sp-3)' }}
      >
        {solverControls && (
          <SolverEditor controls={solverControls} solver={solver} onApply={onSolver} />
        )}
        {onDensity && (
          <HeroSelectField
            allowDeselect={false}
            onChange={(next) => {
              if (next === null) return;
              const value = Number(next);
              if (value === 1 || value === 2 || value === 4) onDensity(value);
            }}
            label={t({ en: 'Curve sampling', zh: '曲线采样' })}
            description={t({
              en: 'Adds points to continuous curves. The solver and discrete samples stay the same.',
              zh: '为连续曲线增加采样点。求解器和离散采样保持不变。',
            })}
            value={String(density)}
            data={[
              { value: '1', label: t({ en: 'Standard', zh: '标准' }) },
              { value: '2', label: '2×' },
              { value: '4', label: '4×' },
            ]}
          />
        )}
        {diagnostics && (
          <>
            <Typography.Paragraph size="sm" style={{ fontWeight: 500 }}>
              {t({ en: 'Solver statistics', zh: '求解统计' })}
            </Typography.Paragraph>
            <dl className={styles.stats}>
              {Object.entries(diagnosticsLabels).map(([key, label]) => {
                const value = diagnostics[key as keyof typeof diagnosticsLabels];
                if (value === undefined || (typeof value === 'number' && !Number.isFinite(value)))
                  return null;
                return (
                  <div key={key}>
                    <dt>{t(label)}</dt>
                    <dd>{typeof value === 'number' ? formatValue(value, 6) : value}</dd>
                  </div>
                );
              })}
            </dl>
            {diagnostics.maxLocalError !== undefined && (
              <Typography.Paragraph size="xs" color="muted">
                {t({
                  en: 'The local error ratio is measured per step. Check convergence across runs to assess the trajectory.',
                  zh: '局部误差比按单步估算。判断整条轨迹的精度时，可比较不同步长或容差下的收敛情况。',
                })}
              </Typography.Paragraph>
            )}
          </>
        )}
      </div>
    </details>
  );
}
