import { Button as HeroButton } from '@heroui/react/button';
import { Typography } from '@heroui/react/typography';

import { useContext, useEffect, useId, useMemo, useRef, useState } from 'react';

import { TranscriptReadOnlyContext } from '../../sessionContext';
import { dispatchPrompt } from '../runtime';
import styles from '../../chat.module.css';
import figureStyles from '../../figureContent.module.css';
import type { DemonstrationParameter } from '@socrates/core/demonstration';
import { useLanguage } from '../../../../lib/language';
import { FigureCard, FigureFailure, FigureStatus } from '../../viz/FigureCard';
import SurfaceSlider from '../SurfaceSlider';
import { SimulationView } from './SimulationViews';
import SimulationPlayback from './SimulationPlayback';
import SimulationParameterInput from './SimulationParameterInput';
import SimulationSettings from './SimulationSettings';
import { Modal } from '../../../../ui/Modal';
import ExperimentTools from './ExperimentTools';
import {
  EXPERIMENT_ARTIFACT_TYPE,
  EXPERIMENT_FILE_VERSION,
  type ExperimentFile,
} from './experimentFile';
import experimentStyles from './simulationExperiment.module.css';
import type {
  ComparisonInput,
  ParameterValues,
  PlotDensity,
  RawSource,
  SampledView,
  Scan2DInput,
  ScanInput,
  ScanMetric,
  ScanMode,
  SimulationFrame,
  SimulationReply,
  SimulationRequest,
  SolverControls,
  SolverOptions,
} from './protocol';
import { MAX_COMPARISONS } from './protocol';
import { simulationContextDetails } from './contextDetails';
import { changeDigits, formatMetricValue, formatSliderValue, formatValue } from './valueFormat';
import { publishWidgetContext, unpublishWidgetContext } from '../widgetContext';
import { LiveSessionPin } from '../LiveSessionPin';

/* A physics/demonstration surface node becomes one self-contained simulation
   card: the shared compiler runs in a dedicated worker, parameter changes and
   time scrubbing are local state (they work identically in read-only shares),
   and every view arrives pre-sampled so the main thread only lays it out. */

interface Input {
  values: ParameterValues;
  comparisons: ComparisonInput[];
  solver?: SolverOptions;
  time: number;
  density: PlotDensity;
}

function sameInput(a: Input | undefined, b: Input): boolean {
  if (!a) return false;
  return (
    a.values === b.values &&
    a.comparisons === b.comparisons &&
    a.solver === b.solver &&
    a.time === b.time &&
    a.density === b.density
  );
}

interface Client {
  worker: Worker;
  inFlight: boolean;
  sequence: number;
  sent?: Input;
}

function pump(client: Client, next: Input) {
  if (client.inFlight || sameInput(client.sent, next)) return;
  client.sent = next;
  client.inFlight = true;
  client.worker.postMessage({
    type: 'frame',
    id: ++client.sequence,
    ...next,
  } satisfies SimulationRequest);
}

type Translate = ReturnType<typeof useLanguage>;

function runLabel(entry: ComparisonInput, t: Translate): string {
  if (entry.label) return entry.label;
  if (entry.id === 1) return t({ en: 'Baseline', zh: '基准' });
  return t({ en: `Run ${entry.id}`, zh: `方案 ${entry.id}` });
}

function viewKey(view: SampledView): string {
  switch (view.kind) {
    case 'controls':
      return 'controls';
    case 'note':
      return `note:${view.reason}:${view.label ?? ''}`;
    case 'field':
      return `field:${view.label ?? ''}:${view.unit ?? ''}`;
    case 'plot':
      return `plot:${view.label ?? ''}:${view.xLabel ?? ''}:${view.yLabel ?? ''}:${view.curves
        .map((curve) => curve.label ?? curve.color ?? '')
        .join('|')}`;
    case 'scene':
      return `scene:${view.label ?? ''}:${view.shapes.length}`;
    case 'metrics':
      return `metrics:${view.label ?? ''}:${view.items
        .map((item) => item.label ?? '')
        .join('|')}`;
  }
}

function viewStage(pairedScene: boolean, pairedField: boolean): string | undefined {
  if (pairedScene) return 'scene';
  if (pairedField) return 'field';
  return undefined;
}

function viewReferences({
  comparisons,
  reference,
  index,
  t,
}: Readonly<{
  comparisons: ComparisonInput[];
  reference: SimulationFrame['comparisons'] | undefined;
  index: number;
  t: Translate;
}>): { id: number; name: string; view: SampledView }[] {
  return comparisons.flatMap((entry) => {
    const result = reference?.find((item) => item.id === entry.id);
    const sample = result && 'views' in result ? result.views[index] : null;
    if (!sample) return [];
    return [{ id: entry.id, name: runLabel(entry, t), view: sample }];
  });
}

