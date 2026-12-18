import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { DemonstrationParameter } from '@socrates/core/demonstration';
import { Button } from '../react/ui/v3/button';
import { mountOwnedRoot } from '../react/lib/boot/ownedRoot';
import { repairThroughAndroidBridge } from '../render/androidRepairBridge.ts';
import { publishAndroidWidgetContext, unpublishAndroidWidgetContext } from '../render/androidWidgetBridge.ts';
import { SimulationView } from './SimulationViews';
import type {
  RawSource,
  SampledView,
  SimulationFrame,
  SimulationReply,
  SimulationRequest,
} from './protocol';
import { simulationContextDetails } from './contextDetails';
import { changeDigits, formatMetricValue, formatSliderValue, formatValue } from './valueFormat';

/* The WebView card owns only controls and layout. Compilation, solving and
   sampling stay in the dedicated worker so streaming transcripts remain
   responsive even for ODE/PDE demonstrations. */

interface Input {
  values: Record<string, number>;
  time: number;
}

interface Client {
  worker: Worker;
  inFlight: boolean;
  sequence: number;
  sent?: Input;
}

function pump(client: Client, next: Input) {
  if (client.inFlight || (client.sent?.values === next.values && client.sent.time === next.time))
    return;
  client.sent = next;
  client.inFlight = true;
  client.worker.postMessage({
    type: 'frame',
    id: ++client.sequence,
    values: next.values,
    time: next.time,
  } satisfies SimulationRequest);
}

function steppedValueWithEndpoint(raw: number, min: number, max: number, step: number): number {
  const clamped = Math.min(max, Math.max(min, raw));
  const snapped = Math.min(
    max,
    Math.max(min, Number((min + Math.round((clamped - min) / step) * step).toPrecision(12))),
  );
  return Math.abs(max - clamped) < Math.abs(snapped - clamped) ? max : snapped;
}

function Slider({
  label,
  readout,
  min,
  max,
  step,
  value,
  marks,
  snapToMax = false,
  onChange,
}: {
  label: string;
  readout: string;
  min: number;
  max: number;
  step: number;
  value: number;
  marks?: Array<{ value: number; label: string }>;
  snapToMax?: boolean;
  onChange: (value: number) => void;
}) {
  const range = max - min;
  /* Native range inputs quantize max away whenever it is not an exact step
     multiple. A fine exact divisor keeps pointer input continuous; the change
     handler then snaps to the logical increment or the final endpoint. */
  const endpointDivisions = range > 0 ? Math.max(1000, Math.ceil(range / (step / 10))) : 1000;
  const inputStep = snapToMax && range > 0 ? range / endpointDivisions : step;
  const keyboardStep = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!snapToMax) return;
    const keys: Record<string, number | 'min' | 'max'> = {
      ArrowRight: step,
      ArrowUp: step,
      ArrowLeft: -step,
      ArrowDown: -step,
      PageUp: step * 10,
      PageDown: -step * 10,
      Home: 'min',
      End: 'max',
    };
    const action = keys[event.key];
    if (action === undefined) return;
    event.preventDefault();
    const scaled =
      typeof action === 'number' && event.shiftKey && event.key.startsWith('Arrow')
        ? action * 10
        : action;
    const next =
      scaled === 'min'
        ? min
        : scaled === 'max'
          ? max
          : Math.min(max, Math.max(min, value + scaled));
    onChange(next);
  };
  return (
    <label className="sim-slider">
      <span className="sim-slider-head">
        <span className="sim-slider-label">{label}</span>
        <span className="sim-slider-value">{readout}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={inputStep}
        value={value}
        onKeyDown={keyboardStep}
        onChange={(event) => {
          const next = Number(event.currentTarget.value);
          onChange(snapToMax ? steppedValueWithEndpoint(next, min, max, step) : next);
        }}
      />
      {marks?.length ? (
        <span className="sim-slider-marks" aria-hidden="true">
          {marks.map((mark) => (
            <span
              key={mark.value}
              style={{ left: `${((mark.value - min) / (max - min)) * 100}%` }}
            >
              {mark.label}
            </span>
          ))}
        </span>
      ) : null}
    </label>
  );
}

function Status({ children }: { children: ReactNode }) {
  return <div className="sim-status">{children}</div>;
}

