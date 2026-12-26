import { Button as HeroButton } from '@heroui/react/button';
import { Select as HeroSelectField } from '../../../../ui/Select';
import { Typography } from '@heroui/react/typography';
import { Table } from '@heroui/react/table';
import { TextInput } from '../../../../ui/Fields';

import { SegmentedControl } from '../../../../ui/ChoiceControls';

import type { DemonstrationParameter } from '@socrates/core/demonstration';
import { useEffect, useRef, useState } from 'react';
import { downloadCsvRows } from '../../../../lib/download';
import { useLanguage } from '../../../../lib/language';
import { FigureStatus } from '../../viz/FigureCard';
import ParameterHeatmap from './ParameterHeatmap';
import type {
  RawSource,
  Scan2DInput,
  Scan2DPoint,
  ScanInput,
  ScanMetric,
  ScanMode,
  ScanPoint,
  SimulationReply,
  SimulationRequest,
} from './protocol';
import { MAX_SCAN_POINTS } from './protocol';
import { scanAxis } from './scanMath';
import styles from './simulationExperiment.module.css';
import { SimulationView } from './SimulationViews';
import { formatValue } from './valueFormat';

const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

type Result1D = {
  request: ScanInput;
  points: ScanPoint[];
  elapsedMs: number;
  cached: boolean;
};
type Result2D = {
  request: Scan2DInput;
  points: Scan2DPoint[];
  elapsedMs: number;
  cached: boolean;
};

function parseDraft(text: string) {
  const trimmed = text.trim();
  return DECIMAL.test(trimmed) ? Number(trimmed) : Number.NaN;
}

function scanRequest(pending: {
  id: number;
  mode: ScanMode;
  request: ScanInput | Scan2DInput;
}): SimulationRequest {
  return pending.mode === '1d'
    ? { ...(pending.request as ScanInput), type: 'scan', id: pending.id }
    : { ...(pending.request as Scan2DInput), type: 'scan2d', id: pending.id };
}