function isStaticComparison(
  frame: SimulationFrame | null,
  parameters: DemonstrationParameter[],
  presets: SimulationFrame['presets'],
  duration: number,
  comparisons: ComparisonInput[],
  error: string,
  warnings: SimulationFrame['warnings'],
): boolean {
  const [plot, metrics, controls] = frame?.views ?? [];
  return (
    frame?.views.length === 3 &&
    plot?.kind === 'plot' &&
    plot.curves.length === 2 &&
    Boolean(plot.curves[0]?.dashed) &&
    !plot.curves[1]?.dashed &&
    metrics?.kind === 'metrics' &&
    controls?.kind === 'controls' &&
    parameters.length === 1 &&
    !presets.length &&
    !duration &&
    !comparisons.length &&
    !error &&
    !warnings.length
  );
}

function canCompareViews(
  parameters: DemonstrationParameter[],
  solverControls: SolverControls | undefined,
  frame: SimulationFrame | null,
): boolean {
  return (
    (parameters.length > 0 || Boolean(solverControls)) &&
    Boolean(frame?.views.some((view) => view.kind === 'plot' || view.kind === 'metrics'))
  );
}

function splitsAdvanced(
  comparison: boolean,
  error: string,
  parameters: DemonstrationParameter[],
): boolean {
  return (
    !comparison &&
    !error &&
    parameters.length > 0 &&
    !parameters.every((parameter) => parameter.advanced === true)
  );
}

function ComparisonPanel({
  comparisons,
  parameters,
  reference,
  frameTime,
  error,
  controlsStale,
  presets,
  values,
  solver,
  canCompare,
  onComparisons,
  nextId,
}: Readonly<{
  comparisons: ComparisonInput[];
  parameters: DemonstrationParameter[];
  reference: SimulationFrame['comparisons'] | undefined;
  frameTime: number;
  error: string;
  controlsStale: boolean;
  presets: SimulationFrame['presets'];
  values: Record<string, number>;
  solver: SolverOptions | undefined;
  canCompare: boolean;
  onComparisons: (next: ComparisonInput[]) => void;
  nextId: () => number;
}>) {
  const t = useLanguage();
  if (!canCompare && comparisons.length === 0) return null;
  return (
    <div className="flex flex-col" style={{ gap: '0.5rem' }}>
      <div className="flex items-center" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
        <HeroButton
          variant="secondary"
          size="sm"
          type="button"
          isDisabled={
            controlsStale || Boolean(error) || comparisons.length >= MAX_COMPARISONS
          }
          onPress={() => {
            const id = nextId();
            onComparisons([...comparisons, { id, values, solver }]);
          }}
        >
          {comparisons.length
            ? t({ en: 'Save comparison', zh: '保存对照方案' })
            : t({ en: 'Set baseline', zh: '设为对照基准' })}
        </HeroButton>
        {presets.some((preset) => preset.values) && (
          <HeroButton
            variant="ghost"
            size="sm"
            type="button"
            isDisabled={
              controlsStale || Boolean(error) || comparisons.length >= MAX_COMPARISONS
            }
            onPress={() => {
              const batch = presets
                .filter((preset) => preset.values)
                .slice(0, MAX_COMPARISONS - comparisons.length)
                .map((preset) => {
                  const id = nextId();
                  return {
                    id,
                    label: preset.label ? `${preset.label} (${id})` : undefined,
                    values: { ...values, ...preset.values },
                    solver,
                  };
                });
              onComparisons([...comparisons, ...batch]);
            }}
          >
            {t({ en: 'Compare presets', zh: '批量对比预设' })}
          </HeroButton>
        )}
        {comparisons.length > 0 && (
          <Typography.Paragraph size="xs" color="muted">
            {comparisons.length} / {MAX_COMPARISONS}
          </Typography.Paragraph>
        )}
      </div>
      {comparisons.map((entry) => {
        const name = runLabel(entry, t);
        const result = reference?.find((item) => item.id === entry.id);
        const inputs = parameters.map((parameter) => {
          const value = entry.values[parameter.id] ?? parameter.value;
          const unitSuffix = parameter.unit ? ` ${parameter.unit}` : '';
          return `${parameter.label || parameter.id} ${formatValue(value, 6)}${unitSuffix}`;
        });
        if (entry.solver) {
          const { method, step, rtol, atol } = entry.solver;
          const solverNote = method === 'rk4' ? '' : ` · rtol ${rtol} · atol ${atol}`;
          inputs.push(`${method.toUpperCase()} · ${step} s${solverNote}`);
        }
        return (
          <div className="flex flex-col" style={{ gap: 2 }} key={entry.id}>
            <div
              className="flex items-center"
              style={{
                gap: '0.5rem',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
              }}
            >
              <Typography.Paragraph size="xs" color="muted">
                {name}
                {inputs.length ? `: ${inputs.join(' · ')}` : ''}
              </Typography.Paragraph>
              <HeroButton
                variant="ghost"
                size="sm"
                type="button"
                onPress={() => onComparisons(comparisons.filter((item) => item.id !== entry.id))}
              >
                {entry.id === 1 && !entry.label
                  ? t({ en: 'Clear baseline', zh: '清除基准' })
                  : t({ en: `Remove ${name}`, zh: `移除 ${name}` })}
              </HeroButton>
            </div>
            {result && 'error' in result && (
              <Typography.Paragraph size="xs" role="note">
                {result.error}
              </Typography.Paragraph>
            )}
            {result && 'views' in result && (
              <>
                {result.time < frameTime && (
                  <Typography.Paragraph size="xs" color="muted" role="note">
                    {t({
                      en: `Ended at ${formatValue(result.time, 6)} s.`,
                      zh: `在 ${formatValue(result.time, 6)} 秒结束。`,
                    })}
                  </Typography.Paragraph>
                )}
                {result.warnings.map((warning) => (
                  <Typography.Paragraph
                    size="xs"
                    color="muted"
                    key={`${warning.path}:${warning.time}:${warning.message}`}
                    role="note"
                  >
                    {warning.message}
                  </Typography.Paragraph>
                ))}
              </>
            )}
          </div>
        );
      })}
      {comparisons.length > 0 && reference === undefined && !error && (
        <FigureStatus>
          {t({ en: 'Preparing comparisons…', zh: '正在计算对照方案…' })}
        </FigureStatus>
      )}
    </div>
  );
}