function SimulationCard({ sourceText, title }: { sourceText: string; title?: string }) {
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
  } | null>(null);
  const [frame, setFrame] = useState<SimulationFrame | null>(null);
  const [values, setValues] = useState<Record<string, number>>({});
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [sessionStarted, setSessionStarted] = useState(false);
  const [error, setError] = useState('');
  const [appliedValues, setAppliedValues] = useState<Record<string, number> | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const defaults = useRef<Record<string, number>>({});
  const comparisonControls = useRef<HTMLDivElement>(null);
  const connection = useRef<Client | null>(null);
  const workerRun = useRef(0);
  const latest = useRef<Input>({ values: {}, time: 0 });
  const widgetId = useMemo(
    () => `simulation-${Math.random().toString(36).slice(2, 12)}`,
    [],
  );
  const details = useMemo(() => {
    if (!ready) return '';
    return simulationContextDetails({
      frame,
      values,
      defaults: defaults.current,
      parameters: ready.parameters,
      time,
      playing,
      pipPinned: false,
    });
  }, [ready, values, time, frame, playing]);
  useEffect(() => {
    publishAndroidWidgetContext(widgetId, ready?.title || title || '交互演示', details);
    return () => unpublishAndroidWidgetContext(widgetId);
  }, [widgetId, ready?.title, title, details]);

  useEffect(() => {
    const run = retryNonce;
    let worker: Worker;
    try {
      worker = new Worker('simulation-worker.js');
    } catch {
      setError('无法启动模拟工作线程。');
      return;
    }
    const client: Client = { worker, inFlight: false, sequence: 0 };
    connection.current = client;
    let disposed = false;
    worker.onmessage = (event: MessageEvent<SimulationReply>) => {
      if (disposed || run !== workerRun.current) return;
      const reply = event.data;
      if (reply.type === 'ready') {
        const initial = Object.fromEntries(reply.parameters.map((parameter) => [parameter.id, parameter.value]));
        defaults.current = initial;
        setReady({
          parameters: reply.parameters,
          title: reply.title,
          caption: reply.caption,
          controlsIndex: reply.controlsIndex,
        });
        setValues((current) =>
          Object.keys(current).length ? { ...initial, ...current } : { ...initial },
        );
        setError('');
        return;
      }
      client.inFlight = false;
      const current = latest.current;
      const sent = client.sent;
      const matches = sent !== undefined && sent.values === current.values && sent.time === current.time;
      if (reply.type === 'error') {
        if (reply.id === undefined || matches) {
          setError(reply.detail || '未返回模拟数据。');
          setPlaying(false);
          setSessionStarted(false);
        }
        if (reply.id !== undefined) pump(client, current);
        return;
      }
      if (sent && matches) {
        setFrame(reply.frame);
        if (reply.frame.time !== sent.time) {
          client.sent = { ...sent, time: reply.frame.time };
          setTime(reply.frame.time);
        }
        setAppliedValues(sent.values);
        setError('');
        return;
      }
      pump(client, current);
    };
    worker.onerror = (event) => {
      if (disposed || run !== workerRun.current) return;
      setError(event.message || '模拟工作线程无法运行。');
      setPlaying(false);
      setSessionStarted(false);
      connection.current = null;
      worker.terminate();
    };
    try {
      worker.postMessage({ type: 'init', source } satisfies SimulationRequest);
    } catch {
      setError('无法启动模拟工作线程。');
    }
    return () => {
      disposed = true;
      connection.current = null;
      worker.terminate();
    };
  }, [source, retryNonce]);

  useEffect(() => {
    latest.current = { values, time };
    const client = connection.current;
    if (ready && client) pump(client, latest.current);
  }, [ready, values, time]);

  const duration = frame?.duration ?? 0;
  useEffect(() => {
    if (!playing || !(duration > 0)) return undefined;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      const client = connection.current;
      if (
        !client?.sent ||
        client.inFlight ||
        client.sent.values !== latest.current.values ||
        client.sent.time !== latest.current.time
      )
        return;
      setTime((current) => Math.min(duration, Number((current + 0.1).toFixed(6))));
    }, 100);
    return () => window.clearInterval(timer);
  }, [playing, duration]);

  useEffect(() => {
    if (!(duration > 0) || time < duration) return;
    if (playing) setPlaying(false);
    if (sessionStarted) setSessionStarted(false);
  }, [playing, sessionStarted, duration, time]);

  const parameters = ready?.parameters ?? [];
  const presets = frame?.presets ?? [];
  const warnings = frame?.warnings ?? [];
  const hasControlsView = Boolean(frame?.views.some((view) => view.kind === 'controls'));
  const controlsIndex = ready?.controlsIndex ?? -1;
  const controlsStale = appliedValues !== values;
  const sessionTitle = title || ready?.title || '交互演示';
  const simulationChanged =
    sessionStarted ||
    time !== 0 ||
    parameters.some((parameter) => !Object.is(values[parameter.id], defaults.current[parameter.id]));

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
    repairThroughAndroidBridge(
      `修复当前对话中的交互模拟${subject ? `「${subject}」` : ''}。模拟工作线程执行失败${reason ? `：${reason}` : ''}。以下失败的模拟源数据是修复基线；请重新生成完整、声明式的 render_intelligent_ui 文档，保留原有科学模型、参数、播放和视图，并在正文中保留关键解释。\n\n失败的模拟源 JSON：\n${sourceText}`,
    );
  };

  const parameterBlock = () => {
    if (!parameters.length) return null;
    return (
      <div className="sim-parameters" key="parameters">
        <div className="sim-parameter-grid">
          {parameters.map((parameter) => {
            const span = parameter.max - parameter.min;
            if (!Number.isFinite(span) || span <= 0) {
              return (
                <div key={parameter.id} className="sim-muted sim-small">
                  {parameter.label || parameter.id}: 此参数无法调节。
                </div>
              );
            }
            const step = Math.max(span / 1e6, Math.min(span, parameter.step ?? span / 100));
            const value = values[parameter.id] ?? parameter.value;
            return (
              <Slider
                key={parameter.id}
                label={parameter.label || parameter.id}
                readout={`${formatSliderValue(value, step)}${parameter.unit ? ` ${parameter.unit}` : ''}`}
                min={parameter.min}
                max={parameter.max}
                step={step}
                value={value}
                marks={
                  comparison &&
                  parameter.value > parameter.min + span * 0.15 &&
                  parameter.value < parameter.max - span * 0.15
                    ? [parameter.min, parameter.value, parameter.max].map((entry) => ({
                        value: entry,
                        label: formatSliderValue(entry, step),
                      }))
                    : undefined
                }
                onChange={(next) => setValues((previous) => ({ ...previous, [parameter.id]: next }))}
              />
            );
          })}
        </div>
        {presets.length > 0 && (
          <div className="sim-actions">
            {presets.map((preset, index) => (
              <Button
                key={index}
                variant="secondary"
                size="sm"
                disabled={!preset.values || controlsStale}
                title={!preset.values ? '此预设无法应用。' : undefined}
                onClick={() => {
                  if (!preset.values) return;
                  setPlaying(false);
                  setSessionStarted(false);
                  setTime(0);
                  setValues((previous) => ({ ...previous, ...preset.values }));
                }}
              >
                {preset.label || `预设 ${index + 1}`}
              </Button>
            ))}
          </div>
        )}
      </div>
    );
  };

  const [plot, metrics, controls] = frame?.views ?? [];
  const parameter = parameters[0];
  const comparison =
    frame?.views.length === 3 &&
    plot?.kind === 'plot' &&
    plot.curves.length === 2 &&
    plot.curves[0]?.dashed &&
    !plot.curves[1]?.dashed &&
    metrics?.kind === 'metrics' &&
    controls?.kind === 'controls' &&
    parameters.length === 1 &&
    !presets.length &&
    !duration &&
    !error &&
    !warnings.length;

  if (comparison && parameter && plot && metrics) {
    const current = values[parameter.id] ?? parameter.value;
    const changed = current !== parameter.value;
    const explain = () => {
      if (!Number.isFinite(current) || !Number.isFinite(parameter.value)) return;
      const clip = (value: unknown, length = 80) =>
        String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, length);
      const parameterLabel = clip(parameter.label || parameter.id, 48) || parameter.id;
      const unit = parameter.unit ? ` ${clip(parameter.unit, 12)}` : '';
      const digits = changeDigits(parameter.value, current);
      const beforeText = digits == null ? String(parameter.value) : formatValue(parameter.value, digits);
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
      const readoutText = readouts ? ` 当前读数：${readouts}。` : '';
      repairThroughAndroidBridge(
        `在交互对照${subject ? `「${subject}」` : ''}中，请解释 ${change} 后发生了什么变化。${readoutText}请把图中的差异与背后的概念联系起来。`,
      );
    };
    return (
      <section className="sim-card sim-comparison-card">
        {(title || ready?.title) && <h3>{sessionTitle}</h3>}
        {ready?.caption && <div className="sim-caption">{ready.caption}</div>}
        <div className="sim-comparison">
          <SimulationView view={plot} comparison />
          <div className="sim-comparison-controls" ref={comparisonControls}>
            <SimulationView view={metrics} />
            {parameterBlock()}
            <div className="sim-actions">
              <Button
                size="sm"
                disabled={
                  !changed ||
                  controlsStale ||
                  plot.partial ||
                  metrics.items.some((item) => item.value == null)
                }
                onClick={explain}
              >
                解释差异
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={!changed}
                onClick={(event) => {
                  setValues({ ...defaults.current });
                  if (event.detail === 0)
                    comparisonControls.current
                      ?.querySelector<HTMLElement>('input[type="range"]')
                      ?.focus({ preventScroll: true });
                }}
              >
                重置
              </Button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  const viewNodes = (views: SampledView[]) =>
    views.map((view, index) => (
      <div key={index} className="sim-view-slot">
        {view.kind === 'controls' ? parameterBlock() : <SimulationView view={view} />}
      </div>
    ));

  return (
    <section className="sim-card">
      {(title || ready?.title) && <h3>{sessionTitle}</h3>}
      {ready?.caption && <div className="sim-caption">{ready.caption}</div>}
      {error ? (
        <div className="sim-error" role="alert">
          <div className="sim-error-title">无法渲染此模拟。</div>
          <div className="sim-error-detail">{error}</div>
          <div className="sim-actions">
            <Button variant="secondary" size="sm" onClick={retrySimulation}>
              重试模拟
            </Button>
            <Button variant="ghost" size="sm" onClick={repairSimulation}>
              让 AI 修复
            </Button>
          </div>
        </div>
      ) : null}
      {!ready && !error ? <Status>正在准备模拟…</Status> : null}
      {ready ? (
        <>
          <div className="sim-transport">
            <div className="sim-actions">
              {duration > 0 && (
                <Button
                  size="sm"
                  aria-pressed={playing}
                  disabled={!frame || connection.current === null || Boolean(error)}
                  onClick={() => {
                    if (!playing) setSessionStarted(true);
                    if (time >= duration) setTime(0);
                    setPlaying(!playing);
                  }}
                >
                  {playing ? '暂停' : '播放'}
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                disabled={!simulationChanged}
                onClick={() => {
                  setValues({ ...defaults.current });
                  setTime(0);
                  setPlaying(false);
                  setSessionStarted(false);
                }}
              >
                重置
              </Button>
            </div>
            {duration > 0 && (
              <Slider
                label="时间"
                readout={`${time !== 0 && Number(time.toFixed(2)) === 0 ? String(Number(time.toPrecision(4))) : time.toFixed(2)} s`}
                min={0}
                max={duration}
                step={Math.min(0.1, duration)}
                snapToMax
                value={Math.min(time, duration)}
                onChange={(next) => {
                  setPlaying(false);
                  setTime(next);
                }}
              />
            )}
          </div>
          {!frame ? (
            <>
              {(controlsIndex < 0 || Boolean(error)) && parameterBlock()}
              {!error && <Status>正在准备模拟…</Status>}
            </>
          ) : (
            <>
              {!hasControlsView ? <div className="sim-view-slot">{parameterBlock()}</div> : null}
              {viewNodes(frame.views)}
              {warnings.length > 0 && (
                <div className="sim-muted sim-small" role="note">
                  {warnings.map((warning) => warning.message).join(' ')}
                </div>
              )}
            </>
          )}
        </>
      ) : null}
    </section>
  );
}

export function SimulationHost({ source, title }: { source: RawSource; title?: string }) {
  const identity = JSON.stringify(source);
  return <SimulationCard key={identity} sourceText={identity} title={title} />;
}

function reportSimulationHeight(): void {
  const output = document.querySelector<HTMLElement>('[data-socrates-output]');
  if (!output) return;
  const outputHeight = Math.ceil(output.getBoundingClientRect().bottom);
  const bodyHeight = document.body ? Math.ceil(document.body.getBoundingClientRect().height) : 0;
  (window as unknown as {
    SocratesAndroidRender?: { ready: (height: number, error: string, token: string) => void };
  }).SocratesAndroidRender?.ready(
    Math.max(outputHeight, bodyHeight),
    '',
    output.dataset.payload || '',
  );
}

export function mountSimulation(host: HTMLElement, source: RawSource, title?: string) {
  const handle = mountOwnedRoot(host, 'simulation', <SimulationHost source={source} title={title} />);
  if (typeof ResizeObserver !== 'undefined') {
    let last = 0;
    const observer = new ResizeObserver(() => {
      const height = Math.ceil(host.getBoundingClientRect().height);
      if (Math.abs(height - last) < 2) return;
      last = height;
      reportSimulationHeight();
    });
    observer.observe(host);
  }
  return handle;
}