export default function ParameterScan({
  source,
  parameters,
  metrics,
  input,
  initialScan,
  initialScan2D,
  initialMode,
  onSnapshot,
  title,
}: {
  source: RawSource;
  parameters: DemonstrationParameter[];
  metrics: ScanMetric[];
  input: Omit<ScanInput, 'config'>;
  initialScan?: ScanInput;
  initialScan2D?: Scan2DInput;
  initialMode?: ScanMode;
  onSnapshot: (mode: ScanMode, scan: ScanInput | Scan2DInput) => void;
  title: string;
}) {
  const t = useLanguage();
  const metricKey = (metric: Pick<ScanMetric, 'view' | 'metric'>) =>
    `${metric.view}:${metric.metric}`;
  const adjustable = parameters.filter(
    (parameter) => Number.isFinite(parameter.max - parameter.min) && parameter.max > parameter.min,
  );
  const initialOne =
    initialScan && adjustable.some(({ id }) => id === initialScan.config.parameter)
      ? initialScan
      : undefined;
  const initialTwo =
    initialScan2D &&
    initialScan2D.config.xParameter !== initialScan2D.config.yParameter &&
    adjustable.some(({ id }) => id === initialScan2D.config.xParameter) &&
    adjustable.some(({ id }) => id === initialScan2D.config.yParameter)
      ? initialScan2D
      : undefined;
  const can2d = adjustable.length >= 2;
  const first = adjustable[0];
  const initialX = adjustable.find(({ id }) => id === initialTwo?.config.xParameter) ?? first;
  const initialY =
    adjustable.find(({ id }) => id === initialTwo?.config.yParameter && id !== initialX?.id) ??
    adjustable.find(({ id }) => id !== initialX?.id) ??
    first;

  const [mode, setMode] = useState<ScanMode>(initialMode === '2d' && can2d ? '2d' : '1d');
  const [oneParameterId, setOneParameterId] = useState(
    initialOne?.config.parameter ?? first?.id ?? '',
  );
  const [selection1, setSelection1] = useState(
    initialOne ? metricKey(initialOne.config) : metricKey(metrics[0] ?? { view: 0, metric: 0 }),
  );
  const [oneMin, setOneMin] = useState(String(initialOne?.config.min ?? first?.min ?? 0));
  const [oneMax, setOneMax] = useState(String(initialOne?.config.max ?? first?.max ?? 0));
  const [oneCount, setOneCount] = useState(String(initialOne?.config.count ?? 5));

  const [xParameterId, setXParameterId] = useState(initialX?.id ?? '');
  const [yParameterId, setYParameterId] = useState(initialY?.id ?? '');
  const [selection2, setSelection2] = useState(
    initialTwo ? metricKey(initialTwo.config) : metricKey(metrics[0] ?? { view: 0, metric: 0 }),
  );
  const [xMin, setXMin] = useState(String(initialTwo?.config.xMin ?? initialX?.min ?? 0));
  const [xMax, setXMax] = useState(String(initialTwo?.config.xMax ?? initialX?.max ?? 0));
  const [xCount, setXCount] = useState(String(initialTwo?.config.xCount ?? 5));
  const [yMin, setYMin] = useState(String(initialTwo?.config.yMin ?? initialY?.min ?? 0));
  const [yMax, setYMax] = useState(String(initialTwo?.config.yMax ?? initialY?.max ?? 0));
  const [yCount, setYCount] = useState(String(initialTwo?.config.yCount ?? 5));

  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number }>();
  const [result1d, setResult1d] = useState<Result1D>();
  const [result2d, setResult2d] = useState<Result2D>();
  const workerRef = useRef<Worker | null>(null);
  const readyRef = useRef(false);
  const pendingRef = useRef<{
    id: number;
    mode: ScanMode;
    request: ScanInput | Scan2DInput;
  } | null>(null);
  const nextId = useRef(0);
  const onSnapshotRef = useRef(onSnapshot);
  onSnapshotRef.current = onSnapshot;
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(
    () => () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    },
    [],
  );

  if (!first || !metrics.length) return null;

  const oneParameter = adjustable.find(({ id }) => id === oneParameterId) ?? first;
  const oneMetric = metrics.find((entry) => metricKey(entry) === selection1) ?? metrics[0]!;
  const xParameter = adjustable.find(({ id }) => id === xParameterId) ?? first;
  const yParameter =
    adjustable.find(({ id }) => id === yParameterId && id !== xParameter.id) ??
    adjustable.find(({ id }) => id !== xParameter.id) ??
    first;
  const twoMetric = metrics.find((entry) => metricKey(entry) === selection2) ?? metrics[0]!;

  const metricName = (entry: ScanMetric) =>
    entry.label ??
    t({
      en: `Metric ${entry.view + 1}.${entry.metric + 1}`,
      zh: `指标 ${entry.view + 1}.${entry.metric + 1}`,
    });
  const axisTitle = (parameter: DemonstrationParameter) =>
    [parameter.label || parameter.id, parameter.unit].filter(Boolean).join(' ');
  const metricTitle = (metric: ScanMetric) =>
    [metricName(metric), metric.unit].filter(Boolean).join(' ');

  const clearWorker = () => {
    workerRef.current?.terminate();
    workerRef.current = null;
    readyRef.current = false;
    pendingRef.current = null;
    setBusy(false);
    setProgress(undefined);
  };

  const fail = (message: string, worker?: Worker) => {
    worker?.terminate();
    if (!worker || workerRef.current === worker) workerRef.current = null;
    readyRef.current = false;
    pendingRef.current = null;
    setBusy(false);
    setProgress(undefined);
    setError(message || tRef.current({ en: 'The parameter scan failed.', zh: '参数扫描失败。' }));
  };

  const ensureWorker = () => {
    const existing = workerRef.current;
    if (existing) return existing;
    const worker = new Worker(new URL('./simulation.worker.ts', import.meta.url), {
      type: 'module',
    });
    workerRef.current = worker;
    readyRef.current = false;
    worker.onerror = (event) => {
      if (workerRef.current !== worker) return;
      fail(event.message, worker);
    };
    worker.onmessage = ({ data }: MessageEvent<SimulationReply>) => {
      if (workerRef.current !== worker) return;
      if (data.type === 'ready') {
        readyRef.current = true;
        const pending = pendingRef.current;
        if (pending) {
          try {
            worker.postMessage(scanRequest(pending));
          } catch (err) {
            fail(err instanceof Error ? err.message : '', worker);
          }
        }
        return;
      }
      const pending = pendingRef.current;
      if (!pending) return;
      if (data.type === 'scan-progress') {
        if (data.id === undefined || data.id === pending.id)
          setProgress({ done: data.done, total: data.total });
        return;
      }
      if (data.id !== undefined && data.id !== pending.id) return;
      if (data.type === 'error') {
        fail(data.detail, worker);
        return;
      }
      if (data.type === 'scan' && pending.mode === '1d') {
        const request = pending.request as ScanInput;
        pendingRef.current = null;
        setResult1d({
          request,
          points: data.points,
          elapsedMs: data.elapsedMs,
          cached: data.cached,
        });
        onSnapshotRef.current('1d', request);
        setBusy(false);
        setProgress(undefined);
      } else if (data.type === 'scan2d' && pending.mode === '2d') {
        const request = pending.request as Scan2DInput;
        pendingRef.current = null;
        setResult2d({
          request,
          points: data.points,
          elapsedMs: data.elapsedMs,
          cached: data.cached,
        });
        onSnapshotRef.current('2d', request);
        setBusy(false);
        setProgress(undefined);
      }
    };
    worker.postMessage({ type: 'init', source } satisfies SimulationRequest);
    return worker;
  };

  const run = (nextMode: ScanMode, request: ScanInput | Scan2DInput) => {
    if (pendingRef.current) return;
    setBusy(true);
    setError('');
    setProgress(undefined);
    pendingRef.current = { id: ++nextId.current, mode: nextMode, request };
    try {
      const worker = ensureWorker();
      if (readyRef.current) {
        const pending = pendingRef.current;
        worker.postMessage(scanRequest(pending));
      }
    } catch (err) {
      fail(err instanceof Error ? err.message : '');
    }
  };

  const readAxis = (
    minText: string,
    maxText: string,
    countText: string,
    parameter: DemonstrationParameter,
  ): { min: number; max: number; count: number } | { error: string } => {
    if (!minText.trim() || !maxText.trim() || !countText.trim()) {
      return {
        error: t({
          en: 'Enter both endpoints and the point count.',
          zh: '请输入起止值和采样点数。',
        }),
      };
    }
    const min = parseDraft(minText);
    const max = parseDraft(maxText);
    const count = Number(countText.trim());
    if (
      !Number.isFinite(min) ||
      !Number.isFinite(max) ||
      !Number.isInteger(count) ||
      count < 2 ||
      count > MAX_SCAN_POINTS ||
      !(min < max && min >= parameter.min && max <= parameter.max)
    ) {
      return {
        error: t({
          en: `Choose an increasing range inside the parameter limits and 2–${MAX_SCAN_POINTS} points.`,
          zh: `请选择参数范围内的递增区间，并输入 2–${MAX_SCAN_POINTS} 个采样点。`,
        }),
      };
    }
    return { min, max, count };
  };

  const runOne = () => {
    const axis = readAxis(oneMin, oneMax, oneCount, oneParameter);
    if ('error' in axis) {
      setError(axis.error);
      return;
    }
    run('1d', {
      ...input,
      config: {
        parameter: oneParameter.id,
        view: oneMetric.view,
        metric: oneMetric.metric,
        min: axis.min,
        max: axis.max,
        count: axis.count,
      },
    });
  };

  const runTwo = () => {
    if (xParameter.id === yParameter.id) {
      setError(
        t({
          en: 'Choose two different parameters for the grid.',
          zh: '请为网格选择两个不同的参数。',
        }),
      );
      return;
    }
    const xAxis = readAxis(xMin, xMax, xCount, xParameter);
    if ('error' in xAxis) {
      setError(xAxis.error);
      return;
    }
    const yAxis = readAxis(yMin, yMax, yCount, yParameter);
    if ('error' in yAxis) {
      setError(yAxis.error);
      return;
    }
    run('2d', {
      ...input,
      config: {
        xParameter: xParameter.id,
        yParameter: yParameter.id,
        view: twoMetric.view,
        metric: twoMetric.metric,
        xMin: xAxis.min,
        xMax: xAxis.max,
        xCount: xAxis.count,
        yMin: yAxis.min,
        yMax: yAxis.max,
        yCount: yAxis.count,
      },
    });
  };

  const changeX = (id: string) => {
    const next = adjustable.find((parameter) => parameter.id === id);
    if (!next || next.id === xParameter.id) return;
    if (next.id === yParameter.id) {
      const previous = xParameter;
      const old = { min: xMin, max: xMax, count: xCount };
      setXParameterId(next.id);
      setYParameterId(previous.id);
      setXMin(yMin);
      setXMax(yMax);
      setXCount(yCount);
      setYMin(old.min);
      setYMax(old.max);
      setYCount(old.count);
    } else {
      setXParameterId(next.id);
      setXMin(String(next.min));
      setXMax(String(next.max));
    }
    setError('');
  };

  const changeY = (id: string) => {
    const next = adjustable.find((parameter) => parameter.id === id);
    if (!next || next.id === yParameter.id) return;
    if (next.id === xParameter.id) {
      const previous = yParameter;
      const old = { min: yMin, max: yMax, count: yCount };
      setYParameterId(next.id);
      setXParameterId(previous.id);
      setYMin(xMin);
      setYMax(xMax);
      setYCount(xCount);
      setXMin(old.min);
      setXMax(old.max);
      setXCount(old.count);
    } else {
      setYParameterId(next.id);
      setYMin(String(next.min));
      setYMax(String(next.max));
    }
    setError('');
  };

  const repeatInitial = mode === '1d' ? initialOne : initialTwo;
  const activeResult = mode === '1d' ? result1d : result2d;

  const measured1d = result1d
    ? metrics.find((entry) => metricKey(entry) === metricKey(result1d.request.config))
    : undefined;
  const scanned1d = result1d
    ? parameters.find((entry) => entry.id === result1d.request.config.parameter)
    : undefined;
  const finite1d = result1d?.points.flatMap(({ value }) => (value === null ? [] : [value])) ?? [];
  const bottom = Math.min(...finite1d);
  const top = Math.max(...finite1d);
  const padding = Math.max((top - bottom) * 0.06, Math.abs(top) * 1e-9, 1e-12);

  const config2d = result2d?.request.config;
  const measured2d = config2d
    ? metrics.find((entry) => metricKey(entry) === metricKey(config2d))
    : undefined;
  const scannedX = config2d
    ? parameters.find((entry) => entry.id === config2d.xParameter)
    : undefined;
  const scannedY = config2d
    ? parameters.find((entry) => entry.id === config2d.yParameter)
    : undefined;
  const xs2d = config2d ? scanAxis(config2d.xMin, config2d.xMax, config2d.xCount) : [];
  const ys2d = config2d ? scanAxis(config2d.yMin, config2d.yMax, config2d.yCount) : [];

  return (
    <div className="flex flex-col" style={{ gap: '0.75rem' }}>
      {can2d && (
        <div className={styles.scanHeader}>
          <SegmentedControl
            size="sm"
            value={mode}
            disabled={busy}
            aria-label={t({ en: 'Scan dimensions', zh: '扫描维度' })}
            onChange={(next) => {
              if (next === '1d' || next === '2d') {
                setMode(next);
                setError('');
              }
            }}
          >
            <SegmentedControl.Option value="1d">
              {t({ en: '1D curve', zh: '一维曲线' })}
            </SegmentedControl.Option>
            <SegmentedControl.Option value="2d">
              {t({ en: '2D heatmap', zh: '二维热力图' })}
            </SegmentedControl.Option>
          </SegmentedControl>
        </div>
      )}

      {mode === '1d' ? (
        <>
          <div
            className="flex flex-wrap gap-4 [&>*]:flex-1 [&>*]:min-w-0"
            style={{ alignItems: 'start' }}
          >
            <HeroSelectField
              allowDeselect={false}
              onChange={(key) => {
                const next = adjustable.find(({ id }) => id === key);
                if (!next) return;
                setOneParameterId(next.id);
                setOneMin(String(next.min));
                setOneMax(String(next.max));
                setError('');
              }}
              label={t({ en: 'Parameter', zh: '扫描参数' })}
              value={oneParameter.id}
              data={adjustable.map(({ id, label }) => ({ value: id, label: label || id }))}
            />
            <HeroSelectField
              allowDeselect={false}
              onChange={(next) => {
                if (next === null) return;
                setSelection1(next);
              }}
              label={t({ en: 'Metric', zh: '观察指标' })}
              value={metricKey(oneMetric)}
              data={metrics.map((entry) => ({
                value: metricKey(entry),
                label: metricName(entry),
              }))}
            />
          </div>
          <div
            className="flex flex-wrap gap-4 [&>*]:flex-1 [&>*]:min-w-0"
            style={{ alignItems: 'start' }}
          >
            <TextInput
              variant="filled"
              label={t({ en: 'From', zh: '起始值' })}
              value={oneMin}
              onChange={(event) => setOneMin(event.currentTarget.value)}
            />
            <TextInput
              variant="filled"
              label={t({ en: 'To', zh: '终止值' })}
              value={oneMax}
              onChange={(event) => setOneMax(event.currentTarget.value)}
            />
            <TextInput
              variant="filled"
              label={t({ en: 'Points', zh: '采样点数' })}
              value={oneCount}
              onChange={(event) => setOneCount(event.currentTarget.value)}
            />
          </div>
        </>
      ) : (
        <>
          <HeroSelectField
            allowDeselect={false}
            onChange={(next) => {
              if (next === null) return;
              setSelection2(next);
            }}
            label={t({ en: 'Metric', zh: '观察指标' })}
            value={metricKey(twoMetric)}
            data={metrics.map((entry) => ({
              value: metricKey(entry),
              label: metricName(entry),
            }))}
          />
          <div className={styles.axisColumns}>
            <div className={styles.axisColumn}>
              <HeroSelectField
                allowDeselect={false}
                onChange={(next) => {
                  if (next === null) return;
                  changeX(next);
                }}
                label={t({ en: 'Horizontal (X)', zh: '横轴参数（X）' })}
                value={xParameter.id}
                data={adjustable.map(({ id, label }) => ({ value: id, label: label || id }))}
              />
              <div className={styles.axisFields}>
                <TextInput
                  variant="filled"
                  label={t({ en: 'From', zh: '起始值' })}
                  aria-label={t({
                    en: `${xParameter.label || xParameter.id} from`,
                    zh: `${xParameter.label || xParameter.id} 起始值`,
                  })}
                  value={xMin}
                  onChange={(event) => setXMin(event.currentTarget.value)}
                />
                <TextInput
                  variant="filled"
                  label={t({ en: 'To', zh: '终止值' })}
                  aria-label={t({
                    en: `${xParameter.label || xParameter.id} to`,
                    zh: `${xParameter.label || xParameter.id} 终止值`,
                  })}
                  value={xMax}
                  onChange={(event) => setXMax(event.currentTarget.value)}
                />
                <TextInput
                  variant="filled"
                  label={t({ en: 'Points', zh: '点数' })}
                  aria-label={t({
                    en: `${xParameter.label || xParameter.id} points`,
                    zh: `${xParameter.label || xParameter.id} 点数`,
                  })}
                  value={xCount}
                  onChange={(event) => setXCount(event.currentTarget.value)}
                />
              </div>
            </div>
            <div className={styles.axisColumn}>
              <HeroSelectField
                allowDeselect={false}
                onChange={(next) => {
                  if (next === null) return;
                  changeY(next);
                }}
                label={t({ en: 'Vertical (Y)', zh: '纵轴参数（Y）' })}
                value={yParameter.id}
                data={adjustable.map(({ id, label }) => ({ value: id, label: label || id }))}
              />
              <div className={styles.axisFields}>
                <TextInput
                  variant="filled"
                  label={t({ en: 'From', zh: '起始值' })}
                  aria-label={t({
                    en: `${yParameter.label || yParameter.id} from`,
                    zh: `${yParameter.label || yParameter.id} 起始值`,
                  })}
                  value={yMin}
                  onChange={(event) => setYMin(event.currentTarget.value)}
                />
                <TextInput
                  variant="filled"
                  label={t({ en: 'To', zh: '终止值' })}
                  aria-label={t({
                    en: `${yParameter.label || yParameter.id} to`,
                    zh: `${yParameter.label || yParameter.id} 终止值`,
                  })}
                  value={yMax}
                  onChange={(event) => setYMax(event.currentTarget.value)}
                />
                <TextInput
                  variant="filled"
                  label={t({ en: 'Points', zh: '点数' })}
                  aria-label={t({
                    en: `${yParameter.label || yParameter.id} points`,
                    zh: `${yParameter.label || yParameter.id} 点数`,
                  })}
                  value={yCount}
                  onChange={(event) => setYCount(event.currentTarget.value)}
                />
              </div>
            </div>
          </div>
        </>
      )}

      <div className="flex items-center" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
        <HeroButton
          size="sm"
          type="button"
          isDisabled={busy}
          onPress={mode === '1d' ? runOne : runTwo}
        >
          {mode === '1d'
            ? t({
                en: `Scan at ${formatValue(input.time, 6)} s`,
                zh: `在 ${formatValue(input.time, 6)} 秒扫描`,
              })
            : t({
                en: `Scan grid at ${formatValue(input.time, 6)} s`,
                zh: `在 ${formatValue(input.time, 6)} 秒扫描网格`,
              })}
        </HeroButton>
        {repeatInitial && !activeResult && (
          <HeroButton
            variant="ghost"
            size="sm"
            type="button"
            isDisabled={busy}
            onPress={() => {
              if (mode === '1d' && initialOne) run('1d', initialOne);
              else if (mode === '2d' && initialTwo) run('2d', initialTwo);
            }}
          >
            {t({ en: 'Repeat saved scan', zh: '复现已保存的扫描' })}
          </HeroButton>
        )}
        {busy && (
          <HeroButton variant="ghost" size="sm" type="button" onPress={clearWorker}>
            {t({ en: 'Cancel scan', zh: '取消扫描' })}
          </HeroButton>
        )}
      </div>
      {busy && (
        <FigureStatus>
          {progress
            ? t({
                en: `Computing ${progress.done} of ${progress.total} points…`,
                zh: `正在计算第 ${progress.done} / ${progress.total} 个点…`,
              })
            : mode === '2d'
              ? t({
                  en: 'Running 2D parameter scan…',
                  zh: '正在进行二维参数扫描…',
                })
              : t({
                  en: 'Running parameter scan…',
                  zh: '正在进行参数扫描…',
                })}
        </FigureStatus>
      )}
      {error && (
        <Typography.Paragraph size="sm" role="alert">
          {error}
        </Typography.Paragraph>
      )}

      {mode === '1d' && result1d && measured1d && scanned1d && (
        <>
          <Typography.Paragraph size="sm" style={{ fontWeight: 500 }}>
            {metricName(measured1d)} · {formatValue(result1d.request.time, 6)} s
          </Typography.Paragraph>
          {finite1d.length > 0 &&
            Number.isFinite(bottom - padding) &&
            Number.isFinite(top + padding) && (
              <SimulationView
                view={{
                  kind: 'plot',
                  x: [result1d.request.config.min, result1d.request.config.max],
                  y: [bottom - padding, top + padding],
                  xLabel: [scanned1d.label || scanned1d.id, scanned1d.unit]
                    .filter(Boolean)
                    .join(' '),
                  yLabel: [metricName(measured1d), measured1d.unit].filter(Boolean).join(' '),
                  curves: [
                    {
                      interpolation: 'points',
                      points: result1d.points.map(({ x, value }) => [x, value]),
                    },
                  ],
                  markers: [],
                }}
              />
            )}
          <Table>
            <Table.ScrollContainer>
              <Table.Content aria-label={t({ en: 'Simulation results', zh: '模拟结果' })}>
                <Table.Header>
                  <Table.Column isRowHeader>{axisTitle(scanned1d)}</Table.Column>
                  <Table.Column>{t({ en: 'Time (s)', zh: '时间（秒）' })}</Table.Column>
                  <Table.Column>{metricTitle(measured1d)}</Table.Column>
                </Table.Header>
                <Table.Body>
                  {result1d.points.map(({ x, time, value, note }) => (
                    <Table.Row key={x}>
                      <Table.Cell>{formatValue(x, 8)}</Table.Cell>
                      <Table.Cell>{formatValue(time, 6)}</Table.Cell>
                      <Table.Cell>
                        {value === null ? '—' : formatValue(value, 8)}
                        {note && (
                          <Typography.Paragraph size="xs" color="muted">
                            {note}
                          </Typography.Paragraph>
                        )}
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Content>
            </Table.ScrollContainer>
          </Table>
          <div className="flex items-center flex-wrap gap-4">
            <HeroButton
              variant="ghost"
              size="sm"
              type="button"
              onPress={() =>
                downloadCsvRows(`${title}-scan`, [
                  [
                    'parameter',
                    'value',
                    'parameter_unit',
                    'requested_time_s',
                    'actual_time_s',
                    'metric',
                    'result',
                    'metric_unit',
                    'note',
                    'settings',
                  ],
                  ...result1d.points.map(({ x, time, value, note }) => [
                    scanned1d.id,
                    String(x),
                    scanned1d.unit ?? '',
                    String(result1d.request.time),
                    String(time),
                    metricName(measured1d),
                    String(value ?? ''),
                    measured1d.unit ?? '',
                    note ?? '',
                    JSON.stringify(result1d.request),
                  ]),
                ])
              }
            >
              {t({ en: 'Export scan CSV', zh: '导出扫描 CSV' })}
            </HeroButton>
          </div>
        </>
      )}

      {mode === '2d' && result2d && config2d && measured2d && scannedX && scannedY && (
        <>
          <Typography.Paragraph size="sm" style={{ fontWeight: 500 }}>
            {metricName(measured2d)} · {formatValue(result2d.request.time, 6)} s
          </Typography.Paragraph>
          {result2d.points.some(({ time }) => time !== result2d.request.time) && (
            <Typography.Paragraph size="xs" color="muted">
              {t({
                en: 'Some runs ended early; cells show their actual time.',
                zh: '部分方案提前结束，单元格显示实际到达时间。',
              })}
            </Typography.Paragraph>
          )}
          <ParameterHeatmap
            key={JSON.stringify(config2d)}
            xs={xs2d}
            ys={ys2d}
            points={result2d.points}
            xLabel={axisTitle(scannedX)}
            yLabel={axisTitle(scannedY)}
            xName={scannedX.label || scannedX.id}
            yName={scannedY.label || scannedY.id}
            metricLabel={metricName(measured2d)}
            metricUnit={measured2d.unit}
            requestedTime={result2d.request.time}
            current={{
              x: input.values[scannedX.id] ?? scannedX.value,
              y: input.values[scannedY.id] ?? scannedY.value,
            }}
          />
          <div className="flex items-center flex-wrap gap-4">
            <HeroButton
              variant="ghost"
              size="sm"
              type="button"
              onPress={() =>
                downloadCsvRows(`${title}-scan-2d`, [
                  [
                    'x_parameter',
                    'x_value',
                    'y_parameter',
                    'y_value',
                    'requested_time_s',
                    'actual_time_s',
                    'metric',
                    'result',
                    'metric_unit',
                    'note',
                    'settings',
                  ],
                  ...result2d.points.map(({ x, y, time, value, note }) => [
                    scannedX.id,
                    String(x),
                    scannedY.id,
                    String(y),
                    String(result2d.request.time),
                    String(time),
                    metricName(measured2d),
                    String(value ?? ''),
                    measured2d.unit ?? '',
                    note ?? '',
                    JSON.stringify(result2d.request),
                  ]),
                ])
              }
            >
              {t({ en: 'Export scan CSV', zh: '导出扫描 CSV' })}
            </HeroButton>
          </div>
        </>
      )}
    </div>
  );
}