function SimulationCard({
  sourceText,
  title,
  expanded,
  restored,
  onRestore,
  onOpenForeign,
}: Readonly<{
  sourceText: string;
  title?: string;
  expanded?: boolean;
  restored?: ExperimentFile;
  onRestore: (file: ExperimentFile) => void;
  onOpenForeign: (file: ExperimentFile, title?: string, link?: string) => void;
}>) {
  const t = useLanguage();
  const source = useMemo<RawSource>(() => {
    try {
      return JSON.parse(sourceText) as RawSource;
    } catch {
      return { kind: 'demonstration', program: null };
    }
  }, [sourceText]);
  const [ready, setReady] = useState<{
    parameters: DemonstrationParameter[];
    title?: string;
    caption?: string;
    controlsIndex: number;
    canAdjustPlotDensity: boolean;
    solverControls?: SolverControls;
    scanMetrics: ScanMetric[];
  } | null>(null);
  const [frame, setFrame] = useState<SimulationFrame | null>(null);
  const [values, setValues] = useState<Record<string, number>>(restored?.values ?? {});
  const [comparisons, setComparisons] = useState<ComparisonInput[]>(restored?.comparisons ?? []);
  const [appliedComparisons, setAppliedComparisons] = useState<ComparisonInput[]>([]);
  const [solver, setSolver] = useState<SolverOptions | undefined>(restored?.solver);
  const [appliedSolver, setAppliedSolver] = useState<SolverOptions>();
  const nextRunId = useRef(Math.max(0, ...(restored?.comparisons.map(({ id }) => id) ?? [])) + 1);
  const [time, setTime] = useState(restored?.time ?? 0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [density, setDensity] = useState<PlotDensity>(restored?.density ?? 1);
  const [appliedDensity, setAppliedDensity] = useState<PlotDensity>(1);
  const [scanSnapshot, setScanSnapshot] = useState<ScanInput | undefined>(restored?.scan);
  const [scan2dSnapshot, setScan2dSnapshot] = useState<Scan2DInput | undefined>(restored?.scan2d);
  const [scanMode, setScanMode] = useState<ScanMode>(
    restored?.scanMode ?? (restored?.scan2d && !restored?.scan ? '2d' : '1d'),
  );
  const [sessionStarted, setSessionStarted] = useState(false);
  const [playbackRun, setPlaybackRun] = useState(0);
  const [pipPinned, setPipPinned] = useState(false);
  const [error, setError] = useState('');
  const [appliedValues, setAppliedValues] = useState<Record<string, number> | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const defaults = useRef<Record<string, number>>({});
  const connection = useRef<Client | null>(null);
  const workerRun = useRef(0);
  const latest = useRef<Input>({ values: {}, comparisons: [], time: 0, density: 1 });
  const tRef = useRef(t);
  tRef.current = t;
  const widgetId = useId();
  const details = useMemo(() => {
    if (!ready) return '';
    return simulationContextDetails({
      frame: appliedValues === values ? frame : null,
      values,
      defaults: defaults.current,
      baseline:
        appliedComparisons === comparisons
          ? comparisons.find((entry) => entry.id === 1 && !entry.label)?.values
          : undefined,
      parameters: ready.parameters,
      time,
      playing,
      pipPinned,
    });
  }, [
    ready,
    appliedValues,
    appliedComparisons,
    values,
    comparisons,
    time,
    frame,
    playing,
    pipPinned,
  ]);
  useEffect(() => {
    publishWidgetContext(widgetId, ready?.title || title, details);
    return () => unpublishWidgetContext(widgetId);
  }, [widgetId, ready?.title, title, details]);

  useEffect(() => {
    const run = retryNonce;
    let worker: Worker;
    try {
      worker = new Worker(new URL('./simulation.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      setError(
        tRef.current({
          en: 'The simulation worker could not start.',
          zh: '无法启动模拟工作线程。',
        }),
      );
      return;
    }
    const client: Client = { worker, inFlight: false, sequence: 0 };
    connection.current = client;
    let disposed = false;
    const fallback = () =>
      tRef.current({ en: 'No simulation data was returned.', zh: '未返回模拟数据。' });
    worker.onmessage = (event: MessageEvent<SimulationReply>) => {
      if (disposed || run !== workerRun.current) return;
      const reply = event.data;
      if (reply.type === 'ready') {
        const initial = Object.fromEntries(reply.parameters.map((p) => [p.id, p.value]));
        defaults.current = initial;
        setReady({
          parameters: reply.parameters,
          title: reply.title,
          caption: reply.caption,
          controlsIndex: reply.controlsIndex,
          canAdjustPlotDensity: reply.canAdjustPlotDensity,
          solverControls: reply.solverControls,
          scanMetrics: reply.scanMetrics,
        });
        /* A retry is a renderer restart, not a reset: values the user already
           chose survive the new worker while a first mount still uses defaults. */
        setValues((current) =>
          Object.keys(current).length ? { ...initial, ...current } : { ...initial },
        );
        setError('');
        return;
      }
      if (reply.type === 'scan' || reply.type === 'scan2d' || reply.type === 'scan-progress')
        return;
      client.inFlight = false;
      const current = latest.current;
      const sent = client.sent;
      const matches = sameInput(sent, current);
      if (reply.type === 'error') {
        /* An init failure has no id and always lands; a frame error only
           surfaces while its request is still the newest one. */
        if (reply.id === undefined || matches) {
          setError(reply.detail || fallback());
          setPlaying(false);
          setSessionStarted(false);
        }
        if (reply.id !== undefined) pump(client, current);
        return;
      }
      if (sent && matches) {
        setFrame(reply.frame);
        /* The worker clamps time to a shorter duration; mirror that clamped
           time locally so the next request is not an identical duplicate. */
        if (reply.frame.time !== sent.time) {
          client.sent = { ...sent, time: reply.frame.time };
          setTime(reply.frame.time);
        }
        setAppliedValues(sent.values);
        setAppliedComparisons(sent.comparisons);
        setAppliedSolver(sent.solver);
        setAppliedDensity(sent.density);
        setError('');
        /* The matched reply is the newest input: pumping here would resend
           the stale `current` before the state update lands. */
        return;
      }
      pump(client, current);
    };
    worker.onerror = (event) => {
      if (disposed || run !== workerRun.current) return;
      setError(
        event.message ||
          tRef.current({
            en: 'The simulation worker could not run.',
            zh: '模拟工作线程无法运行。',
          }),
      );
      setPlaying(false);
      setSessionStarted(false);
      connection.current = null;
      worker.terminate();
    };
    try {
      worker.postMessage({ type: 'init', source } satisfies SimulationRequest);
    } catch {
      setError(
        tRef.current({
          en: 'The simulation worker could not start.',
          zh: '无法启动模拟工作线程。',
        }),
      );
    }
    return () => {
      disposed = true;
      connection.current = null;
      worker.terminate();
    };
  }, [source, retryNonce]);

  useEffect(() => {
    latest.current = { values, comparisons, solver, time, density };
    const client = connection.current;
    if (ready && client) pump(client, latest.current);
  }, [ready, values, comparisons, solver, time, density]);

  const duration = frame?.duration ?? 0;
  useEffect(() => {
    if (!playing || duration <= 0) return;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      // Do not advance the clock past a frame the worker has not painted yet.
      const client = connection.current;
      if (!client || client.inFlight || !sameInput(client.sent, latest.current)) return;
      setTime((current) => Math.min(duration, current + 0.1 * rate));
    }, 100);
    return () => window.clearInterval(timer);
  }, [playing, duration, rate]);

  useEffect(() => {
    if (duration <= 0 || time < duration) return;
    if (playing) setPlaying(false);
    if (sessionStarted) setSessionStarted(false);
  }, [playing, sessionStarted, duration, time]);

  const readOnly = useContext(TranscriptReadOnlyContext);
  const comparisonControls = useRef<HTMLDivElement>(null);
  const parameters = ready?.parameters ?? [];
  const presets = frame?.presets ?? [];
  const warnings = frame?.warnings ?? [];
  const hasControlsView = Boolean(frame?.views.some((view) => view.kind === 'controls'));
  /* Authored controls placement is known as soon as the worker is ready, so
     parameters only appear early when no controls view will claim their spot
     (or when the first frame failed and they are the recovery path). */
  const controlsIndex = ready?.controlsIndex ?? -1;
  /* Presets evaluate against the runtime that produced the latest frame; while
     a parameter edit is still in flight the values on screen are newer. */
  const controlsStale = appliedValues !== values || appliedSolver !== solver;
  const reference = appliedComparisons === comparisons ? frame?.comparisons : undefined;
  const canCompare = canCompareViews(parameters, ready?.solverControls, frame);
  const sessionTitle = title || ready?.title || t({ en: 'Simulation', zh: '模拟' });
  /* PiP models a live playback session, not the transient playing boolean or
     clock position: pausing and seeking back to zero keep it available, while
     reset, completion and runtime failure end it. */
  const liveSessionActive =
    duration > 0 && !expanded && time < duration && sessionStarted && !error;
  const simulationChanged =
    sessionStarted ||
    time !== 0 ||
    parameters.some(
      (parameter) => !Object.is(values[parameter.id], defaults.current[parameter.id]),
    );

  const retrySimulation = () => {
    workerRun.current += 1;
    setRetryNonce(workerRun.current);
    defaults.current = {};
    connection.current = null;
    setReady(null);
    setFrame(null);
    setPlaying(false);
    setSessionStarted(false);
    setAppliedValues(null);
    setError('');
  };

  const repairSimulation = () => {
    const subject = sessionTitle.replace(/\s+/g, ' ').trim().slice(0, 100);
    const reason = error.replace(/\s+/g, ' ').trim().slice(0, 180);
    const subjectEn = subject ? ` "${subject}"` : '';
    const subjectZh = subject ? `「${subject}」` : '';
    const reasonEn = reason ? `: ${reason}` : '';
    const reasonZh = reason ? `：${reason}` : '';
    dispatchPrompt(
      t({
        en: `Repair the interactive simulation${subjectEn} in this conversation. The simulation worker failed${reasonEn}. Use the failed simulation source below as the baseline, regenerate a complete declarative render_intelligent_ui document that preserves the intended scientific model, parameters, playback and views, and keep the essential explanation in prose.\n\nFailed simulation source JSON:\n${sourceText}`,
        zh: `修复当前对话中的交互模拟${subjectZh}。模拟工作线程执行失败${reasonZh}。以下失败的模拟源数据是修复基线；请重新生成完整、声明式的 render_intelligent_ui 文档，保留原有科学模型、参数、播放和视图，并在正文中保留关键解释。\n\n失败的模拟源 JSON：\n${sourceText}`,
      }),
    );
  };

  // A static comparison has only one variable. Preserve authored view order,
  // warnings, solver recovery, playback and preset controls for richer programs.
  const [plot, metrics] = frame?.views ?? [];
  const parameter = parameters[0];
  const comparison = isStaticComparison(
    frame,
    parameters,
    presets,
    duration,
    comparisons,
    error,
    warnings,
  );

  const resetButton = (
    <HeroButton
      variant="ghost"
      size="sm"
      type="button"
      isDisabled={!simulationChanged}
      onPress={() => {
        setValues({ ...defaults.current });
        setTime(0);
        setPlaying(false);
        setSessionStarted(false);
      }}
    >
      {t({ en: 'Reset', zh: '重置' })}
    </HeroButton>
  );

  const renderParameter = (parameter: DemonstrationParameter) => {
    const span = parameter.max - parameter.min;
    if (!Number.isFinite(span) || span <= 0) {
      return (
        <Typography.Paragraph size="xs" color="muted" key={parameter.id}>
          {parameter.label || parameter.id}:{' '}
          {t({ en: 'This parameter cannot be adjusted.', zh: '此参数无法调节。' })}
        </Typography.Paragraph>
      );
    }
    const step = Math.max(span / 1e6, Math.min(span, parameter.step ?? span / 100));
    const value = values[parameter.id] ?? parameter.value;
    const update = (next: number) =>
      setValues((previous) => ({ ...previous, [parameter.id]: next }));
    const unitSuffix = parameter.unit ? ` ${parameter.unit}` : '';
    return (
      <SurfaceSlider
        key={parameter.id}
        label={parameter.label || parameter.id}
        readout={`${formatSliderValue(value, step)}${unitSuffix}`}
        readoutControl={
          <SimulationParameterInput parameter={parameter} value={value} step={step} onCommit={update} />
        }
        min={parameter.min}
        max={parameter.max}
        step={step}
        value={value}
        onChange={update}
      />
    );
  };

  const settings = (
    <SimulationSettings
      density={density}
      onDensity={ready?.canAdjustPlotDensity ? setDensity : undefined}
      diagnostics={error ? undefined : frame?.diagnostics}
      solverControls={ready?.solverControls}
      solver={solver}
      onSolver={(options) => {
        setPlaying(false);
        setSolver(options);
      }}
    />
  );

  const experiments = ready && (
    <ExperimentTools
      source={source}
      snapshot={{
        version: EXPERIMENT_FILE_VERSION,
        kind: EXPERIMENT_ARTIFACT_TYPE,
        source,
        values,
        solver,
        comparisons,
        time,
        density,
        scan: scanSnapshot,
        scan2d: scan2dSnapshot,
        scanMode,
      }}
      frame={
        frame &&
        !controlsStale &&
        frame.time === time &&
        appliedDensity === density &&
        appliedComparisons === comparisons &&
        !error
          ? frame
          : undefined
      }
      parameters={ready.parameters}
      metrics={ready.scanMetrics}
      solverControls={ready.solverControls}
      title={sessionTitle}
      initialScan={scanSnapshot}
      initialScan2D={scan2dSnapshot}
      initialMode={scanMode}
      readOnly={readOnly}
      onRestore={onRestore}
      onOpenForeign={onOpenForeign}
      onScan={(nextMode, scan) => {
        if (nextMode === '1d') setScanSnapshot(scan as ScanInput);
        else setScan2dSnapshot(scan as Scan2DInput);
        setScanMode(nextMode);
      }}
    />
  );

  /* Secondary controls stay available without competing with the experiment's
     primary levers. If every authored control is advanced, hiding them all
     would leave the program inoperable, so they remain primary. */
  const splitAdvanced = splitsAdvanced(comparison, error, parameters);
  const basicParameters = splitAdvanced
    ? parameters.filter((parameter) => parameter.advanced !== true)
    : parameters;
  const advancedParameters = splitAdvanced
    ? parameters.filter((parameter) => parameter.advanced === true)
    : [];

  const parameterBlock = () => {
    if (!parameters.length) return null;
    return (
      <div className="flex flex-col" style={{ gap: 12 }} key="parameters">
        {basicParameters.map(renderParameter)}
        {advancedParameters.length > 0 && (
          <details className={styles.surfaceAccordionItem}>
            <summary>{t({ en: 'Advanced controls', zh: '高级参数' })}</summary>
            <div className={styles.surfaceAccordionBody}>
              <div className="flex flex-col" style={{ gap: 10 }}>
                {advancedParameters.map(renderParameter)}
              </div>
            </div>
          </details>
        )}
        {presets.length > 0 && (
          <div className="flex items-center" style={{ gap: 6, flexWrap: 'wrap' }}>
            {presets.map((preset, index) => (
              <HeroButton
                key={preset.label || `preset-${JSON.stringify(preset.values ?? null)}`}
                type="button"
                variant="secondary"
                size="sm"
                isDisabled={!preset.values || controlsStale}
                onClick={() => {
                  if (!preset.values) return;
                  setPlaying(false);
                  setSessionStarted(false);
                  setTime(0);
                  setValues((previous) => ({ ...previous, ...preset.values }));
                }}
                render={(attributes) => (
                  <button
                    {...attributes}
                    title={
                      !preset.values
                        ? t({ en: 'This preset cannot be applied.', zh: '此预设无法应用。' })
                        : undefined
                    }
                  />
                )}
              >
                {preset.label || t({ en: `Preset ${index + 1}`, zh: `预设 ${index + 1}` })}
              </HeroButton>
            ))}
          </div>
        )}
        {!comparison && (
          <div className="flex items-center flex-wrap gap-4" style={{ justifyContent: 'flex-end' }}>
            {resetButton}
          </div>
        )}
      </div>
    );
  };

  if (
    comparison &&
    parameter &&
    plot?.kind === 'plot' &&
    metrics?.kind === 'metrics'
  ) {
    const current = values[parameter.id] ?? parameter.value;
    const changed = current !== parameter.value;
    const explain = () => {
      if (!Number.isFinite(current) || !Number.isFinite(parameter.value)) return;
      const clip = (value: string | undefined, length = 80) =>
        (value ?? '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, length);
      const parameterLabel = clip(parameter.label || parameter.id, 48) || parameter.id;
      const unit = parameter.unit ? ` ${clip(parameter.unit, 12)}` : '';
      const digits = changeDigits(parameter.value, current);
      const beforeText =
        digits == null ? String(parameter.value) : formatValue(parameter.value, digits);
      const currentText = digits == null ? String(current) : formatValue(current, digits);
      const change = `${parameterLabel}: ${beforeText}${unit} → ${currentText}${unit}`;
      const readouts = metrics.items
        .flatMap((item) => {
          if (item.value == null || !Number.isFinite(item.value)) return [];
          const label = clip(item.label, 42);
          const itemUnit = item.unit ? ` ${clip(item.unit, 12)}` : '';
          const value = `${formatMetricValue(item.value, item.digits)}${itemUnit}`;
          return [label ? `${label}: ${value}` : value];
        })
        .slice(0, 6)
        .join('; ');
      const subject = clip(title || ready?.title, 80);
      const readoutText = readouts
        ? t({ en: ` Current readouts: ${readouts}.`, zh: ` 当前读数：${readouts}。` })
        : '';
      const subjectEn = subject ? ` "${subject}"` : '';
      const subjectZh = subject ? `「${subject}」` : '';
      dispatchPrompt(
        t({
          en: `In the interactive comparison${subjectEn}, explain what changed when ${change}.${readoutText} Connect the visual difference to the underlying concept.`,
          zh: `在交互对照${subjectZh}中，请解释 ${change} 后发生了什么变化。${readoutText}请把图中的差异与背后的概念联系起来。`,
        }),
      );
    };
    return (
      <FigureCard title={title || ready?.title}>
        <div className={styles.comparisonSurface}>
          {ready?.caption && (
            <Typography.Paragraph className={styles.comparisonCaption} size="sm" color="muted">
              {ready.caption}
            </Typography.Paragraph>
          )}
          <div className={styles.comparison}>
            <div>
              <SimulationView view={plot} comparison expanded={expanded} />
            </div>
            <div ref={comparisonControls} className="flex flex-col" style={{ gap: 12 }}>
              <SimulationView view={metrics} expanded={expanded} />
              {parameterBlock()}
              {changed && (
                <div className={styles.comparisonActions}>
                  <HeroButton
                    variant="secondary"
                    size="sm"
                    type="button"
                    isDisabled={controlsStale}
                    onPress={() => setComparisons([{ id: nextRunId.current++, values, solver }])}
                  >
                    {t({ en: 'Set baseline', zh: '设为对照基准' })}
                  </HeroButton>
                  {!readOnly && (
                    <HeroButton
                      type="button"
                      variant="ghost"
                      size="sm"
                      isDisabled={
                        !changed ||
                        controlsStale ||
                        plot.partial ||
                        metrics.items.some((item) => item.value == null)
                      }
                      onPress={explain}
                    >
                      {t({ en: 'Explain the difference', zh: '解释差异' })}
                    </HeroButton>
                  )}
                  <HeroButton
                    type="button"
                    variant="ghost"
                    size="sm"
                    isDisabled={!changed}
                    onClick={(event) => {
                      setValues(defaults.current);
                      if (event.detail === 0)
                        comparisonControls.current
                          ?.querySelector<HTMLElement>('[role="slider"]')
                          ?.focus({ preventScroll: true });
                    }}
                  >
                    {t({ en: 'Reset', zh: '重置' })}
                  </HeroButton>
                </div>
              )}
            </div>
          </div>
          {expanded && settings}
          {expanded && experiments}
        </div>
      </FigureCard>
    );
  }

  const viewNodes = (views: SampledView[], pinned = false) => {
    let primaryVisualSeen = false;
    const keyCounts = new Map<string, number>();
    return views.map((view, index) => {
      const baseKey = viewKey(view);
      const occurrence = keyCounts.get(baseKey) ?? 0;
      keyCounts.set(baseKey, occurrence + 1);
      const key = `${baseKey}:${occurrence}`;
      const visual = view.kind === 'field' || view.kind === 'plot' || view.kind === 'scene';
      const secondaryVisual = pinned && visual && primaryVisualSeen;
      const compactedAway = pinned && (view.kind === 'controls' || secondaryVisual);
      if (visual && !primaryVisualSeen) primaryVisualSeen = true;
      const next = views[index + 1];
      const previous = views[index - 1];
      const pairedScene =
        !pinned &&
        !duration &&
        view.kind === 'scene' &&
        next?.kind === 'field' &&
        !next.sample.surface;
      const pairedField =
        !pinned &&
        !duration &&
        view.kind === 'field' &&
        !view.sample.surface &&
        previous?.kind === 'scene';
      return (
        <div
          key={key}
          className={figureStyles.simulationViewSlot}
          data-view={view.kind}
          data-stage={viewStage(pairedScene, pairedField)}
          hidden={compactedAway}
        >
          {view.kind === 'controls' ? (
            parameterBlock()
          ) : (
            <SimulationView
              view={view}
              references={viewReferences({ comparisons, reference, index, t })}
              expanded={expanded}
              compact={pinned}
            />
          )}
        </div>
      );
    });
  };

  return (
    <LiveSessionPin
      active={liveSessionActive}
      pinWhen={playing}
      label={sessionTitle}
      onDismiss={() => setPlaying(false)}
      onPinnedChange={setPipPinned}
      session={playbackRun}
    >
      {(pinned) => (
        <FigureCard title={title || ready?.title} label={sessionTitle} caption={ready?.caption}>
          <div className="flex flex-col" style={{ gap: '0.75rem' }}>
            {error ? (
              <FigureFailure
                actions={
                  <>
                    <HeroButton variant="ghost" size="sm" onPress={retrySimulation}>
                      {t({ en: 'Retry simulation', zh: '重试模拟' })}
                    </HeroButton>
                    {!readOnly && (
                      <HeroButton variant="ghost" size="sm" onPress={repairSimulation}>
                        {t({ en: 'Fix with AI', zh: '让 AI 修复' })}
                      </HeroButton>
                    )}
                  </>
                }
              >
                {solver && <Typography.Paragraph size="xs">{error}</Typography.Paragraph>}
                {t({
                  en: 'This simulation could not be rendered.',
                  zh: '无法渲染此模拟。',
                })}
              </FigureFailure>
            ) : null}
            {!ready && !error ? (
              <FigureStatus>{t({ en: 'Preparing simulation…', zh: '正在准备模拟…' })}</FigureStatus>
            ) : null}
            {ready && (
              <>
                {duration > 0 && (
                  <SimulationPlayback
                    duration={duration}
                    time={time}
                    playing={playing}
                    rate={rate}
                    eventTimes={frame?.eventTimes ?? []}
                    disabled={connection.current === null || Boolean(error)}
                    eventsPending={controlsStale}
                    compact={pinned}
                    reset={parameters.length ? undefined : resetButton}
                    onToggle={() => {
                      if (!playing) {
                        setPlaybackRun((run) => run + 1);
                        setSessionStarted(true);
                      }
                      if (time >= duration) setTime(0);
                      setPlaying(!playing);
                    }}
                    onSeek={(next) => {
                      setPlaying(false);
                      setTime(next);
                    }}
                    onRate={setRate}
                  />
                )}
                {!frame ? (
                  <>
                    {(controlsIndex < 0 || Boolean(error)) && parameterBlock()}
                    {error && settings}
                    {error && experiments}
                    {!error && (
                      <FigureStatus>
                        {t({ en: 'Preparing simulation…', zh: '正在准备模拟…' })}
                      </FigureStatus>
                    )}
                  </>
                ) : (
                  <>
                    {!pinned && (
                      <ComparisonPanel
                        comparisons={comparisons}
                        parameters={parameters}
                        reference={reference}
                        frameTime={frame.time}
                        error={error}
                        controlsStale={controlsStale}
                        presets={presets}
                        values={values}
                        solver={solver}
                        canCompare={canCompare}
                        onComparisons={setComparisons}
                        nextId={() => nextRunId.current++}
                      />
                    )}
                    {!hasControlsView && (
                      <div className={figureStyles.simulationViewSlot} hidden={pinned}>
                        {parameterBlock()}
                      </div>
                    )}
                    {viewNodes(frame.views, pinned)}
                    {!pinned && settings}
                    <div hidden={pinned}>{experiments}</div>
                    {warnings.length > 0 && (
                      <Typography.Paragraph size="xs" color="muted" role="note">
                        {warnings.map((warning) => warning.message).join(' ')}
                      </Typography.Paragraph>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </FigureCard>
      )}
    </LiveSessionPin>
  );
}

function SimulationInstance(
  props: Readonly<{
    sourceText: string;
    title?: string;
    expanded?: boolean;
    initialExperiment?: ExperimentFile;
  }>,
) {
  const t = useLanguage();
  const { initialExperiment, ...cardProps } = props;
  const [replay, setReplay] = useState<{ file: ExperimentFile; revision: number } | undefined>(
    () => (initialExperiment ? { file: initialExperiment, revision: 0 } : undefined),
  );
  const [foreign, setForeign] = useState<{
    file: ExperimentFile;
    title?: string;
    link?: string;
    revision: number;
  }>();
  const openForeign = (file: ExperimentFile, title?: string, link?: string) =>
    setForeign((previous) => ({
      file,
      title,
      link,
      revision: (previous?.revision ?? 0) + 1,
    }));
  return (
    <>
      <SimulationCard
        key={replay?.revision ?? 0}
        {...cardProps}
        restored={replay?.file}
        onRestore={(file) =>
          setReplay((previous) => ({ file, revision: (previous?.revision ?? 0) + 1 }))
        }
        onOpenForeign={openForeign}
      />
      {foreign && (
        <Modal
          opened
          onClose={() => setForeign(undefined)}
          size="xl"
          title={t({ en: 'Imported experiment', zh: '已导入实验' })}
          closeButtonProps={{ 'aria-label': t({ en: 'Close', zh: '关闭' }) }}
        >
          <div className={experimentStyles.importedExperiment}>
            <SimulationCard
              key={foreign.revision}
              sourceText={JSON.stringify(foreign.file.source)}
              title={foreign.title}
              expanded
              restored={foreign.file}
              onRestore={(file) =>
                setForeign((previous) =>
                  previous ? { ...previous, file, revision: previous.revision + 1 } : previous,
                )
              }
              onOpenForeign={openForeign}
            />
          </div>
        </Modal>
      )}
    </>
  );
}

export default function Simulation({
  source,
  title,
  expanded,
  initialExperiment,
}: Readonly<{
  source: RawSource;
  title?: string;
  expanded?: boolean;
  initialExperiment?: ExperimentFile;
}>) {
  const identity = JSON.stringify(source);
  return (
    <SimulationInstance
      key={identity}
      sourceText={identity}
      title={title}
      expanded={expanded}
      initialExperiment={initialExperiment}
    />
  );
}
